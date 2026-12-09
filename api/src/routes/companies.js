import { Router } from 'express';
import { db } from '../db/database.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { broadcastEvent } from '../ws/hub.js';

const router = Router();

// GET /api/companies - Clients zien enkel hun eigen bedrijf; overige rollen zien alle bedrijven
router.get(
  '/',
  requireAuth,
  requireRoles('superadmin', 'noc_admin', 'security', 'client'),
  (req, res) => {
    const query = `
      SELECT c.*,
        (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id AND u.role = 'client') AS clients_count,
        (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id AND u.role = 'badgeowner') AS badgeowners_count,
        (SELECT COUNT(*) FROM server_rooms sr WHERE sr.company_id = c.id) AS rooms_count,
        (SELECT COUNT(DISTINCT h.datacenter_id)
         FROM server_rooms sr
         JOIN halls h ON h.id = sr.hall_id
         WHERE sr.company_id = c.id) AS datacenters_count
      FROM companies c
      ${req.user.role === 'client' ? 'WHERE c.id = ?' : ''}
      ORDER BY c.name
    `;

    const companies =
      req.user.role === 'client'
        ? db.prepare(query).all(req.user.company_id)
        : db.prepare(query).all();

    return res.status(200).json({ companies });
  }
);

// POST /api/companies - Enkel Superadmin
router.post('/', requireAuth, requireRoles('superadmin'), (req, res) => {
  const { name, vat_number, contact_email, phone = '' } = req.body ?? {};
  if (!name || !vat_number || !contact_email) {
    return res.status(400).json({ error: 'Naam, BTW-nummer en contact-e-mail zijn verplicht.' });
  }

  try {
    const info = db
      .prepare(
        'INSERT INTO companies (name, vat_number, contact_email, phone) VALUES (?, ?, ?, ?)'
      )
      .run(String(name).trim(), String(vat_number).trim(), String(contact_email).trim(), String(phone).trim());

    const company = db.prepare('SELECT * FROM companies WHERE id = ?').get(info.lastInsertRowid);
    broadcastEvent('company:created', { companyId: company.id });
    return res.status(201).json({ company });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Bedrijfsnaam of BTW-nummer bestaat al.' });
    }
    throw err;
  }
});

// PUT /api/companies/:id - Enkel Superadmin
router.put('/:id', requireAuth, requireRoles('superadmin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM companies WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Bedrijf niet gevonden.' });
  }

  const name = req.body?.name !== undefined ? String(req.body.name).trim() : existing.name;
  const vat = req.body?.vat_number !== undefined ? String(req.body.vat_number).trim() : existing.vat_number;
  const email =
    req.body?.contact_email !== undefined ? String(req.body.contact_email).trim() : existing.contact_email;
  const phone = req.body?.phone !== undefined ? String(req.body.phone).trim() : existing.phone;

  if (!name || !vat || !email) {
    return res.status(400).json({ error: 'Naam, BTW-nummer en contact-e-mail zijn verplicht.' });
  }

  try {
    db.prepare(
      'UPDATE companies SET name = ?, vat_number = ?, contact_email = ?, phone = ? WHERE id = ?'
    ).run(name, vat, email, phone, id);

    const company = db.prepare('SELECT * FROM companies WHERE id = ?').get(id);
    broadcastEvent('company:updated', { companyId: id });
    return res.status(200).json({ company });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Bedrijfsnaam of BTW-nummer is al in gebruik.' });
    }
    throw err;
  }
});

// DELETE /api/companies/:id - Enkel Superadmin
router.delete('/:id', requireAuth, requireRoles('superadmin'), (req, res) => {
  const id = Number(req.params.id);
  const result = db.prepare('DELETE FROM companies WHERE id = ?').run(id);
  if (result.changes === 0) {
    return res.status(404).json({ error: 'Bedrijf niet gevonden.' });
  }
  broadcastEvent('company:deleted', { companyId: id });
  return res.status(204).send();
});

export default router;
