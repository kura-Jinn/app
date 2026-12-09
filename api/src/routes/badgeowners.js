import crypto from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db, computeEffectiveStatus } from '../db/database.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { broadcastEvent } from '../ws/hub.js';

const router = Router();

/**
 * Genereert een unieke badge-UID zoals DC-BDG-8F4A21.
 */
function generateBadgeUid() {
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `DC-BDG-${suffix}`;
}

/**
 * Haalt volledige badgeowner-records op inclusief badge-status en toegewezen serverruimtes.
 */
function fetchBadgeowners({ companyId = null, userId = null } = {}) {
  const conditions = ["u.role = 'badgeowner'"];
  const params = [];

  if (companyId !== null) {
    conditions.push('u.company_id = ?');
    params.push(companyId);
  }
  if (userId !== null) {
    conditions.push('u.id = ?');
    params.push(userId);
  }

  const rows = db
    .prepare(
      `SELECT u.id, u.email, u.first_name, u.last_name, u.phone, u.emergency_contact,
              u.avatar_url, u.company_id, u.is_active, u.created_at, u.updated_at,
              c.name AS company_name,
              b.id AS badge_id, b.badge_uid, b.badge_type, b.status AS badge_status,
              b.valid_from, b.valid_until, b.notes
       FROM users u
       JOIN companies c ON c.id = u.company_id
       JOIN badges b ON b.user_id = u.id
       WHERE ${conditions.join(' AND ')}
       ORDER BY c.name, u.last_name, u.first_name`
    )
    .all(...params);

  const getRoomsStmt = db.prepare(
    `SELECT sr.id, sr.room_code, sr.name, sr.security_level,
            h.name AS hall_name, h.floor,
            d.code AS datacenter_code, d.name AS datacenter_name, d.city
     FROM badgeowner_room_access bra
     JOIN server_rooms sr ON sr.id = bra.server_room_id
     JOIN halls h ON h.id = sr.hall_id
     JOIN datacenters d ON d.id = h.datacenter_id
     WHERE bra.badge_id = ?
     ORDER BY d.code, h.name, sr.room_code`
  );

  return rows.map((row) => ({
    id: row.id,
    email: row.email,
    first_name: row.first_name,
    last_name: row.last_name,
    phone: row.phone,
    emergency_contact: row.emergency_contact,
    avatar_url: row.avatar_url ?? null,
    company_id: row.company_id,
    company_name: row.company_name,
    is_active: Boolean(row.is_active),
    created_at: row.created_at,
    updated_at: row.updated_at,
    badge: {
      id: row.badge_id,
      badge_uid: row.badge_uid,
      badge_type: row.badge_type,
      status: row.badge_status,
      effective_status: computeEffectiveStatus({
        status: row.badge_status,
        valid_from: row.valid_from,
        valid_until: row.valid_until,
      }),
      valid_from: row.valid_from,
      valid_until: row.valid_until,
      notes: row.notes,
    },
    rooms: getRoomsStmt.all(row.badge_id),
  }));
}

/**
 * Bedrijfsregel: valideert dat elke toegewezen serverruimte effectief behoort tot de company van de badgeowner.
 */
function validateCompanyRooms(companyId, roomIds) {
  if (!Array.isArray(roomIds)) {
    return { valid: false, error: 'room_ids moet een array zijn.' };
  }
  const uniqueIds = [...new Set(roomIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (uniqueIds.length === 0) {
    return { valid: true, ids: [] };
  }

  const placeholders = uniqueIds.map(() => '?').join(',');
  const matching = db
    .prepare(
      `SELECT id FROM server_rooms WHERE id IN (${placeholders}) AND company_id = ?`
    )
    .all(...uniqueIds, companyId);

  if (matching.length !== uniqueIds.length) {
    return {
      valid: false,
      error: 'Een of meer geselecteerde serverruimtes behoren niet tot dit bedrijf.',
    };
  }
  return { valid: true, ids: uniqueIds };
}

// GET /api/badgeowners - Superadmin, NOC admin, Security (read-only) & Client (eigen company)
router.get(
  '/',
  requireAuth,
  requireRoles('superadmin', 'noc_admin', 'security', 'client'),
  (req, res) => {
    const companyFilter =
      req.user.role === 'client'
        ? req.user.company_id
        : req.query.company_id
          ? Number(req.query.company_id)
          : null;

    const badgeowners = fetchBadgeowners({ companyId: companyFilter });
    return res.status(200).json({ badgeowners });
  }
);

// GET /api/badgeowners/:id
router.get('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const [badgeowner] = fetchBadgeowners({ userId: id });
  if (!badgeowner) {
    return res.status(404).json({ error: 'Badgeowner niet gevonden.' });
  }

  if (req.user.role === 'client' && badgeowner.company_id !== req.user.company_id) {
    return res.status(403).json({ error: 'Geen toegang tot badgeowners van een ander bedrijf.' });
  }
  if (req.user.role === 'badgeowner' && badgeowner.id !== req.user.id) {
    return res.status(403).json({ error: 'Je kunt enkel je eigen badgegegevens raadplegen.' });
  }

  return res.status(200).json({ badgeowner });
});

// POST /api/badgeowners - Aanmaken van een langdurige of tijdelijke badgeowner
router.post(
  '/',
  requireAuth,
  requireRoles('superadmin', 'noc_admin', 'client'),
  (req, res) => {
    const {
      email,
      password,
      first_name,
      last_name,
      phone = '',
      emergency_contact = '',
      company_id,
      badge_uid,
      badge_type = 'permanent',
      status = 'active',
      valid_from,
      valid_until = null,
      notes = '',
      room_ids = [],
    } = req.body ?? {};

    if (!email || !password || !first_name || !last_name) {
      return res
        .status(400)
        .json({ error: 'E-mail, wachtwoord, voornaam en achternaam zijn verplicht.' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Wachtwoord moet minstens 6 tekens bevatten.' });
    }
    if (!['permanent', 'temporary'].includes(badge_type)) {
      return res.status(400).json({ error: 'badge_type moet permanent of temporary zijn.' });
    }
    if (!['active', 'suspended', 'revoked'].includes(status)) {
      return res.status(400).json({ error: 'Ongeldige badge-status.' });
    }

    // Clients mogen enkel badgeowners aanmaken voor hun eigen bedrijf
    const targetCompanyId =
      req.user.role === 'client' ? req.user.company_id : Number(company_id);
    if (!targetCompanyId) {
      return res.status(400).json({ error: 'Bedrijf (company_id) is verplicht.' });
    }
    const company = db.prepare('SELECT id FROM companies WHERE id = ?').get(targetCompanyId);
    if (!company) {
      return res.status(404).json({ error: 'Bedrijf niet gevonden.' });
    }

    const resolvedValidFrom = valid_from ? new Date(valid_from).toISOString() : new Date().toISOString();
    const resolvedValidUntil = valid_until ? new Date(valid_until).toISOString() : null;

    if (badge_type === 'temporary') {
      if (!resolvedValidUntil) {
        return res
          .status(400)
          .json({ error: 'Een tijdelijke badge vereist een einddatum (valid_until).' });
      }
      if (new Date(resolvedValidUntil) <= new Date(resolvedValidFrom)) {
        return res
          .status(400)
          .json({ error: 'Einddatum moet na de startdatum liggen.' });
      }
    }

    const roomValidation = validateCompanyRooms(targetCompanyId, room_ids);
    if (!roomValidation.valid) {
      return res.status(400).json({ error: roomValidation.error });
    }

    const finalBadgeUid = badge_uid ? String(badge_uid).trim().toUpperCase() : generateBadgeUid();
    const hash = bcrypt.hashSync(String(password), 10);

    db.exec('BEGIN');
    try {
      const userInfo = db
        .prepare(
          `INSERT INTO users (email, password_hash, role, first_name, last_name, phone, emergency_contact, company_id, is_active)
           VALUES (?, ?, 'badgeowner', ?, ?, ?, ?, ?, 1)`
        )
        .run(
          String(email).trim().toLowerCase(),
          hash,
          String(first_name).trim(),
          String(last_name).trim(),
          String(phone).trim(),
          String(emergency_contact).trim(),
          targetCompanyId
        );

      const badgeInfo = db
        .prepare(
          `INSERT INTO badges (user_id, badge_uid, badge_type, status, valid_from, valid_until, notes, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          userInfo.lastInsertRowid,
          finalBadgeUid,
          badge_type,
          status,
          resolvedValidFrom,
          badge_type === 'temporary' ? resolvedValidUntil : resolvedValidUntil,
          String(notes).trim(),
          req.user.id
        );

      const insertAccess = db.prepare(
        'INSERT INTO badgeowner_room_access (badge_id, server_room_id, granted_by) VALUES (?, ?, ?)'
      );
      for (const roomId of roomValidation.ids) {
        insertAccess.run(badgeInfo.lastInsertRowid, roomId, req.user.id);
      }

      db.exec('COMMIT');

      const [badgeowner] = fetchBadgeowners({ userId: Number(userInfo.lastInsertRowid) });
      broadcastEvent(
        'badgeowner:created',
        { userId: badgeowner.id, badgeUid: badgeowner.badge.badge_uid },
        { companyId: targetCompanyId }
      );
      return res.status(201).json({ badgeowner });
    } catch (err) {
      db.exec('ROLLBACK');
      if (String(err.message).includes('UNIQUE')) {
        return res
          .status(409)
          .json({ error: 'E-mailadres of badge-UID bestaat al in het systeem.' });
      }
      throw err;
    }
  }
);

// PUT /api/badgeowners/:id - Volledig bijwerken van badgeowner, badge en toegangsrechten
router.put(
  '/:id',
  requireAuth,
  requireRoles('superadmin', 'noc_admin', 'client'),
  (req, res) => {
    const id = Number(req.params.id);
    const [existing] = fetchBadgeowners({ userId: id });
    if (!existing) {
      return res.status(404).json({ error: 'Badgeowner niet gevonden.' });
    }

    if (req.user.role === 'client' && existing.company_id !== req.user.company_id) {
      return res.status(403).json({ error: 'Geen rechten voor badgeowners van een ander bedrijf.' });
    }

    const nextEmail =
      req.body?.email !== undefined ? String(req.body.email).trim().toLowerCase() : existing.email;
    const nextFirst =
      req.body?.first_name !== undefined ? String(req.body.first_name).trim() : existing.first_name;
    const nextLast =
      req.body?.last_name !== undefined ? String(req.body.last_name).trim() : existing.last_name;
    const nextPhone =
      req.body?.phone !== undefined ? String(req.body.phone).trim() : existing.phone;
    const nextEmergency =
      req.body?.emergency_contact !== undefined
        ? String(req.body.emergency_contact).trim()
        : existing.emergency_contact;
    const nextBadgeType =
      req.body?.badge_type !== undefined ? String(req.body.badge_type) : existing.badge.badge_type;
    const nextStatus =
      req.body?.status !== undefined ? String(req.body.status) : existing.badge.status;
    const nextNotes =
      req.body?.notes !== undefined ? String(req.body.notes).trim() : existing.badge.notes;
    const nextValidFrom =
      req.body?.valid_from !== undefined
        ? new Date(req.body.valid_from).toISOString()
        : existing.badge.valid_from;
    const nextValidUntil =
      req.body?.valid_until !== undefined
        ? req.body.valid_until
          ? new Date(req.body.valid_until).toISOString()
          : null
        : existing.badge.valid_until;

    if (!['permanent', 'temporary'].includes(nextBadgeType)) {
      return res.status(400).json({ error: 'badge_type moet permanent of temporary zijn.' });
    }
    if (!['active', 'suspended', 'revoked'].includes(nextStatus)) {
      return res.status(400).json({ error: 'Ongeldige badge-status.' });
    }
    if (nextBadgeType === 'temporary') {
      if (!nextValidUntil) {
        return res
          .status(400)
          .json({ error: 'Een tijdelijke badge vereist een einddatum (valid_until).' });
      }
      if (new Date(nextValidUntil) <= new Date(nextValidFrom)) {
        return res.status(400).json({ error: 'Einddatum moet na de startdatum liggen.' });
      }
    }

    let validatedRoomIds = null;
    if (req.body?.room_ids !== undefined) {
      const check = validateCompanyRooms(existing.company_id, req.body.room_ids);
      if (!check.valid) {
        return res.status(400).json({ error: check.error });
      }
      validatedRoomIds = check.ids;
    }

    const newPassword = req.body?.password ? String(req.body.password) : '';
    if (newPassword && newPassword.length < 6) {
      return res.status(400).json({ error: 'Wachtwoord moet minstens 6 tekens bevatten.' });
    }

    // Verdediging in de diepte: bind ook company_id en role direct in de SQL WHERE-clausule
    const scopedCompanyId =
      req.user.role === 'client' ? req.user.company_id : existing.company_id;

    db.exec('BEGIN');
    try {
      if (newPassword) {
        const hash = bcrypt.hashSync(newPassword, 10);
        db.prepare(
          `UPDATE users
           SET email = ?, password_hash = ?, first_name = ?, last_name = ?,
               phone = ?, emergency_contact = ?, updated_at = datetime('now')
           WHERE id = ? AND company_id = ? AND role = 'badgeowner'`
        ).run(nextEmail, hash, nextFirst, nextLast, nextPhone, nextEmergency, id, scopedCompanyId);
      } else {
        db.prepare(
          `UPDATE users
           SET email = ?, first_name = ?, last_name = ?,
               phone = ?, emergency_contact = ?, updated_at = datetime('now')
           WHERE id = ? AND company_id = ? AND role = 'badgeowner'`
        ).run(nextEmail, nextFirst, nextLast, nextPhone, nextEmergency, id, scopedCompanyId);
      }

      db.prepare(
        `UPDATE badges
         SET badge_type = ?, status = ?, valid_from = ?, valid_until = ?, notes = ?,
             updated_at = datetime('now')
         WHERE id = ? AND user_id = ?`
      ).run(
        nextBadgeType,
        nextStatus,
        nextValidFrom,
        nextBadgeType === 'permanent' ? null : nextValidUntil,
        nextNotes,
        existing.badge.id,
        id
      );

      if (validatedRoomIds !== null) {
        db.prepare('DELETE FROM badgeowner_room_access WHERE badge_id = ?').run(existing.badge.id);
        const insertAccess = db.prepare(
          'INSERT INTO badgeowner_room_access (badge_id, server_room_id, granted_by) VALUES (?, ?, ?)'
        );
        for (const roomId of validatedRoomIds) {
          insertAccess.run(existing.badge.id, roomId, req.user.id);
        }
      }

      db.exec('COMMIT');

      const [badgeowner] = fetchBadgeowners({ userId: id });
      broadcastEvent(
        'badgeowner:updated',
        { userId: id, badgeUid: badgeowner.badge.badge_uid },
        { companyId: badgeowner.company_id, userId: id }
      );
      return res.status(200).json({ badgeowner });
    } catch (err) {
      db.exec('ROLLBACK');
      if (String(err.message).includes('UNIQUE')) {
        return res.status(409).json({ error: 'Dit e-mailadres is al in gebruik.' });
      }
      throw err;
    }
  }
);

// PATCH /api/badgeowners/:id/status - Snel activeren, schorsen of intrekken van een badge
router.patch(
  '/:id/status',
  requireAuth,
  requireRoles('superadmin', 'noc_admin', 'client'),
  (req, res) => {
    const id = Number(req.params.id);
    const { status } = req.body ?? {};
    if (!['active', 'suspended', 'revoked'].includes(status)) {
      return res.status(400).json({ error: 'Status moet active, suspended of revoked zijn.' });
    }

    const [existing] = fetchBadgeowners({ userId: id });
    if (!existing) {
      return res.status(404).json({ error: 'Badgeowner niet gevonden.' });
    }
    if (req.user.role === 'client' && existing.company_id !== req.user.company_id) {
      return res.status(403).json({ error: 'Geen rechten voor badgeowners van een ander bedrijf.' });
    }

    db.prepare(
      "UPDATE badges SET status = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?"
    ).run(status, existing.badge.id, id);

    const [badgeowner] = fetchBadgeowners({ userId: id });
    broadcastEvent(
      'badgeowner:updated',
      { userId: id, badgeUid: badgeowner.badge.badge_uid, status },
      { companyId: badgeowner.company_id, userId: id }
    );
    return res.status(200).json({ badgeowner });
  }
);

// DELETE /api/badgeowners/:id
router.delete(
  '/:id',
  requireAuth,
  requireRoles('superadmin', 'noc_admin', 'client'),
  (req, res) => {
    const id = Number(req.params.id);
    const [existing] = fetchBadgeowners({ userId: id });
    if (!existing) {
      return res.status(404).json({ error: 'Badgeowner niet gevonden.' });
    }
    if (req.user.role === 'client' && existing.company_id !== req.user.company_id) {
      return res.status(403).json({ error: 'Geen rechten voor badgeowners van een ander bedrijf.' });
    }

    const scopedCompanyId =
      req.user.role === 'client' ? req.user.company_id : existing.company_id;
    const deleted = db
      .prepare("DELETE FROM users WHERE id = ? AND company_id = ? AND role = 'badgeowner'")
      .run(id, scopedCompanyId);
    if (deleted.changes === 0) {
      return res.status(404).json({ error: 'Badgeowner niet gevonden binnen dit bedrijf.' });
    }
    broadcastEvent(
      'badgeowner:deleted',
      { userId: id, badgeUid: existing.badge.badge_uid },
      { companyId: existing.company_id, userId: id }
    );
    return res.status(204).send();
  }
);

export default router;
