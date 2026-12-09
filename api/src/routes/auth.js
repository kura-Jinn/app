import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db, computeEffectiveStatus } from '../db/database.js';
import { requireAuth, signToken } from '../middleware/auth.js';
import { broadcastEvent } from '../ws/hub.js';

const router = Router();

/**
 * Haalt badge- en serverruimte-info op indien de gebruiker een badgeowner is.
 */
function getBadgeownerProfileExtras(userId) {
  const badge = db
    .prepare(
      `SELECT id, badge_uid, badge_type, status, valid_from, valid_until, notes, created_at, updated_at
       FROM badges WHERE user_id = ?`
    )
    .get(userId);

  if (!badge) return { badge: null, rooms: [] };

  const rooms = db
    .prepare(
      `SELECT sr.id, sr.room_code, sr.name, sr.security_level,
              h.id AS hall_id, h.name AS hall_name, h.floor,
              d.id AS datacenter_id, d.code AS datacenter_code, d.name AS datacenter_name, d.city
       FROM badgeowner_room_access bra
       JOIN server_rooms sr ON sr.id = bra.server_room_id
       JOIN halls h ON h.id = sr.hall_id
       JOIN datacenters d ON d.id = h.datacenter_id
       WHERE bra.badge_id = ?
       ORDER BY d.code, h.name, sr.room_code`
    )
    .all(badge.id);

  return {
    badge: { ...badge, effective_status: computeEffectiveStatus(badge) },
    rooms,
  };
}

// POST /api/auth/login
router.post('/login', (req, res) => {
  const { email, password } = req.body ?? {};
  if (!email || !password) {
    return res.status(400).json({ error: 'E-mail en wachtwoord zijn verplicht.' });
  }

  const user = db
    .prepare(
      `SELECT u.*, c.name AS company_name
       FROM users u
       LEFT JOIN companies c ON c.id = u.company_id
       WHERE LOWER(u.email) = LOWER(?)`
    )
    .get(String(email).trim());

  if (!user || !bcrypt.compareSync(String(password), user.password_hash)) {
    return res.status(401).json({ error: 'Ongeldige inloggegevens.' });
  }

  if (!user.is_active) {
    return res.status(403).json({ error: 'Dit account is gedeactiveerd.' });
  }

  const token = signToken(user);
  const safeUser = {
    id: user.id,
    email: user.email,
    role: user.role,
    first_name: user.first_name,
    last_name: user.last_name,
    phone: user.phone,
    emergency_contact: user.emergency_contact,
    avatar_url: user.avatar_url ?? null,
    company_id: user.company_id,
    company_name: user.company_name ?? null,
  };

  return res.status(200).json({ token, user: safeUser });
});

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  const extras = req.user.role === 'badgeowner' ? getBadgeownerProfileExtras(req.user.id) : {};
  return res.status(200).json({ user: req.user, ...extras });
});

// PATCH /api/auth/me - Persoonlijke gegevens aanpassen (o.a. voor Badgeowners)
router.patch('/me', requireAuth, (req, res) => {
  const { first_name, last_name, email, phone, emergency_contact, password } = req.body ?? {};

  const nextFirst = first_name !== undefined ? String(first_name).trim() : req.user.first_name;
  const nextLast = last_name !== undefined ? String(last_name).trim() : req.user.last_name;
  const nextEmail = email !== undefined ? String(email).trim().toLowerCase() : req.user.email;
  const nextPhone = phone !== undefined ? String(phone).trim() : req.user.phone;
  const nextEmergency =
    emergency_contact !== undefined ? String(emergency_contact).trim() : req.user.emergency_contact;

  if (!nextFirst || !nextLast || !nextEmail) {
    return res.status(400).json({ error: 'Voornaam, achternaam en e-mail mogen niet leeg zijn.' });
  }

  if (password !== undefined && String(password).length > 0 && String(password).length < 6) {
    return res.status(400).json({ error: 'Wachtwoord moet minstens 6 tekens bevatten.' });
  }

  // Controleer op uniek e-mailadres
  const existing = db
    .prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id != ?')
    .get(nextEmail, req.user.id);
  if (existing) {
    return res.status(409).json({ error: 'Dit e-mailadres is al in gebruik.' });
  }

  if (password && String(password).length >= 6) {
    const hash = bcrypt.hashSync(String(password), 10);
    db.prepare(
      `UPDATE users
       SET first_name = ?, last_name = ?, email = ?, phone = ?, emergency_contact = ?,
           password_hash = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(nextFirst, nextLast, nextEmail, nextPhone, nextEmergency, hash, req.user.id);
  } else {
    db.prepare(
      `UPDATE users
       SET first_name = ?, last_name = ?, email = ?, phone = ?, emergency_contact = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(nextFirst, nextLast, nextEmail, nextPhone, nextEmergency, req.user.id);
  }

  const updatedUser = db
    .prepare(
      `SELECT u.id, u.email, u.role, u.first_name, u.last_name, u.phone,
              u.emergency_contact, u.avatar_url, u.company_id, u.is_active, c.name AS company_name
       FROM users u
       LEFT JOIN companies c ON c.id = u.company_id
       WHERE u.id = ?`
    )
    .get(req.user.id);

  // Breng live dashboards en open tabbladen op de hoogte zonder refresh
  broadcastEvent(
    req.user.role === 'badgeowner' ? 'badgeowner:updated' : 'user:updated',
    { userId: updatedUser.id },
    { companyId: updatedUser.company_id, userId: updatedUser.id }
  );

  const extras = updatedUser.role === 'badgeowner' ? getBadgeownerProfileExtras(updatedUser.id) : {};
  return res.status(200).json({ user: updatedUser, ...extras });
});

const ALLOWED_AVATAR_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_AVATAR_LENGTH = 500_000;

// PUT /api/auth/me/avatar - Profielfoto uploaden (vanaf camera of galerij)
router.put('/me/avatar', requireAuth, (req, res) => {
  const { avatar_url } = req.body ?? {};
  if (typeof avatar_url !== 'string' || !ALLOWED_AVATAR_RE.test(avatar_url)) {
    return res
      .status(400)
      .json({ error: 'Ongeldig afbeeldingsformaat. Enkel JPEG, PNG of WebP zijn toegestaan.' });
  }
  if (avatar_url.length > MAX_AVATAR_LENGTH) {
    return res
      .status(400)
      .json({ error: 'Afbeelding is te groot (maximaal ~350 KB na compressie).' });
  }

  db.prepare("UPDATE users SET avatar_url = ?, updated_at = datetime('now') WHERE id = ?").run(
    avatar_url,
    req.user.id
  );

  const updatedUser = db
    .prepare(
      `SELECT u.id, u.email, u.role, u.first_name, u.last_name, u.phone,
              u.emergency_contact, u.avatar_url, u.company_id, u.is_active, c.name AS company_name
       FROM users u
       LEFT JOIN companies c ON c.id = u.company_id
       WHERE u.id = ?`
    )
    .get(req.user.id);

  broadcastEvent(
    req.user.role === 'badgeowner' ? 'badgeowner:updated' : 'user:updated',
    { userId: updatedUser.id },
    { companyId: updatedUser.company_id, userId: updatedUser.id }
  );

  const extras = updatedUser.role === 'badgeowner' ? getBadgeownerProfileExtras(updatedUser.id) : {};
  return res.status(200).json({ user: updatedUser, ...extras });
});

// DELETE /api/auth/me/avatar - Profielfoto verwijderen
router.delete('/me/avatar', requireAuth, (req, res) => {
  db.prepare("UPDATE users SET avatar_url = NULL, updated_at = datetime('now') WHERE id = ?").run(
    req.user.id
  );

  broadcastEvent(
    req.user.role === 'badgeowner' ? 'badgeowner:updated' : 'user:updated',
    { userId: req.user.id },
    { companyId: req.user.company_id, userId: req.user.id }
  );

  return res.status(204).send();
});

export default router;
