import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../db/database.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { broadcastEvent } from '../ws/hub.js';

const router = Router();

const MANAGEABLE_STAFF_ROLES = ['superadmin', 'noc_admin', 'security', 'client'];

// GET /api/users - Superadmin ziet alle gebruikers, NOC admin ziet clients, Client ziet collega-clients
router.get(
  '/',
  requireAuth,
  requireRoles('superadmin', 'noc_admin', 'client'),
  (req, res) => {
    const roleFilter = req.query.role ? String(req.query.role) : null;
    let sql = `
      SELECT u.id, u.email, u.role, u.first_name, u.last_name, u.phone,
             u.emergency_contact, u.avatar_url, u.company_id, u.is_active, u.created_at,
             c.name AS company_name
      FROM users u
      LEFT JOIN companies c ON c.id = u.company_id
    `;
    const params = [];
    const conditions = [];

    if (req.user.role === 'noc_admin') {
      // NOC admins beheren clients (en badgeowners via /api/badgeowners)
      conditions.push("u.role = 'client'");
    } else if (req.user.role === 'client') {
      conditions.push("u.role = 'client'");
      conditions.push('u.company_id = ?');
      params.push(req.user.company_id);
    } else if (roleFilter) {
      conditions.push('u.role = ?');
      params.push(roleFilter);
    } else {
      // Toon standaard alle niet-badgeowner accounts (badgeowners hebben eigen endpoint)
      conditions.push("u.role != 'badgeowner'");
    }

    if (conditions.length > 0) {
      sql += ` WHERE ${conditions.join(' AND ')}`;
    }
    sql += ' ORDER BY u.role, u.last_name, u.first_name';

    const users = db.prepare(sql).all(...params);
    return res.status(200).json({ users });
  }
);

// POST /api/users - Superadmin maakt elke rol aan; NOC admin maakt enkel clients aan
router.post('/', requireAuth, requireRoles('superadmin', 'noc_admin'), (req, res) => {
  const {
    email,
    password,
    role,
    first_name,
    last_name,
    phone = '',
    emergency_contact = '',
    company_id = null,
  } = req.body ?? {};

  if (!email || !password || !role || !first_name || !last_name) {
    return res
      .status(400)
      .json({ error: 'E-mail, wachtwoord, rol, voornaam en achternaam zijn verplicht.' });
  }

  if (String(password).length < 6) {
    return res.status(400).json({ error: 'Wachtwoord moet minstens 6 tekens bevatten.' });
  }

  if (!MANAGEABLE_STAFF_ROLES.includes(role)) {
    return res.status(400).json({
      error: 'Gebruik /api/badgeowners om badgeowners aan te maken.',
    });
  }

  // NOC admin mag uitsluitend clients beheren op dit endpoint
  if (req.user.role === 'noc_admin' && role !== 'client') {
    return res.status(403).json({
      error: 'NOC admins mogen via dit endpoint enkel clients aanmaken.',
    });
  }

  // Bedrijfsregel: elke client moet deel uitmaken van een company
  const resolvedCompanyId = role === 'client' ? Number(company_id) : null;
  if (role === 'client') {
    if (!resolvedCompanyId) {
      return res.status(400).json({ error: 'Elke client moet gekoppeld zijn aan een bedrijf.' });
    }
    const companyExists = db
      .prepare('SELECT id FROM companies WHERE id = ?')
      .get(resolvedCompanyId);
    if (!companyExists) {
      return res.status(404).json({ error: 'Gekozen bedrijf niet gevonden.' });
    }
  }

  try {
    const hash = bcrypt.hashSync(String(password), 10);
    const info = db
      .prepare(
        `INSERT INTO users (email, password_hash, role, first_name, last_name, phone, emergency_contact, company_id, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(
        String(email).trim().toLowerCase(),
        hash,
        role,
        String(first_name).trim(),
        String(last_name).trim(),
        String(phone).trim(),
        String(emergency_contact).trim(),
        resolvedCompanyId
      );

    const user = db
      .prepare(
        `SELECT u.id, u.email, u.role, u.first_name, u.last_name, u.phone,
                u.emergency_contact, u.company_id, u.is_active, u.created_at,
                c.name AS company_name
         FROM users u
         LEFT JOIN companies c ON c.id = u.company_id
         WHERE u.id = ?`
      )
      .get(info.lastInsertRowid);

    broadcastEvent('user:created', { userId: user.id, role: user.role }, { companyId: user.company_id });
    return res.status(201).json({ user });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Dit e-mailadres is al in gebruik.' });
    }
    throw err;
  }
});

// PUT /api/users/:id - Superadmin bewerkt alle gebruikers; NOC admin enkel clients
router.put('/:id', requireAuth, requireRoles('superadmin', 'noc_admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Gebruiker niet gevonden.' });
  }

  if (req.user.role === 'noc_admin' && existing.role !== 'client') {
    return res.status(403).json({ error: 'NOC admins mogen enkel client-accounts bewerken.' });
  }

  const nextRole =
    req.user.role === 'superadmin' && req.body?.role ? String(req.body.role) : existing.role;
  if (!MANAGEABLE_STAFF_ROLES.includes(nextRole)) {
    return res.status(400).json({ error: 'Ongeldige rol voor dit endpoint.' });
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
  const nextActive =
    req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : existing.is_active;
  const nextCompanyId =
    nextRole === 'client'
      ? Number(req.body?.company_id ?? existing.company_id)
      : null;

  if (!nextEmail || !nextFirst || !nextLast) {
    return res.status(400).json({ error: 'E-mail, voornaam en achternaam zijn verplicht.' });
  }

  if (nextRole === 'client') {
    if (!nextCompanyId) {
      return res.status(400).json({ error: 'Elke client moet gekoppeld zijn aan een bedrijf.' });
    }
    const companyExists = db.prepare('SELECT id FROM companies WHERE id = ?').get(nextCompanyId);
    if (!companyExists) {
      return res.status(404).json({ error: 'Gekozen bedrijf niet gevonden.' });
    }
  }

  try {
    const newPassword = req.body?.password ? String(req.body.password) : '';
    if (newPassword && newPassword.length < 6) {
      return res.status(400).json({ error: 'Wachtwoord moet minstens 6 tekens bevatten.' });
    }

    // Verdediging in de diepte: NOC admin kan op SQL-niveau enkel role = 'client' wijzigen
    const roleScopeClause = req.user.role === 'noc_admin' ? " AND role = 'client'" : '';

    if (newPassword) {
      const hash = bcrypt.hashSync(newPassword, 10);
      db.prepare(
        `UPDATE users
         SET email = ?, password_hash = ?, role = ?, first_name = ?, last_name = ?,
             phone = ?, emergency_contact = ?, company_id = ?, is_active = ?, updated_at = datetime('now')
         WHERE id = ?${roleScopeClause}`
      ).run(
        nextEmail,
        hash,
        nextRole,
        nextFirst,
        nextLast,
        nextPhone,
        nextEmergency,
        nextCompanyId,
        nextActive,
        id
      );
    } else {
      db.prepare(
        `UPDATE users
         SET email = ?, role = ?, first_name = ?, last_name = ?,
             phone = ?, emergency_contact = ?, company_id = ?, is_active = ?, updated_at = datetime('now')
         WHERE id = ?${roleScopeClause}`
      ).run(
        nextEmail,
        nextRole,
        nextFirst,
        nextLast,
        nextPhone,
        nextEmergency,
        nextCompanyId,
        nextActive,
        id
      );
    }

    const user = db
      .prepare(
        `SELECT u.id, u.email, u.role, u.first_name, u.last_name, u.phone,
                u.emergency_contact, u.company_id, u.is_active, u.created_at,
                c.name AS company_name
         FROM users u
         LEFT JOIN companies c ON c.id = u.company_id
         WHERE u.id = ?`
      )
      .get(id);

    broadcastEvent('user:updated', { userId: id }, { companyId: user.company_id });
    return res.status(200).json({ user });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Dit e-mailadres is al in gebruik.' });
    }
    throw err;
  }
});

// DELETE /api/users/:id
router.delete('/:id', requireAuth, requireRoles('superadmin', 'noc_admin'), (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) {
    return res.status(400).json({ error: 'Je kunt je eigen account niet verwijderen.' });
  }

  const existing = db.prepare('SELECT id, role, company_id FROM users WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Gebruiker niet gevonden.' });
  }

  if (req.user.role === 'noc_admin' && existing.role !== 'client') {
    return res.status(403).json({ error: 'NOC admins mogen enkel client-accounts verwijderen.' });
  }

  const deleted =
    req.user.role === 'noc_admin'
      ? db.prepare("DELETE FROM users WHERE id = ? AND role = 'client'").run(id)
      : db.prepare('DELETE FROM users WHERE id = ?').run(id);
  if (deleted.changes === 0) {
    return res.status(404).json({ error: 'Gebruiker niet gevonden.' });
  }
  broadcastEvent('user:deleted', { userId: id }, { companyId: existing.company_id });
  return res.status(204).send();
});

export default router;
