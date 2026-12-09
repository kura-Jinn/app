import http from 'node:http';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import 'dotenv/config';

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

// Initialiseer SQLite schema & demo-data bij eerste start
seedIfEmpty();

const app = express();

app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(
  cors({
    origin: config.corsOrigin === '*' ? true : config.corsOrigin,
    credentials: true,
  })
);
app.use(express.json({ limit: '1mb' }));

// Health check voor monitoring & startup verificatie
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

// 404 fallback voor onbekende routes
app.use((_req, res) => {
  res.status(404).json({ error: 'Endpoint niet gevonden.' });
});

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
});
