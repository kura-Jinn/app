import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Laad api/.env vóórdat process.env gelezen wordt (werkt zowel vanuit root als api/)
dotenv.config({ path: path.resolve(__dirname, '../.env') });

export const config = {
  port: Number(process.env.PORT) || 3000,
  jwtSecret: process.env.JWT_SECRET || 'dc-badge-mgmt-secret-2026-exam-key',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  scannerApiKey: process.env.SCANNER_API_KEY || 'DC-SCANNER-KEY-2026',
  dbPath: process.env.DB_PATH || path.resolve(__dirname, '../data/datacenter.db'),
  corsOrigin: process.env.CORS_ORIGIN || '*',
};
