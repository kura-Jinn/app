import { Router } from 'express';
import { db } from '../db/database.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { broadcastEvent } from '../ws/hub.js';

const router = Router();

/**
 * Bouwt de volledige datacenter -> zalen -> serverruimtes boomstructuur op.
 * Voor clients wordt gefilterd op serverruimtes van hun eigen company.
 */
function buildInfrastructureTree(companyFilterId = null) {
  const datacenters = db.prepare('SELECT * FROM datacenters ORDER BY code').all();
  const halls = db.prepare('SELECT * FROM halls ORDER BY name').all();
  const rooms = companyFilterId
    ? db
        .prepare(
          `SELECT sr.*, c.name AS company_name,
                  (SELECT COUNT(*) FROM badgeowner_room_access bra WHERE bra.server_room_id = sr.id) AS authorized_badges_count
           FROM server_rooms sr
           JOIN companies c ON c.id = sr.company_id
           WHERE sr.company_id = ?
           ORDER BY sr.room_code`
        )
        .all(companyFilterId)
    : db
        .prepare(
          `SELECT sr.*, c.name AS company_name,
                  (SELECT COUNT(*) FROM badgeowner_room_access bra WHERE bra.server_room_id = sr.id) AS authorized_badges_count
           FROM server_rooms sr
           JOIN companies c ON c.id = sr.company_id
           ORDER BY sr.room_code`
        )
        .all();

  return datacenters
    .map((dc) => {
      const dcHalls = halls
        .filter((h) => h.datacenter_id === dc.id)
        .map((h) => ({
          ...h,
          server_rooms: rooms.filter((r) => r.hall_id === h.id),
        }))
        .filter((h) => !companyFilterId || h.server_rooms.length > 0);

      return { ...dc, halls: dcHalls };
    })
    .filter((dc) => !companyFilterId || dc.halls.length > 0);
}

// GET /api/datacenters
router.get(
  '/datacenters',
  requireAuth,
  requireRoles('superadmin', 'noc_admin', 'security', 'client'),
  (req, res) => {
    const companyFilter = req.user.role === 'client' ? req.user.company_id : null;
    const datacenters = buildInfrastructureTree(companyFilter);
    return res.status(200).json({ datacenters });
  }
);

// POST /api/datacenters - Enkel Superadmin
router.post('/datacenters', requireAuth, requireRoles('superadmin'), (req, res) => {
  const { code, name, city, address } = req.body ?? {};
  if (!code || !name || !city || !address) {
    return res.status(400).json({ error: 'Code, naam, stad en adres zijn verplicht.' });
  }

  try {
    const info = db
      .prepare('INSERT INTO datacenters (code, name, city, address) VALUES (?, ?, ?, ?)')
      .run(
        String(code).trim().toUpperCase(),
        String(name).trim(),
        String(city).trim(),
        String(address).trim()
      );
    const datacenter = db
      .prepare('SELECT * FROM datacenters WHERE id = ?')
      .get(info.lastInsertRowid);
    broadcastEvent('infrastructure:updated', { datacenterId: datacenter.id });
    return res.status(201).json({ datacenter });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Datacentercode bestaat al.' });
    }
    throw err;
  }
});

// PUT /api/datacenters/:id - Enkel Superadmin
router.put('/datacenters/:id', requireAuth, requireRoles('superadmin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM datacenters WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Datacenter niet gevonden.' });
  }

  const code = req.body?.code !== undefined ? String(req.body.code).trim().toUpperCase() : existing.code;
  const name = req.body?.name !== undefined ? String(req.body.name).trim() : existing.name;
  const city = req.body?.city !== undefined ? String(req.body.city).trim() : existing.city;
  const address = req.body?.address !== undefined ? String(req.body.address).trim() : existing.address;

  if (!code || !name || !city || !address) {
    return res.status(400).json({ error: 'Code, naam, stad en adres zijn verplicht.' });
  }

  try {
    db.prepare('UPDATE datacenters SET code = ?, name = ?, city = ?, address = ? WHERE id = ?').run(
      code,
      name,
      city,
      address,
      id
    );
    const datacenter = db.prepare('SELECT * FROM datacenters WHERE id = ?').get(id);
    broadcastEvent('infrastructure:updated', { datacenterId: id });
    return res.status(200).json({ datacenter });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Datacentercode is al in gebruik.' });
    }
    throw err;
  }
});

// DELETE /api/datacenters/:id - Enkel Superadmin
router.delete('/datacenters/:id', requireAuth, requireRoles('superadmin'), (req, res) => {
  const id = Number(req.params.id);
  const result = db.prepare('DELETE FROM datacenters WHERE id = ?').run(id);
  if (result.changes === 0) {
    return res.status(404).json({ error: 'Datacenter niet gevonden.' });
  }
  broadcastEvent('infrastructure:updated', { datacenterId: id });
  return res.status(204).send();
});

// POST /api/datacenters/:id/halls - Nieuwe zaal toevoegen aan datacenter (Enkel Superadmin)
router.post('/datacenters/:id/halls', requireAuth, requireRoles('superadmin'), (req, res) => {
  const datacenterId = Number(req.params.id);
  const dc = db.prepare('SELECT id FROM datacenters WHERE id = ?').get(datacenterId);
  if (!dc) {
    return res.status(404).json({ error: 'Datacenter niet gevonden.' });
  }

  const { name, floor } = req.body ?? {};
  if (!name || !floor) {
    return res.status(400).json({ error: 'Zaalnaam en verdieping zijn verplicht.' });
  }

  try {
    const info = db
      .prepare('INSERT INTO halls (datacenter_id, name, floor) VALUES (?, ?, ?)')
      .run(datacenterId, String(name).trim(), String(floor).trim());
    const hall = db.prepare('SELECT * FROM halls WHERE id = ?').get(info.lastInsertRowid);
    broadcastEvent('infrastructure:updated', { datacenterId, hallId: hall.id });
    return res.status(201).json({ hall });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Deze zaal bestaat al binnen dit datacenter.' });
    }
    throw err;
  }
});

// DELETE /api/halls/:id - Enkel Superadmin
router.delete('/halls/:id', requireAuth, requireRoles('superadmin'), (req, res) => {
  const id = Number(req.params.id);
  const result = db.prepare('DELETE FROM halls WHERE id = ?').run(id);
  if (result.changes === 0) {
    return res.status(404).json({ error: 'Zaal niet gevonden.' });
  }
  broadcastEvent('infrastructure:updated', { hallId: id });
  return res.status(204).send();
});

// GET /api/server-rooms - Rolgefilterde lijst van serverruimtes (met datacenter + zaal)
router.get('/server-rooms', requireAuth, (req, res) => {
  const { role, company_id: userCompanyId, id: userId } = req.user;

  if (role === 'badgeowner') {
    const rooms = db
      .prepare(
        `SELECT sr.*, h.name AS hall_name, h.floor,
                d.id AS datacenter_id, d.code AS datacenter_code, d.name AS datacenter_name, d.city,
                c.name AS company_name
         FROM badgeowner_room_access bra
         JOIN badges b ON b.id = bra.badge_id
         JOIN server_rooms sr ON sr.id = bra.server_room_id
         JOIN halls h ON h.id = sr.hall_id
         JOIN datacenters d ON d.id = h.datacenter_id
         JOIN companies c ON c.id = sr.company_id
         WHERE b.user_id = ?
         ORDER BY d.code, h.name, sr.room_code`
      )
      .all(userId);
    return res.status(200).json({ server_rooms: rooms });
  }

  const companyId =
    role === 'client'
      ? userCompanyId
      : req.query.company_id
        ? Number(req.query.company_id)
        : null;

  const baseSql = `
    SELECT sr.*, h.name AS hall_name, h.floor,
           d.id AS datacenter_id, d.code AS datacenter_code, d.name AS datacenter_name, d.city,
           c.name AS company_name,
           (SELECT COUNT(*) FROM badgeowner_room_access bra WHERE bra.server_room_id = sr.id) AS authorized_badges_count
    FROM server_rooms sr
    JOIN halls h ON h.id = sr.hall_id
    JOIN datacenters d ON d.id = h.datacenter_id
    JOIN companies c ON c.id = sr.company_id
    ${companyId ? 'WHERE sr.company_id = ?' : ''}
    ORDER BY d.code, h.name, sr.room_code
  `;

  const rooms = companyId ? db.prepare(baseSql).all(companyId) : db.prepare(baseSql).all();
  return res.status(200).json({ server_rooms: rooms });
});

// POST /api/server-rooms - Enkel Superadmin
router.post('/server-rooms', requireAuth, requireRoles('superadmin'), (req, res) => {
  const { hall_id, company_id, room_code, name, security_level = 'standard' } = req.body ?? {};
  if (!hall_id || !company_id || !room_code || !name) {
    return res
      .status(400)
      .json({ error: 'Zaal, bedrijf, ruimtecode en naam zijn verplicht.' });
  }
  if (!['standard', 'high', 'critical'].includes(security_level)) {
    return res
      .status(400)
      .json({ error: 'Beveiligingsniveau moet standard, high of critical zijn.' });
  }

  const hall = db.prepare('SELECT id FROM halls WHERE id = ?').get(Number(hall_id));
  const company = db.prepare('SELECT id FROM companies WHERE id = ?').get(Number(company_id));
  if (!hall || !company) {
    return res.status(404).json({ error: 'Zaal of bedrijf niet gevonden.' });
  }

  try {
    const info = db
      .prepare(
        `INSERT INTO server_rooms (hall_id, company_id, room_code, name, security_level)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(
        Number(hall_id),
        Number(company_id),
        String(room_code).trim().toUpperCase(),
        String(name).trim(),
        security_level
      );
    const room = db.prepare('SELECT * FROM server_rooms WHERE id = ?').get(info.lastInsertRowid);
    broadcastEvent('infrastructure:updated', { roomId: room.id, companyId: room.company_id });
    return res.status(201).json({ server_room: room });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Ruimtecode bestaat al.' });
    }
    throw err;
  }
});

// PUT /api/server-rooms/:id - Enkel Superadmin
router.put('/server-rooms/:id', requireAuth, requireRoles('superadmin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM server_rooms WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Serverruimte niet gevonden.' });
  }

  const hallId = req.body?.hall_id !== undefined ? Number(req.body.hall_id) : existing.hall_id;
  const companyId =
    req.body?.company_id !== undefined ? Number(req.body.company_id) : existing.company_id;
  const roomCode =
    req.body?.room_code !== undefined
      ? String(req.body.room_code).trim().toUpperCase()
      : existing.room_code;
  const name = req.body?.name !== undefined ? String(req.body.name).trim() : existing.name;
  const securityLevel =
    req.body?.security_level !== undefined ? String(req.body.security_level) : existing.security_level;

  if (!['standard', 'high', 'critical'].includes(securityLevel)) {
    return res
      .status(400)
      .json({ error: 'Beveiligingsniveau moet standard, high of critical zijn.' });
  }

  try {
    db.prepare(
      `UPDATE server_rooms
       SET hall_id = ?, company_id = ?, room_code = ?, name = ?, security_level = ?
       WHERE id = ?`
    ).run(hallId, companyId, roomCode, name, securityLevel, id);

    // Bedrijfsregel: als een lokaal van company verandert, trek oude badge-toegang van andere companies in
    if (companyId !== existing.company_id) {
      db.prepare(
        `DELETE FROM badgeowner_room_access
         WHERE server_room_id = ?
           AND badge_id IN (
             SELECT b.id FROM badges b JOIN users u ON u.id = b.user_id WHERE u.company_id != ?
           )`
      ).run(id, companyId);
    }

    const room = db.prepare('SELECT * FROM server_rooms WHERE id = ?').get(id);
    broadcastEvent('infrastructure:updated', { roomId: id });
    return res.status(200).json({ server_room: room });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Ruimtecode is al in gebruik.' });
    }
    throw err;
  }
});

// DELETE /api/server-rooms/:id - Enkel Superadmin
router.delete('/server-rooms/:id', requireAuth, requireRoles('superadmin'), (req, res) => {
  const id = Number(req.params.id);
  const result = db.prepare('DELETE FROM server_rooms WHERE id = ?').run(id);
  if (result.changes === 0) {
    return res.status(404).json({ error: 'Serverruimte niet gevonden.' });
  }
  broadcastEvent('infrastructure:updated', { roomId: id });
  return res.status(204).send();
});

export default router;
