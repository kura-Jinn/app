import { WebSocketServer } from 'ws';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { db } from '../db/database.js';

const clients = new Map();

function broadcastPresence() {
  const payload = { onlineCount: clients.size };
  const message = JSON.stringify({
    type: 'presence:updated',
    payload,
    timestamp: new Date().toISOString(),
  });
  for (const [ws] of clients) {
    if (ws.readyState === 1) {
      try {
        ws.send(message);
      } catch {
        clients.delete(ws);
      }
    }
  }
}

export function getOnlineCount() {
  return clients.size;
}

export function setupWebSocket(server) {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host}`);
      const token = url.searchParams.get('token');
      if (!token) {
        ws.close(4001, 'Missing authentication token');
        return;
      }

      const decoded = jwt.verify(token, config.jwtSecret);
      const user = db
        .prepare('SELECT id, role, company_id, is_active FROM users WHERE id = ?')
        .get(decoded.sub);

      if (!user || !user.is_active) {
        ws.close(4001, 'Invalid or inactive user');
        return;
      }

      ws.isAlive = true;
      ws.on('pong', () => {
        ws.isAlive = true;
      });

      clients.set(ws, {
        userId: user.id,
        role: user.role,
        companyId: user.company_id,
      });

      ws.send(
        JSON.stringify({
          type: 'connected',
          payload: { role: user.role, userId: user.id, onlineCount: clients.size },
          timestamp: new Date().toISOString(),
        })
      );
      broadcastPresence();

      ws.on('close', () => {
        clients.delete(ws);
        broadcastPresence();
      });

      ws.on('error', () => {
        clients.delete(ws);
        broadcastPresence();
      });
    } catch {
      ws.close(4001, 'Invalid authentication token');
    }
  });

  const heartbeat = setInterval(() => {
    for (const [ws] of clients) {
      if (!ws.isAlive) {
        clients.delete(ws);
        ws.terminate();
        broadcastPresence();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 25000);

  wss.on('close', () => clearInterval(heartbeat));

  return wss;
}

/**
 * Broadcast real-time event naar verbonden clients met respect voor rol- en bedrijfsscope.
 */
export function broadcastEvent(type, payload = {}, scope = {}) {
  const message = JSON.stringify({
    type,
    payload,
    timestamp: new Date().toISOString(),
  });

  for (const [ws, meta] of clients) {
    if (ws.readyState !== 1) continue;

    if (scope.roles && !scope.roles.includes(meta.role)) {
      continue;
    }

    if (meta.role === 'client' && scope.companyId != null && meta.companyId !== scope.companyId) {
      continue;
    }

    if (meta.role === 'badgeowner' && scope.userId != null && meta.userId !== scope.userId) {
      continue;
    }

    try {
      ws.send(message);
    } catch {
      clients.delete(ws);
    }
  }
}
