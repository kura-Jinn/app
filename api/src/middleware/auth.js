import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { db } from '../db/database.js';

/**
 * Genereert een JWT-token voor opslag in sessionStorage op de client.
 */
export function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
      company_id: user.company_id ?? null,
      email: user.email,
    },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
}

/**
 * Verifieert het Bearer JWT-token en laadt de actuele gebruiker uit de database.
 */
export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authenticatie vereist (Bearer token ontbreekt).' });
  }

  const token = header.slice(7).trim();
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    const user = db
      .prepare(
        `SELECT u.id, u.email, u.role, u.first_name, u.last_name, u.phone,
                u.emergency_contact, u.avatar_url, u.company_id, u.is_active, c.name AS company_name
         FROM users u
         LEFT JOIN companies c ON c.id = u.company_id
         WHERE u.id = ?`
      )
      .get(payload.sub);

    if (!user || !user.is_active) {
      return res.status(401).json({ error: 'Gebruiker is niet meer actief of bestaat niet.' });
    }

    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'Ongeldig of verlopen JWT-token.' });
  }
}

/**
 * Controleert of de aangemelde gebruiker een van de toegestane rollen heeft.
 */
export function requireRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authenticatie vereist.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Onvoldoende rechten. Vereiste rol: ${allowedRoles.join(', ')}.`,
      });
    }
    next();
  };
}

/**
 * Laat zowel fysieke entry point scanners (via x-scanner-key header)
 * als geautoriseerde beheerders/security (via JWT) toe.
 */
export function requireScannerOrRoles(...allowedRoles) {
  return (req, res, next) => {
    const scannerKey = req.headers['x-scanner-key'];
    if (scannerKey && scannerKey === config.scannerApiKey) {
      req.isScanner = true;
      return next();
    }

    return requireAuth(req, res, () => {
      if (!allowedRoles.includes(req.user.role)) {
        return res.status(403).json({ error: 'Onvoldoende rechten voor scanner-toegang.' });
      }
      next();
    });
  };
}
