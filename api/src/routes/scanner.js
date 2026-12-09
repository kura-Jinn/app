import { Router } from 'express';
import { db, computeEffectiveStatus } from '../db/database.js';
import { requireAuth, requireRoles, requireScannerOrRoles } from '../middleware/auth.js';
import { broadcastEvent } from '../ws/hub.js';

const router = Router();

let simInterval = null;
let simAutoStop = null;

export function isSimulationRunning() {
  return simInterval !== null;
}

/**
 * Voert alle toegangsregels uit voor een scan, slaat de log op en broadcast via WebSocket.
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
    reason,
    scanned_at: scannedAt,
  };

  // Broadcast live scan-event zodat alle open dashboards zonder refresh bijwerken
  broadcastEvent('scan:logged', logEntry, {
    companyId: room.company_id,
    userId: badge?.user_id ?? null,
  });

  return {
    granted,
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

  // 70% kans op een lokaal van het eigen bedrijf (mix van toegestaan & geen toegang), 30% willekeurig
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
  // Veiligheidsstop na 5 minuten zodat de simulatie niet onbeperkt blijft draaien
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

// POST /api/scanner/simulation - Start of stop live scanner-verkeer voor demo's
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
