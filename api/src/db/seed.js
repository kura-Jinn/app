import bcrypt from 'bcryptjs';
import { db, initSchema } from './database.js';

export function seedIfEmpty() {
  initSchema();

  const count = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  if (count > 0) {
    seedRoomSessionsIfEmpty();
    return false;
  }

  const hash = (pw) => bcrypt.hashSync(pw, 10);
  const now = new Date();
  const daysFromNow = (days) =>
    new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();

  db.exec('BEGIN');
  try {
    // 1. Companies
    const insertCompany = db.prepare(
      'INSERT INTO companies (name, vat_number, contact_email, phone) VALUES (?, ?, ?, ?)'
    );
    const nordCloudId = insertCompany.run(
      'NordCloud NV',
      'BE0845.123.456',
      'ops@nordcloud.be',
      '+32 2 555 01 10'
    ).lastInsertRowid;
    const finTechId = insertCompany.run(
      'Flanders FinTech BV',
      'BE0712.987.654',
      'infra@flandersfintech.be',
      '+32 3 555 02 20'
    ).lastInsertRowid;
    const mediDataId = insertCompany.run(
      'MediData Belgium NV',
      'BE0699.444.321',
      'security@medidata.be',
      '+32 9 555 03 30'
    ).lastInsertRowid;

    // 2. Datacenters
    const insertDc = db.prepare(
      'INSERT INTO datacenters (code, name, city, address) VALUES (?, ?, ?, ?)'
    );
    const dcBruId = insertDc.run(
      'DC-BRU-01',
      'Brussels North Tier-IV',
      'Brussel',
      'Da Vincilaan 14, 1930 Zaventem'
    ).lastInsertRowid;
    const dcAntId = insertDc.run(
      'DC-ANT-01',
      'Antwerp Port Edge',
      'Antwerpen',
      'Noorderlaan 88, 2030 Antwerpen'
    ).lastInsertRowid;
    const dcGntId = insertDc.run(
      'DC-GNT-01',
      'Ghent Tech Campus',
      'Gent',
      'Technologiepark 42, 9052 Zwijnaarde'
    ).lastInsertRowid;

    // 3. Halls (Zalen) - multiple halls per datacenter
    const insertHall = db.prepare(
      'INSERT INTO halls (datacenter_id, name, floor) VALUES (?, ?, ?)'
    );
    const bruHallA = insertHall.run(dcBruId, 'Zaal A', 'Gelijkvloers').lastInsertRowid;
    const bruHallB = insertHall.run(dcBruId, 'Zaal B', 'Verdieping 1').lastInsertRowid;
    const antHallA = insertHall.run(dcAntId, 'Zaal A', 'Gelijkvloers').lastInsertRowid;
    const antHallB = insertHall.run(dcAntId, 'Zaal B', 'Verdieping 2').lastInsertRowid;
    const gntHallA = insertHall.run(dcGntId, 'Zaal A', 'Gelijkvloers').lastInsertRowid;
    const gntHallB = insertHall.run(dcGntId, 'Zaal B', 'Verdieping 1').lastInsertRowid;

    // 4. Server Rooms - every company has rooms across multiple halls & multiple datacenters
    const insertRoom = db.prepare(
      'INSERT INTO server_rooms (hall_id, company_id, room_code, name, security_level) VALUES (?, ?, ?, ?, ?)'
    );
    // NordCloud NV: 4 rooms across 3 datacenters & 4 halls
    const ncBruA = insertRoom.run(bruHallA, nordCloudId, 'BRU1-A-101', 'NordCloud Core Cage 101', 'critical').lastInsertRowid;
    const ncBruB = insertRoom.run(bruHallB, nordCloudId, 'BRU1-B-102', 'NordCloud Storage Pod 102', 'high').lastInsertRowid;
    const ncAntA = insertRoom.run(antHallA, nordCloudId, 'ANT1-A-201', 'NordCloud Edge Rack 201', 'standard').lastInsertRowid;
    const ncGntA = insertRoom.run(gntHallA, nordCloudId, 'GNT1-A-301', 'NordCloud DR Vault 301', 'high').lastInsertRowid;

    // Flanders FinTech BV: 3 rooms across 2 datacenters & 3 halls
    const ffBruB = insertRoom.run(bruHallB, finTechId, 'BRU1-B-105', 'FinTech Ledger Vault 105', 'critical').lastInsertRowid;
    const ffAntA = insertRoom.run(antHallA, finTechId, 'ANT1-A-205', 'FinTech Payments Suite 205', 'critical').lastInsertRowid;
    const ffAntB = insertRoom.run(antHallB, finTechId, 'ANT1-B-206', 'FinTech Analytics Cage 206', 'high').lastInsertRowid;

    // MediData Belgium NV: 3 rooms across 2 datacenters & 3 halls
    const mdBruA = insertRoom.run(bruHallA, mediDataId, 'BRU1-A-109', 'MediData Clinical Core 109', 'critical').lastInsertRowid;
    const mdGntA = insertRoom.run(gntHallA, mediDataId, 'GNT1-A-305', 'MediData Genomics Rack 305', 'high').lastInsertRowid;
    const mdGntB = insertRoom.run(gntHallB, mediDataId, 'GNT1-B-306', 'MediData Backup Suite 306', 'standard').lastInsertRowid;

    // 5. Users (all 5 roles; NordCloud has 2 clients to demonstrate multi-client company rule)
    const insertUser = db.prepare(
      `INSERT INTO users (email, password_hash, role, first_name, last_name, phone, emergency_contact, company_id, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`
    );

    const superadminId = insertUser.run(
      'superadmin@datacenter.be',
      hash('SuperAdmin123!'),
      'superadmin',
      'Elena',
      'Vandenberghe',
      '+32 470 00 00 01',
      'NOC Hotline +32 2 555 00 00',
      null
    ).lastInsertRowid;

    insertUser.run(
      'noc@datacenter.be',
      hash('NocAdmin123!'),
      'noc_admin',
      'Bram',
      'Peeters',
      '+32 470 00 00 02',
      'NOC Lead +32 2 555 00 01',
      null
    );

    insertUser.run(
      'security@datacenter.be',
      hash('Security123!'),
      'security',
      'Katrien',
      'De Smet',
      '+32 470 00 00 03',
      'Security Desk +32 2 555 00 99',
      null
    );

    const ncClient1Id = insertUser.run(
      'client@nordcloud.be',
      hash('Client123!'),
      'client',
      'Pieter',
      'Van Dijk',
      '+32 475 11 22 33',
      'NordCloud Ops +32 2 555 01 10',
      nordCloudId
    ).lastInsertRowid;

    insertUser.run(
      'client2@nordcloud.be',
      hash('Client123!'),
      'client',
      'Lotte',
      'Bogaert',
      '+32 475 11 22 44',
      'NordCloud Ops +32 2 555 01 10',
      nordCloudId
    );

    const ffClientId = insertUser.run(
      'client@flandersfintech.be',
      hash('Client123!'),
      'client',
      'Wouter',
      'Willems',
      '+32 476 22 33 44',
      'FinTech SOC +32 3 555 02 20',
      finTechId
    ).lastInsertRowid;

    // 6. Badgeowners + Badges + Selective Room Access
    const insertBadge = db.prepare(
      `INSERT INTO badges (user_id, badge_uid, badge_type, status, valid_from, valid_until, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertAccess = db.prepare(
      `INSERT INTO badgeowner_room_access (badge_id, server_room_id, granted_by)
       VALUES (?, ?, ?)`
    );

    // Badgeowner 1: Jan Peeters (NordCloud, permanent, active, 2 of 4 rooms)
    const bo1User = insertUser.run(
      'jan.peeters@nordcloud.be',
      hash('Badge123!'),
      'badgeowner',
      'Jan',
      'Peeters',
      '+32 478 10 20 30',
      'Marie Peeters (+32 478 10 20 31)',
      nordCloudId
    ).lastInsertRowid;
    const bo1Badge = insertBadge.run(
      bo1User,
      'DC-BDG-1001',
      'permanent',
      'active',
      daysFromNow(-120),
      null,
      'Senior Infrastructure Engineer - Brussel & Antwerpen',
      ncClient1Id
    ).lastInsertRowid;
    insertAccess.run(bo1Badge, ncBruA, ncClient1Id);
    insertAccess.run(bo1Badge, ncAntA, ncClient1Id);

    // Badgeowner 2: Sofie Vermeulen (NordCloud, temporary, active, 1 of 4 rooms)
    const bo2User = insertUser.run(
      'sofie.vermeulen@nordcloud.be',
      hash('Badge123!'),
      'badgeowner',
      'Sofie',
      'Vermeulen',
      '+32 478 40 50 60',
      'Koen Vermeulen (+32 478 40 50 61)',
      nordCloudId
    ).lastInsertRowid;
    const bo2Badge = insertBadge.run(
      bo2User,
      'DC-BDG-1002',
      'temporary',
      'active',
      daysFromNow(-2),
      daysFromNow(14),
      'Tijdelijke storage migratie in Zaal B',
      ncClient1Id
    ).lastInsertRowid;
    insertAccess.run(bo2Badge, ncBruB, ncClient1Id);

    // Badgeowner 3: Thomas De Wit (NordCloud, temporary, EXPIRED, 1 room)
    const bo3User = insertUser.run(
      'thomas.dewit@nordcloud.be',
      hash('Badge123!'),
      'badgeowner',
      'Thomas',
      'De Wit',
      '+32 478 70 80 90',
      'NordCloud Desk (+32 2 555 01 10)',
      nordCloudId
    ).lastInsertRowid;
    const bo3Badge = insertBadge.run(
      bo3User,
      'DC-BDG-1003',
      'temporary',
      'active',
      daysFromNow(-20),
      daysFromNow(-1),
      'Externe bekabeling contractor (verlopen)',
      ncClient1Id
    ).lastInsertRowid;
    insertAccess.run(bo3Badge, ncGntA, ncClient1Id);

    // Badgeowner 4: Lisa Janssens (Flanders FinTech, permanent, active, 2 of 3 rooms)
    const bo4User = insertUser.run(
      'lisa.janssens@flandersfintech.be',
      hash('Badge123!'),
      'badgeowner',
      'Lisa',
      'Janssens',
      '+32 479 11 22 33',
      'Tom Janssens (+32 479 11 22 34)',
      finTechId
    ).lastInsertRowid;
    const bo4Badge = insertBadge.run(
      bo4User,
      'DC-BDG-2001',
      'permanent',
      'active',
      daysFromNow(-90),
      null,
      'Lead Security Architect',
      ffClientId
    ).lastInsertRowid;
    insertAccess.run(bo4Badge, ffBruB, ffClientId);
    insertAccess.run(bo4Badge, ffAntA, ffClientId);

    // Badgeowner 5: Kevin Maes (Flanders FinTech, permanent, SUSPENDED)
    const bo5User = insertUser.run(
      'kevin.maes@flandersfintech.be',
      hash('Badge123!'),
      'badgeowner',
      'Kevin',
      'Maes',
      '+32 479 44 55 66',
      'FinTech HR (+32 3 555 02 21)',
      finTechId
    ).lastInsertRowid;
    const bo5Badge = insertBadge.run(
      bo5User,
      'DC-BDG-2002',
      'permanent',
      'suspended',
      daysFromNow(-180),
      null,
      'Badge tijdelijk geblokkeerd na verliesmelding',
      ffClientId
    ).lastInsertRowid;
    insertAccess.run(bo5Badge, ffAntB, ffClientId);

    // Badgeowner 6: Anouk Claes (MediData, temporary, active, 2 of 3 rooms)
    const bo6User = insertUser.run(
      'anouk.claes@medidata.be',
      hash('Badge123!'),
      'badgeowner',
      'Anouk',
      'Claes',
      '+32 477 88 99 00',
      'MediData Ops (+32 9 555 03 30)',
      mediDataId
    ).lastInsertRowid;
    const bo6Badge = insertBadge.run(
      bo6User,
      'DC-BDG-3001',
      'temporary',
      'active',
      daysFromNow(-1),
      daysFromNow(30),
      'Audit & firmware upgrade Q4',
      superadminId
    ).lastInsertRowid;
    insertAccess.run(bo6Badge, mdBruA, superadminId);
    insertAccess.run(bo6Badge, mdGntA, superadminId);

    // 7. Initial Scanner Logs
    const insertLog = db.prepare(
      `INSERT INTO access_logs (badge_uid, badge_id, server_room_id, room_code, granted, reason, scanned_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    insertLog.run('DC-BDG-1001', bo1Badge, ncBruA, 'BRU1-A-101', 1, 'Toegang verleend', daysFromNow(-0.08));
    insertLog.run('DC-BDG-1001', bo1Badge, ncBruB, 'BRU1-B-102', 0, 'Geen toegangsrecht voor deze serverruimte', daysFromNow(-0.06));
    insertLog.run('DC-BDG-1003', bo3Badge, ncGntA, 'GNT1-A-301', 0, 'Tijdelijke badge is verlopen', daysFromNow(-0.03));
    insertLog.run('DC-BDG-2001', bo4Badge, ffAntA, 'ANT1-A-205', 1, 'Toegang verleend', daysFromNow(-0.01));

    db.exec('COMMIT');
    seedRoomSessionsIfEmpty();
    return true;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/**
 * Vult voorbeeld-ruimtebezoeken aan indien room_sessions nog leeg is (werkt ook op bestaande DB's).
 */
export function seedRoomSessionsIfEmpty() {
  const existing = db.prepare('SELECT COUNT(*) AS cnt FROM room_sessions').get().cnt;
  if (existing > 0) {
    // Vul een eerste voorbeeldverslag in als er nog geen enkel logboek is ingevuld
    const filled = db
      .prepare("SELECT COUNT(*) AS cnt FROM room_sessions WHERE work_log != ''")
      .get().cnt;
    if (filled === 0) {
      db.prepare(
        `UPDATE room_sessions
         SET work_log = ?, work_log_updated_at = COALESCE(exited_at, datetime('now'))
         WHERE id = (SELECT id FROM room_sessions WHERE exited_at IS NOT NULL ORDER BY id ASC LIMIT 1)`
      ).run('Defecte SFP+ uplink module op core-switch SW-02 vervangen en redundantie getest.');
    }
    return;
  }

  const findBadge = db.prepare('SELECT id, user_id FROM badges WHERE badge_uid = ?');
  const findRoom = db.prepare('SELECT id FROM server_rooms WHERE room_code = ?');
  const insertSession = db.prepare(
    `INSERT INTO room_sessions (badge_id, user_id, server_room_id, entered_at, exited_at, duration_seconds, work_log, work_log_updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const now = Date.now();
  const minsAgo = (m) => new Date(now - m * 60 * 1000).toISOString();

  const samples = [
    // Afgerond bezoek 1: Jan Peeters in BRU1-A-101 (met ingevuld werkverslag)
    {
      uid: 'DC-BDG-1001',
      room: 'BRU1-A-101',
      enterMin: 185,
      exitMin: 137.75,
      workLog: 'Defecte SFP+ uplink module op core-switch SW-02 vervangen en redundantie getest.',
    },
    // Afgerond bezoek 2: Lisa Janssens in ANT1-A-205 (nog in te vullen)
    { uid: 'DC-BDG-2001', room: 'ANT1-A-205', enterMin: 120, exitMin: 87.33, workLog: '' },
    // Afgerond bezoek 3: Anouk Claes in GNT1-A-305 (met ingevuld werkverslag)
    {
      uid: 'DC-BDG-3001',
      room: 'GNT1-A-305',
      enterMin: 95,
      exitMin: 23,
      workLog: 'Q4 firmware-update op storage nodes 01-04 uitgevoerd en RAID-status geverifieerd.',
    },
    // Actief bezoek (nog steeds aanwezig): Sofie Vermeulen in BRU1-B-102
    { uid: 'DC-BDG-1002', room: 'BRU1-B-102', enterMin: 18, exitMin: null, workLog: '' },
  ];

  for (const s of samples) {
    const b = findBadge.get(s.uid);
    const r = findRoom.get(s.room);
    if (!b || !r) continue;
    const enteredAt = minsAgo(s.enterMin);
    const exitedAt = s.exitMin !== null ? minsAgo(s.exitMin) : null;
    const duration =
      exitedAt !== null ? Math.max(1, Math.round((s.enterMin - s.exitMin) * 60)) : null;
    const updatedAt = s.workLog ? exitedAt : null;
    insertSession.run(b.id, b.user_id, r.id, enteredAt, exitedAt, duration, s.workLog, updatedAt);
  }
}

// Allow direct execution via `npm run seed`
if (process.argv[1]?.endsWith('seed.js')) {
  const seeded = seedIfEmpty();
  console.log(seeded ? 'Database seeded successfully.' : 'Database already contains data.');
}
