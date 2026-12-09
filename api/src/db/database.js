import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });

export const db = new DatabaseSync(config.dbPath);

db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS companies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      vat_number TEXT NOT NULL UNIQUE,
      contact_email TEXT NOT NULL,
      phone TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS datacenters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      address TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS halls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      datacenter_id INTEGER NOT NULL REFERENCES datacenters(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      floor TEXT NOT NULL,
      UNIQUE(datacenter_id, name)
    );

    CREATE TABLE IF NOT EXISTS server_rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hall_id INTEGER NOT NULL REFERENCES halls(id) ON DELETE CASCADE,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      room_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      security_level TEXT NOT NULL DEFAULT 'standard'
        CHECK(security_level IN ('standard', 'high', 'critical'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL
        CHECK(role IN ('superadmin', 'noc_admin', 'security', 'client', 'badgeowner')),
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      emergency_contact TEXT NOT NULL DEFAULT '',
      avatar_url TEXT DEFAULT NULL,
      company_id INTEGER REFERENCES companies(id) ON DELETE CASCADE,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK(
        (role NOT IN ('client', 'badgeowner')) OR (company_id IS NOT NULL)
      )
    );

    CREATE TABLE IF NOT EXISTS badges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      badge_uid TEXT NOT NULL UNIQUE,
      badge_type TEXT NOT NULL CHECK(badge_type IN ('permanent', 'temporary')),
      status TEXT NOT NULL DEFAULT 'active'
        CHECK(status IN ('active', 'suspended', 'revoked')),
      clearance_level TEXT NOT NULL DEFAULT 'critical'
        CHECK(clearance_level IN ('standard', 'high', 'critical')),
      visitor_origin TEXT NOT NULL DEFAULT 'employee'
        CHECK(visitor_origin IN ('employee', 'partner_company', 'external')),
      source_company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
      valid_from TEXT NOT NULL,
      valid_until TEXT,
      notes TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK(badge_type = 'permanent' OR valid_until IS NOT NULL)
    );

    CREATE TABLE IF NOT EXISTS badgeowner_room_access (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      badge_id INTEGER NOT NULL REFERENCES badges(id) ON DELETE CASCADE,
      server_room_id INTEGER NOT NULL REFERENCES server_rooms(id) ON DELETE CASCADE,
      granted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      granted_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(badge_id, server_room_id)
    );

    CREATE TABLE IF NOT EXISTS access_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      badge_uid TEXT NOT NULL,
      badge_id INTEGER REFERENCES badges(id) ON DELETE SET NULL,
      server_room_id INTEGER REFERENCES server_rooms(id) ON DELETE SET NULL,
      room_code TEXT NOT NULL,
      granted INTEGER NOT NULL,
      reason TEXT NOT NULL,
      scanned_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS room_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      badge_id INTEGER NOT NULL REFERENCES badges(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      server_room_id INTEGER NOT NULL REFERENCES server_rooms(id) ON DELETE CASCADE,
      entered_at TEXT NOT NULL,
      exited_at TEXT DEFAULT NULL,
      duration_seconds INTEGER DEFAULT NULL,
      work_log TEXT NOT NULL DEFAULT '',
      work_log_updated_at TEXT DEFAULT NULL
    );
  `);

  // Idempotente migratie voor bestaande lokale databases
  const userCols = db.prepare('PRAGMA table_info(users)').all();
  if (!userCols.some((c) => c.name === 'avatar_url')) {
    db.exec('ALTER TABLE users ADD COLUMN avatar_url TEXT DEFAULT NULL');
  }

  const sessionCols = db.prepare('PRAGMA table_info(room_sessions)').all();
  if (!sessionCols.some((c) => c.name === 'work_log')) {
    db.exec("ALTER TABLE room_sessions ADD COLUMN work_log TEXT NOT NULL DEFAULT ''");
  }
  if (!sessionCols.some((c) => c.name === 'work_log_updated_at')) {
    db.exec('ALTER TABLE room_sessions ADD COLUMN work_log_updated_at TEXT DEFAULT NULL');
  }

  const badgeCols = db.prepare('PRAGMA table_info(badges)').all();
  if (!badgeCols.some((c) => c.name === 'clearance_level')) {
    db.exec("ALTER TABLE badges ADD COLUMN clearance_level TEXT NOT NULL DEFAULT 'critical'");
  }
  if (!badgeCols.some((c) => c.name === 'visitor_origin')) {
    db.exec("ALTER TABLE badges ADD COLUMN visitor_origin TEXT NOT NULL DEFAULT 'employee'");
  }
  if (!badgeCols.some((c) => c.name === 'source_company_id')) {
    db.exec('ALTER TABLE badges ADD COLUMN source_company_id INTEGER DEFAULT NULL');
  }
}

export const CLEARANCE_RANK = {
  standard: 1,
  high: 2,
  critical: 3,
};

/**
 * Bepaalt het hoogste beveiligingsniveau (clearance) dat een badgeowner op zijn eigen bedrijfs-site heeft.
 */
export function computeOwnSiteClearance(badgeId) {
  const rows = db
    .prepare(
      `SELECT sr.security_level
       FROM badgeowner_room_access bra
       JOIN server_rooms sr ON sr.id = bra.server_room_id
       WHERE bra.badge_id = ?`
    )
    .all(badgeId);

  let highest = 'standard';
  for (const r of rows) {
    if ((CLEARANCE_RANK[r.security_level] ?? 0) > CLEARANCE_RANK[highest]) {
      highest = r.security_level;
    }
  }
  return highest;
}

export function computeEffectiveStatus(badge) {
  if (!badge) return 'unknown';
  if (badge.status !== 'active') {
    return badge.status;
  }
  const now = new Date();
  if (badge.valid_from && new Date(badge.valid_from) > now) {
    return 'scheduled';
  }
  if (badge.valid_until && new Date(badge.valid_until) < now) {
    return 'expired';
  }
  return 'active';
}

/**
 * Haalt één veilige gebruiker (zonder password_hash) inclusief bedrijfsnaam op.
 */
export function findUserById(userId) {
  return db
    .prepare(
      `SELECT u.id, u.email, u.role, u.first_name, u.last_name, u.phone,
              u.emergency_contact, u.avatar_url, u.company_id, u.is_active,
              c.name AS company_name
       FROM users u
       LEFT JOIN companies c ON c.id = u.company_id
       WHERE u.id = ?`
    )
    .get(userId);
}
