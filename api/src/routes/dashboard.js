import { Router } from 'express';
import { db, computeEffectiveStatus } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';
import { isSimulationRunning } from './scanner.js';

const router = Router();

// GET /api/dashboard - Rolspecifieke kerncijfers, datacenter-activiteit en recente scans
router.get('/', requireAuth, (req, res) => {
  const { role, company_id: companyId, id: userId } = req.user;

  if (role === 'badgeowner') {
    const badge = db.prepare('SELECT * FROM badges WHERE user_id = ?').get(userId);
    const roomCount = badge
      ? db
          .prepare('SELECT COUNT(*) AS cnt FROM badgeowner_room_access WHERE badge_id = ?')
          .get(badge.id).cnt
      : 0;
    const recentScans = badge
      ? db
          .prepare(
            `SELECT al.*, sr.name AS room_name, d.code AS datacenter_code
             FROM access_logs al
             LEFT JOIN server_rooms sr ON sr.id = al.server_room_id
             LEFT JOIN halls h ON h.id = sr.hall_id
             LEFT JOIN datacenters d ON d.id = h.datacenter_id
             WHERE al.badge_id = ?
             ORDER BY al.scanned_at DESC LIMIT 10`
          )
          .all(badge.id)
      : [];

    return res.status(200).json({
      role,
      stats: {
        badge_uid: badge?.badge_uid ?? null,
        badge_type: badge?.badge_type ?? null,
        effective_status: computeEffectiveStatus(badge),
        authorized_rooms: roomCount,
      },
      recent_scans: recentScans.map((s) => ({ ...s, granted: Boolean(s.granted) })),
      datacenter_activity: [],
      scan_summary: { granted_count: 0, denied_count: 0 },
      simulation_running: false,
    });
  }

  const isClient = role === 'client';

  const badges = isClient
    ? db
        .prepare(
          `SELECT b.* FROM badges b
           JOIN users u ON u.id = b.user_id
           WHERE u.company_id = ?`
        )
        .all(companyId)
    : db.prepare('SELECT * FROM badges').all();

  let activeBadges = 0;
  let temporaryBadges = 0;
  let blockedOrExpired = 0;

  for (const b of badges) {
    const eff = computeEffectiveStatus(b);
    if (eff === 'active') activeBadges++;
    else blockedOrExpired++;
    if (b.badge_type === 'temporary') temporaryBadges++;
  }

  const companiesCount = isClient
    ? 1
    : db.prepare('SELECT COUNT(*) AS cnt FROM companies').get().cnt;

  const datacentersCount = isClient
    ? db
        .prepare(
          `SELECT COUNT(DISTINCT d.id) AS cnt
           FROM datacenters d
           JOIN halls h ON h.datacenter_id = d.id
           JOIN server_rooms sr ON sr.hall_id = h.id
           WHERE sr.company_id = ?`
        )
        .get(companyId).cnt
    : db.prepare('SELECT COUNT(*) AS cnt FROM datacenters').get().cnt;

  const roomsCount = isClient
    ? db.prepare('SELECT COUNT(*) AS cnt FROM server_rooms WHERE company_id = ?').get(companyId).cnt
    : db.prepare('SELECT COUNT(*) AS cnt FROM server_rooms').get().cnt;

  const clientsCount = isClient
    ? db
        .prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'client' AND company_id = ?")
        .get(companyId).cnt
    : db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'client'").get().cnt;

  const recentScans = isClient
    ? db
        .prepare(
          `SELECT al.*, sr.name AS room_name, d.code AS datacenter_code,
                  COALESCE(u.first_name || ' ' || u.last_name, 'Onbekend') AS badgeowner_name
           FROM access_logs al
           LEFT JOIN server_rooms sr ON sr.id = al.server_room_id
           LEFT JOIN halls h ON h.id = sr.hall_id
           LEFT JOIN datacenters d ON d.id = h.datacenter_id
           LEFT JOIN badges b ON b.id = al.badge_id
           LEFT JOIN users u ON u.id = b.user_id
           WHERE sr.company_id = ?
           ORDER BY al.scanned_at DESC LIMIT 12`
        )
        .all(companyId)
    : db
        .prepare(
          `SELECT al.*, sr.name AS room_name, d.code AS datacenter_code,
                  COALESCE(u.first_name || ' ' || u.last_name, 'Onbekend') AS badgeowner_name
           FROM access_logs al
           LEFT JOIN server_rooms sr ON sr.id = al.server_room_id
           LEFT JOIN halls h ON h.id = sr.hall_id
           LEFT JOIN datacenters d ON d.id = h.datacenter_id
           LEFT JOIN badges b ON b.id = al.badge_id
           LEFT JOIN users u ON u.id = b.user_id
           ORDER BY al.scanned_at DESC LIMIT 12`
        )
        .all();

  // Overzicht per datacenter voor visuele activiteitsbalken
  const datacenterActivity = isClient
    ? db
        .prepare(
          `SELECT d.code, d.name, d.city,
                  COUNT(DISTINCT sr.id) AS rooms_count,
                  COUNT(al.id) AS scans_count,
                  COALESCE(SUM(CASE WHEN al.granted = 1 THEN 1 ELSE 0 END), 0) AS granted_count
           FROM datacenters d
           JOIN halls h ON h.datacenter_id = d.id
           JOIN server_rooms sr ON sr.hall_id = h.id AND sr.company_id = ?
           LEFT JOIN access_logs al ON al.server_room_id = sr.id
           GROUP BY d.id
           ORDER BY d.code`
        )
        .all(companyId)
    : db
        .prepare(
          `SELECT d.code, d.name, d.city,
                  COUNT(DISTINCT sr.id) AS rooms_count,
                  COUNT(al.id) AS scans_count,
                  COALESCE(SUM(CASE WHEN al.granted = 1 THEN 1 ELSE 0 END), 0) AS granted_count
           FROM datacenters d
           LEFT JOIN halls h ON h.datacenter_id = d.id
           LEFT JOIN server_rooms sr ON sr.hall_id = h.id
           LEFT JOIN access_logs al ON al.server_room_id = sr.id
           GROUP BY d.id
           ORDER BY d.code`
        )
        .all();

  const scanTotals = isClient
    ? db
        .prepare(
          `SELECT COALESCE(SUM(CASE WHEN al.granted = 1 THEN 1 ELSE 0 END), 0) AS granted_count,
                  COALESCE(SUM(CASE WHEN al.granted = 0 THEN 1 ELSE 0 END), 0) AS denied_count
           FROM access_logs al
           JOIN server_rooms sr ON sr.id = al.server_room_id
           WHERE sr.company_id = ?`
        )
        .get(companyId)
    : db
        .prepare(
          `SELECT COALESCE(SUM(CASE WHEN granted = 1 THEN 1 ELSE 0 END), 0) AS granted_count,
                  COALESCE(SUM(CASE WHEN granted = 0 THEN 1 ELSE 0 END), 0) AS denied_count
           FROM access_logs`
        )
        .get();

  const activeInRoomsCount = isClient
    ? db
        .prepare(
          `SELECT COUNT(*) AS cnt
           FROM room_sessions rs
           JOIN server_rooms sr ON sr.id = rs.server_room_id
           WHERE rs.exited_at IS NULL AND sr.company_id = ?`
        )
        .get(companyId).cnt
    : db.prepare('SELECT COUNT(*) AS cnt FROM room_sessions WHERE exited_at IS NULL').get().cnt;

  return res.status(200).json({
    role,
    stats: {
      companies: companiesCount,
      datacenters: datacentersCount,
      server_rooms: roomsCount,
      clients: clientsCount,
      badgeowners: badges.length,
      active_badges: activeBadges,
      temporary_badges: temporaryBadges,
      blocked_or_expired: blockedOrExpired,
      active_in_rooms: activeInRoomsCount,
    },
    recent_scans: recentScans.map((s) => ({ ...s, granted: Boolean(s.granted) })),
    datacenter_activity: datacenterActivity,
    scan_summary: {
      granted_count: Number(scanTotals?.granted_count ?? 0),
      denied_count: Number(scanTotals?.denied_count ?? 0),
    },
    simulation_running: isSimulationRunning(),
  });
});

export default router;
