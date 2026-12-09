import { Router } from 'express';
import { CLEARANCE_RANK, db, computeEffectiveStatus } from '../db/database.js';
import { requireAuth, requireRoles, requireScannerOrRoles } from '../middleware/auth.js';
import { broadcastEvent } from '../ws/hub.js';

const router = Router();

let simInterval = null;
let simAutoStop = null;

export function isSimulationRunning() {
  return simInterval !== null;
}

function formatDurationShort(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}u ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

/**
 * Voert alle toegangsregels uit voor een scan, werkt room_sessions bij (binnenkomst/vertrek + duur),
 * slaat de scanlog op en broadcast live events via WebSocket.
 */
function evaluateAndLogScan(badgeUidRaw, roomCodeRaw) {
  const cleanUid = String(badgeUidRaw).trim().toUpperCase();
  const cleanRoomCode = String(roomCodeRaw).trim().toUpperCase();

  const room = db
    .prepare(
      `SELECT sr.*, h.name AS hall_name, h.floor,
              d.code AS datacenter_code, d.name AS datacenter_name,
              c.name AS company_name
       FROM server_rooms sr
       JOIN halls h ON h.id = sr.hall_id
       JOIN datacenters d ON d.id = h.datacenter_id
       JOIN companies c ON c.id = sr.company_id
       WHERE UPPER(sr.room_code) = ?`
    )
    .get(cleanRoomCode);

  if (!room) {
    return null;
  }

  const badge = db
    .prepare(
      `SELECT b.*, u.first_name, u.last_name, u.email, u.company_id, u.is_active,
              c.name AS company_name
       FROM badges b
       JOIN users u ON u.id = b.user_id
       JOIN companies c ON c.id = u.company_id
       WHERE UPPER(b.badge_uid) = ?`
    )
    .get(cleanUid);

  let granted = false;
  let reason = 'Toegang verleend';

  if (!badge) {
    reason = 'Onbekende badge-UID';
  } else if (!badge.is_active) {
    reason = 'Account van badgeowner is gedeactiveerd';
  } else {
    const effectiveStatus = computeEffectiveStatus(badge);
    if (effectiveStatus === 'suspended') {
      reason = 'Badge is tijdelijk geschorst';
    } else if (effectiveStatus === 'revoked') {
      reason = 'Badge is ingetrokken';
    } else if (effectiveStatus === 'scheduled') {
      reason = 'Badge is nog niet geldig (startdatum ligt in de toekomst)';
    } else if (effectiveStatus === 'expired') {
      reason = 'Tijdelijke badge is verlopen';
    } else if (badge.company_id !== room.company_id) {
      reason = 'Serverruimte behoort tot een ander bedrijf';
    } else if (
      (CLEARANCE_RANK[badge.clearance_level || 'standard'] ?? 1) <
      (CLEARANCE_RANK[room.security_level || 'standard'] ?? 1)
    ) {
      reason = `Onvoldoende clearance (${badge.clearance_level || 'standard'}) voor ${room.security_level}-lokaal`;
    } else {
      const access = db
        .prepare(
          'SELECT id FROM badgeowner_room_access WHERE badge_id = ? AND server_room_id = ?'
        )
        .get(badge.id, room.id);

      if (!access) {
        reason = 'Geen toegangsrecht voor deze serverruimte';
      } else {
        granted = true;
      }
    }
  }

  const scannedAt = new Date().toISOString();
  let visitAction = null;
  let visitDurationSeconds = null;

  // Registreer binnenkomst of vertrek in room_sessions bij geldige scan
  if (granted && badge) {
    const openSession = db
      .prepare(
        `SELECT id, entered_at FROM room_sessions
         WHERE badge_id = ? AND server_room_id = ? AND exited_at IS NULL
         ORDER BY entered_at DESC LIMIT 1`
      )
      .get(badge.id, room.id);

    if (openSession) {
      const diffSec = Math.max(
        1,
        Math.round((new Date(scannedAt).getTime() - new Date(openSession.entered_at).getTime()) / 1000)
      );
      db.prepare(
        'UPDATE room_sessions SET exited_at = ?, duration_seconds = ? WHERE id = ?'
      ).run(scannedAt, diffSec, openSession.id);
      visitAction = 'exit';
      visitDurationSeconds = diffSec;
      reason = `Ruimte verlaten (verblijfsduur: ${formatDurationShort(diffSec)})`;
    } else {
      db.prepare(
        `INSERT INTO room_sessions (badge_id, user_id, server_room_id, entered_at)
         VALUES (?, ?, ?, ?)`
      ).run(badge.id, badge.user_id, room.id, scannedAt);
      visitAction = 'entry';
      reason = 'Toegang verleend — ruimte betreden';
    }
  }

  const logInfo = db
    .prepare(
      `INSERT INTO access_logs (badge_uid, badge_id, server_room_id, room_code, granted, reason, scanned_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(cleanUid, badge?.id ?? null, room.id, room.room_code, granted ? 1 : 0, reason, scannedAt);

  const logEntry = {
    id: Number(logInfo.lastInsertRowid),
    badge_uid: cleanUid,
    badge_id: badge?.id ?? null,
    badgeowner_name: badge ? `${badge.first_name} ${badge.last_name}` : 'Onbekend',
    company_name: badge?.company_name ?? null,
    room_code: room.room_code,
    room_name: room.name,
    datacenter_code: room.datacenter_code,
    hall_name: room.hall_name,
    granted,
    action: visitAction,
    duration_seconds: visitDurationSeconds,
    reason,
    scanned_at: scannedAt,
  };

  broadcastEvent('scan:logged', logEntry, {
    companyId: room.company_id,
    userId: badge?.user_id ?? null,
  });

  if (visitAction) {
    broadcastEvent(
      'session:updated',
      {
        badge_uid: cleanUid,
        room_code: room.room_code,
        action: visitAction,
        duration_seconds: visitDurationSeconds,
      },
      { roles: ['superadmin', 'security', 'noc_admin'] }
    );
  }

  return {
    granted,
    action: visitAction,
    duration_seconds: visitDurationSeconds,
    reason,
    scanned_at: scannedAt,
    badge: badge
      ? {
          badge_uid: badge.badge_uid,
          badge_type: badge.badge_type,
          status: badge.status,
          effective_status: computeEffectiveStatus(badge),
          owner_name: `${badge.first_name} ${badge.last_name}`,
          company_name: badge.company_name,
        }
      : null,
    room: {
      id: room.id,
      room_code: room.room_code,
      name: room.name,
      hall_name: room.hall_name,
      datacenter_code: room.datacenter_code,
      datacenter_name: room.datacenter_name,
      company_name: room.company_name,
    },
  };
}

/**
 * Simuleert één realistische fysieke scanner-poging op basis van actuele DB-records.
 */
function triggerSimulatedScan() {
  const badges = db
    .prepare(
      `SELECT b.id, b.badge_uid, u.company_id
       FROM badges b
       JOIN users u ON u.id = b.user_id`
    )
    .all();
  const rooms = db.prepare('SELECT id, room_code, company_id FROM server_rooms').all();
  if (badges.length === 0 || rooms.length === 0) return;

  const pick = badges[Math.floor(Math.random() * badges.length)];
  const ownRooms = rooms.filter((r) => r.company_id === pick.company_id);

  const pool = ownRooms.length > 0 && Math.random() < 0.7 ? ownRooms : rooms;
  const targetRoom = pool[Math.floor(Math.random() * pool.length)];

  evaluateAndLogScan(pick.badge_uid, targetRoom.room_code);
}

function stopSimulation() {
  if (simInterval) {
    clearInterval(simInterval);
    simInterval = null;
  }
  if (simAutoStop) {
    clearTimeout(simAutoStop);
    simAutoStop = null;
  }
  broadcastEvent('simulation:updated', { running: false });
}

function startSimulation() {
  if (simInterval) return;
  triggerSimulatedScan();
  simInterval = setInterval(triggerSimulatedScan, 4500);
  simAutoStop = setTimeout(stopSimulation, 5 * 60 * 1000);
  broadcastEvent('simulation:updated', { running: true });
}

// GET /api/scanner/simulation
router.get(
  '/simulation',
  requireAuth,
  requireRoles('superadmin', 'security', 'noc_admin'),
  (_req, res) => {
    return res.status(200).json({ running: isSimulationRunning() });
  }
);

// POST /api/scanner/simulation
router.post(
  '/simulation',
  requireAuth,
  requireRoles('superadmin', 'security', 'noc_admin'),
  (req, res) => {
    const enabled = Boolean(req.body?.enabled);
    if (enabled) {
      startSimulation();
    } else {
      stopSimulation();
    }
    return res.status(200).json({ running: isSimulationRunning() });
  }
);

/**
 * GET /api/scanner/sessions
 * Overzicht voor Superadmin, NOC Admin & Security van wie wanneer een serverruimte
 * binnenging, wanneer deze verlaten werd en hoe lang het bezoek duurde.
 */
router.get(
  '/sessions',
  requireAuth,
  requireRoles('superadmin', 'security', 'noc_admin'),
  (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 100, 300);
    const status = req.query.status ? String(req.query.status) : 'all';
    const roomCode = req.query.room_code ? String(req.query.room_code).trim().toUpperCase() : null;
    const incidentAtRaw = req.query.incident_at ? String(req.query.incident_at).trim() : null;

    const conditions = [];
    const params = [];

    if (status === 'active') {
      conditions.push('rs.exited_at IS NULL');
    } else if (status === 'completed') {
      conditions.push('rs.exited_at IS NOT NULL');
    }

    if (roomCode) {
      conditions.push('UPPER(sr.room_code) = ?');
      params.push(roomCode);
    }

    // Incident-onderzoek: vind iedereen die aanwezig was op het opgegeven tijdstip
    if (incidentAtRaw) {
      const parsed = new Date(incidentAtRaw);
      if (Number.isNaN(parsed.getTime())) {
        return res.status(400).json({ error: 'Ongeldig tijdstip voor incident_at.' });
      }
      const iso = parsed.toISOString();
      conditions.push('rs.entered_at <= ? AND (rs.exited_at IS NULL OR rs.exited_at >= ?)');
      params.push(iso, iso);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const rows = db
      .prepare(
        `SELECT rs.id, rs.entered_at, rs.exited_at, rs.duration_seconds,
                rs.work_log, rs.work_log_updated_at,
                b.badge_uid, b.badge_type,
                u.id AS user_id, u.first_name || ' ' || u.last_name AS badgeowner_name,
                u.email AS badgeowner_email, u.phone AS badgeowner_phone,
                u.emergency_contact AS badgeowner_emergency_contact,
                u.avatar_url,
                c.name AS company_name,
                sr.id AS server_room_id, sr.room_code, sr.name AS room_name,
                h.name AS hall_name,
                d.code AS datacenter_code, d.name AS datacenter_name
         FROM room_sessions rs
         JOIN badges b ON b.id = rs.badge_id
         JOIN users u ON u.id = rs.user_id
         JOIN companies c ON c.id = u.company_id
         JOIN server_rooms sr ON sr.id = rs.server_room_id
         JOIN halls h ON h.id = sr.hall_id
         JOIN datacenters d ON d.id = h.datacenter_id
         ${whereSql}
         ORDER BY (rs.exited_at IS NULL) DESC, rs.entered_at DESC
         LIMIT ?`
      )
      .all(...params, limit);

    const activeCount = db
      .prepare('SELECT COUNT(*) AS cnt FROM room_sessions WHERE exited_at IS NULL')
      .get().cnt;
    const completedCount = db
      .prepare('SELECT COUNT(*) AS cnt FROM room_sessions WHERE exited_at IS NOT NULL')
      .get().cnt;

    const nowMs = Date.now();
    const sessions = rows.map((r) => {
      const isActive = r.exited_at === null;
      const elapsedSeconds = isActive
        ? Math.max(1, Math.round((nowMs - new Date(r.entered_at).getTime()) / 1000))
        : r.duration_seconds;
      return {
        ...r,
        is_active: isActive,
        duration_seconds: elapsedSeconds,
      };
    });

    return res.status(200).json({
      active_count: activeCount,
      completed_count: completedCount,
      sessions,
    });
  }
);

/**
 * POST /api/scanner/sessions/:id/checkout
 * Laat Superadmin, Security of NOC Admin een nog actief ruimtebezoek manueel uitchecken.
 */
router.post(
  '/sessions/:id/checkout',
  requireAuth,
  requireRoles('superadmin', 'security', 'noc_admin'),
  (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare(
        `SELECT rs.*, b.badge_uid, sr.room_code
         FROM room_sessions rs
         JOIN badges b ON b.id = rs.badge_id
         JOIN server_rooms sr ON sr.id = rs.server_room_id
         WHERE rs.id = ?`
      )
      .get(id);

    if (!existing) {
      return res.status(404).json({ error: 'Ruimtebezoek niet gevonden.' });
    }
    if (existing.exited_at !== null) {
      return res.status(400).json({ error: 'Dit ruimtebezoek is al afgerond.' });
    }

    const exitedAt = new Date().toISOString();
    const durationSeconds = Math.max(
      1,
      Math.round((new Date(exitedAt).getTime() - new Date(existing.entered_at).getTime()) / 1000)
    );

    db.prepare(
      'UPDATE room_sessions SET exited_at = ?, duration_seconds = ? WHERE id = ? AND exited_at IS NULL'
    ).run(exitedAt, durationSeconds, id);

    broadcastEvent(
      'session:updated',
      {
        sessionId: id,
        badge_uid: existing.badge_uid,
        room_code: existing.room_code,
        action: 'exit',
        duration_seconds: durationSeconds,
      },
      { roles: ['superadmin', 'security', 'noc_admin'] }
    );

    return res.status(200).json({
      session: {
        id,
        entered_at: existing.entered_at,
        exited_at: exitedAt,
        duration_seconds: durationSeconds,
        is_active: false,
      },
    });
  }
);

/**
 * GET /api/scanner/my-sessions
 * Haalt de eigen datacenter-ruimtebezoeken van de ingelogde gebruiker op voor het werklogboek.
 */
router.get('/my-sessions', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT rs.id, rs.entered_at, rs.exited_at, rs.duration_seconds,
              rs.work_log, rs.work_log_updated_at,
              b.badge_uid, b.badge_type,
              u.id AS user_id, u.first_name || ' ' || u.last_name AS badgeowner_name,
              c.name AS company_name,
              sr.id AS server_room_id, sr.room_code, sr.name AS room_name,
              h.name AS hall_name,
              d.code AS datacenter_code, d.name AS datacenter_name
       FROM room_sessions rs
       JOIN badges b ON b.id = rs.badge_id
       JOIN users u ON u.id = rs.user_id
       JOIN companies c ON c.id = u.company_id
       JOIN server_rooms sr ON sr.id = rs.server_room_id
       JOIN halls h ON h.id = sr.hall_id
       JOIN datacenters d ON d.id = h.datacenter_id
       WHERE rs.user_id = ?
       ORDER BY (rs.exited_at IS NULL) DESC, rs.entered_at DESC
       LIMIT 100`
    )
    .all(req.user.id);

  const nowMs = Date.now();
  const sessions = rows.map((r) => {
    const isActive = r.exited_at === null;
    const elapsedSeconds = isActive
      ? Math.max(1, Math.round((nowMs - new Date(r.entered_at).getTime()) / 1000))
      : r.duration_seconds;
    return {
      ...r,
      is_active: isActive,
      duration_seconds: elapsedSeconds,
    };
  });

  return res.status(200).json({ sessions });
});

/**
 * PATCH /api/scanner/my-sessions/:id/logbook
 * Laat een gebruiker (badgeowner) na/tijdens een bezoek toelichten welke werken zijn uitgevoerd.
 * Eigendomscontrole wordt strikt in SQL afgedwongen via WHERE id = ? AND user_id = ?.
 */
router.patch('/my-sessions/:id/logbook', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const rawLog = req.body?.work_log;
  if (typeof rawLog !== 'string') {
    return res.status(400).json({ error: 'work_log tekst is verplicht.' });
  }

  const workLog = rawLog.trim();
  if (workLog.length === 0) {
    return res.status(400).json({ error: 'Beschrijf kort welke werkzaamheden je hebt uitgevoerd.' });
  }
  if (workLog.length > 1500) {
    return res.status(400).json({ error: 'Logboeknotitie mag maximaal 1500 tekens bevatten.' });
  }

  // Strikt eigendom afdwingen in de WHERE-clausule (AND user_id = ?)
  const existing = db
    .prepare(
      `SELECT rs.id, b.badge_uid, sr.room_code
       FROM room_sessions rs
       JOIN badges b ON b.id = rs.badge_id
       JOIN server_rooms sr ON sr.id = rs.server_room_id
       WHERE rs.id = ? AND rs.user_id = ?`
    )
    .get(id, req.user.id);

  if (!existing) {
    return res.status(404).json({ error: 'Ruimtebezoek niet gevonden voor jouw account.' });
  }

  const updatedAt = new Date().toISOString();
  db.prepare(
    'UPDATE room_sessions SET work_log = ?, work_log_updated_at = ? WHERE id = ? AND user_id = ?'
  ).run(workLog, updatedAt, id, req.user.id);

  // Breng Admins, Security én de eigen gebruiker direct op de hoogte via WebSocket
  broadcastEvent(
    'session:updated',
    {
      sessionId: id,
      badge_uid: existing.badge_uid,
      room_code: existing.room_code,
      action: 'logbook',
    },
    { roles: ['superadmin', 'security', 'noc_admin', 'badgeowner'], userId: req.user.id }
  );

  return res.status(200).json({
    session: {
      id,
      work_log: workLog,
      work_log_updated_at: updatedAt,
    },
  });
});

/**
 * POST /api/scanner/verify
 * Entry point scanner endpoint: verifieert of een badge toegang heeft tot een serverruimte.
 */
router.post(
  '/verify',
  requireScannerOrRoles('superadmin', 'security', 'noc_admin'),
  (req, res) => {
    const { badge_uid, room_code } = req.body ?? {};
    if (!badge_uid || !room_code) {
      return res.status(400).json({ error: 'badge_uid en room_code zijn verplicht.' });
    }

    const result = evaluateAndLogScan(badge_uid, room_code);
    if (!result) {
      return res
        .status(404)
        .json({ error: `Serverruimte ${String(room_code).trim().toUpperCase()} niet gevonden.` });
    }

    return res.status(200).json(result);
  }
);

/**
 * GET /api/scanner/rooms/:roomCode/authorized
 * Geeft de actuele whitelist van geautoriseerde badges voor een entry point scanner terug.
 */
router.get(
  '/rooms/:roomCode/authorized',
  requireScannerOrRoles('superadmin', 'security', 'noc_admin'),
  (req, res) => {
    const cleanRoomCode = String(req.params.roomCode).trim().toUpperCase();
    const room = db
      .prepare(
        `SELECT sr.*, h.name AS hall_name, d.code AS datacenter_code, c.name AS company_name
         FROM server_rooms sr
         JOIN halls h ON h.id = sr.hall_id
         JOIN datacenters d ON d.id = h.datacenter_id
         JOIN companies c ON c.id = sr.company_id
         WHERE UPPER(sr.room_code) = ?`
      )
      .get(cleanRoomCode);

    if (!room) {
      return res.status(404).json({ error: `Serverruimte ${cleanRoomCode} niet gevonden.` });
    }

    const candidates = db
      .prepare(
        `SELECT b.badge_uid, b.badge_type, b.status, b.valid_from, b.valid_until,
                u.first_name, u.last_name, u.company_id, u.is_active
         FROM badgeowner_room_access bra
         JOIN badges b ON b.id = bra.badge_id
         JOIN users u ON u.id = b.user_id
         WHERE bra.server_room_id = ? AND u.is_active = 1 AND u.company_id = ?`
      )
      .all(room.id, room.company_id);

    const authorizedBadges = candidates
      .filter((b) => computeEffectiveStatus(b) === 'active')
      .map((b) => ({
        badge_uid: b.badge_uid,
        badge_type: b.badge_type,
        owner_name: `${b.first_name} ${b.last_name}`,
        valid_until: b.valid_until,
      }));

    return res.status(200).json({
      room: {
        room_code: room.room_code,
        name: room.name,
        datacenter_code: room.datacenter_code,
        hall_name: room.hall_name,
        company_name: room.company_name,
      },
      generated_at: new Date().toISOString(),
      authorized_count: authorizedBadges.length,
      authorized_badges: authorizedBadges,
    });
  }
);

/**
 * GET /api/scanner/logs - Recente scanpogingen gefilterd volgens gebruikersrol
 */
router.get('/logs', requireAuth, (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  const { role, company_id: companyId, id: userId } = req.user;

  let logs;
  if (role === 'badgeowner') {
    logs = db
      .prepare(
        `SELECT al.*, sr.name AS room_name, h.name AS hall_name, d.code AS datacenter_code,
                u.first_name || ' ' || u.last_name AS badgeowner_name
         FROM access_logs al
         JOIN badges b ON b.id = al.badge_id
         JOIN users u ON u.id = b.user_id
         LEFT JOIN server_rooms sr ON sr.id = al.server_room_id
         LEFT JOIN halls h ON h.id = sr.hall_id
         LEFT JOIN datacenters d ON d.id = h.datacenter_id
         WHERE b.user_id = ?
         ORDER BY al.scanned_at DESC LIMIT ?`
      )
      .all(userId, limit);
  } else if (role === 'client') {
    logs = db
      .prepare(
        `SELECT al.*, sr.name AS room_name, h.name AS hall_name, d.code AS datacenter_code,
                COALESCE(u.first_name || ' ' || u.last_name, 'Onbekend') AS badgeowner_name
         FROM access_logs al
         LEFT JOIN server_rooms sr ON sr.id = al.server_room_id
         LEFT JOIN halls h ON h.id = sr.hall_id
         LEFT JOIN datacenters d ON d.id = h.datacenter_id
         LEFT JOIN badges b ON b.id = al.badge_id
         LEFT JOIN users u ON u.id = b.user_id
         WHERE sr.company_id = ?
         ORDER BY al.scanned_at DESC LIMIT ?`
      )
      .all(companyId, limit);
  } else {
    logs = db
      .prepare(
        `SELECT al.*, sr.name AS room_name, h.name AS hall_name, d.code AS datacenter_code,
                COALESCE(u.first_name || ' ' || u.last_name, 'Onbekend') AS badgeowner_name
         FROM access_logs al
         LEFT JOIN server_rooms sr ON sr.id = al.server_room_id
         LEFT JOIN halls h ON h.id = sr.hall_id
         LEFT JOIN datacenters d ON d.id = h.datacenter_id
         LEFT JOIN badges b ON b.id = al.badge_id
         LEFT JOIN users u ON u.id = b.user_id
         ORDER BY al.scanned_at DESC LIMIT ?`
      )
      .all(limit);
  }

  return res.status(200).json({
    logs: logs.map((l) => ({ ...l, granted: Boolean(l.granted) })),
  });
});

export default router;
