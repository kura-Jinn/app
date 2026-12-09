import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';

import { config } from './config.js';
import { seedIfEmpty } from './db/seed.js';
import { setupWebSocket } from './ws/hub.js';

import authRoutes from './routes/auth.js';
import dashboardRoutes from './routes/dashboard.js';
import companyRoutes from './routes/companies.js';
import infrastructureRoutes from './routes/infrastructure.js';
import userRoutes from './routes/users.js';
import badgeownerRoutes from './routes/badgeowners.js';
import scannerRoutes from './routes/scanner.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Initialiseer SQLite schema & demo-data bij eerste start
seedIfEmpty();

const app = express();

// contentSecurityPolicy uit zodat base64-profielfoto's en inline SVG-sneeuwranden werken in productie
app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: false }));
app.use(
  cors({
    origin: config.corsOrigin === '*' ? true : config.corsOrigin,
    credentials: true,
  })
);
app.use(express.json({ limit: '2mb' }));

// Health check voor monitoring & Render startup verificatie
app.get('/api/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'datacenter-badge-api',
    timestamp: new Date().toISOString(),
  });
});

// REST API routes
app.use('/api/auth', authRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/companies', companyRoutes);
app.use('/api', infrastructureRoutes);
app.use('/api/users', userRoutes);
app.use('/api/badgeowners', badgeownerRoutes);
app.use('/api/scanner', scannerRoutes);

// 404 fallback specifiek voor onbekende /api-routes
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Endpoint niet gevonden.' });
});

// Serveer de Angular productiebuild rechtstreeks vanaf Express indien aanwezig
const angularDistPath = path.resolve(__dirname, '../../app/dist/app/browser');
if (fs.existsSync(angularDistPath)) {
  app.use(express.static(angularDistPath));
  app.get(/^(?!\/api).*/, (_req, res) => {
    res.sendFile(path.join(angularDistPath, 'index.html'));
  });
} else {
  app.use((_req, res) => {
    res.status(404).json({ error: 'Endpoint niet gevonden.' });
  });
}

// Globale error handler
app.use((err, _req, res, _next) => {
  console.error('[API Error]', err);
  res.status(500).json({ error: 'Interne serverfout.' });
});

const server = http.createServer(app);
setupWebSocket(server);

server.listen(config.port, () => {
  console.log(`Datacenter Badge API actief op http://localhost:${config.port}`);
  console.log(`WebSocket server actief op ws://localhost:${config.port}/ws`);
  if (fs.existsSync(angularDistPath)) {
    console.log(`Angular productie-app geserveerd vanuit ${angularDistPath}`);
  }
});
