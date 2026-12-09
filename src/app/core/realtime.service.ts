import { Service, effect, inject, signal } from '@angular/core';
import { WS_BASE_URL } from './api.service';
import { AuthService } from './auth.service';
import { RealtimeMessage } from './models';

export type ConnectionState = 'connected' | 'connecting' | 'disconnected';

export interface LiveTickerItem {
  id: number;
  kind: 'ok' | 'danger' | 'info';
  text: string;
  timestamp: string;
}

/**
 * Real-time synchronisatie via native WebSockets (zonder RxJS) met automatische herverbinding,
 * live operator-presence, event-ticker en fallback-polling wanneer de socket offline is.
 */
@Service()
export class RealtimeService {
  private readonly auth = inject(AuthService);

  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private fallbackPollTimer: ReturnType<typeof setInterval> | null = null;
  private tickerClearTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private nextTickerId = 1;

  readonly connectionState = signal<ConnectionState>('disconnected');
  readonly onlineCount = signal(0);
  readonly simulationRunning = signal(false);
  readonly lastEvent = signal<RealtimeMessage | null>(null);
  readonly liveTicker = signal<LiveTickerItem | null>(null);
  readonly lastSyncAt = signal<string | null>(null);

  // Domeinspecifieke ticks: componenten reageren via effect() op live updates
  readonly dashboardTick = signal(0);
  readonly badgeownersTick = signal(0);
  readonly companiesTick = signal(0);
  readonly infrastructureTick = signal(0);
  readonly usersTick = signal(0);
  readonly scansTick = signal(0);
  readonly profileTick = signal(0);

  constructor() {
    effect(() => {
      const token = this.auth.token();
      const authenticated = this.auth.isAuthenticated();
      if (token && authenticated) {
        this.connect(token);
      } else {
        this.disconnect();
      }
    });
  }

  private connect(token: string): void {
    this.cleanupTimers();
    if (this.socket) {
      this.socket.onclose = null;
      this.socket.close();
      this.socket = null;
    }

    this.connectionState.set('connecting');
    const url = `${WS_BASE_URL}?token=${encodeURIComponent(token)}`;
    const ws = new WebSocket(url);
    this.socket = ws;

    ws.onopen = () => {
      this.reconnectAttempts = 0;
      this.connectionState.set('connected');
      this.stopFallbackPolling();
      this.lastSyncAt.set(new Date().toISOString());
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as RealtimeMessage;
        this.handleEvent(msg);
      } catch {
        // Negeer ongeldige payloads
      }
    };

    ws.onerror = () => {
      ws.close();
    };

    ws.onclose = () => {
      if (this.socket === ws) {
        this.socket = null;
      }
      this.connectionState.set('disconnected');
      this.onlineCount.set(0);

      if (this.auth.isAuthenticated()) {
        this.startFallbackPolling();
        const delay = Math.min(1000 * 2 ** this.reconnectAttempts, 10000);
        this.reconnectAttempts++;
        this.reconnectTimer = setTimeout(() => {
          const latestToken = this.auth.token();
          if (latestToken && this.auth.isAuthenticated()) {
            this.connect(latestToken);
          }
        }, delay);
      }
    };
  }

  private handleEvent(msg: RealtimeMessage): void {
    this.lastEvent.set(msg);
    this.lastSyncAt.set(msg.timestamp || new Date().toISOString());

    if (msg.type === 'connected' || msg.type === 'presence:updated') {
      const cnt = Number(msg.payload['onlineCount']);
      if (Number.isFinite(cnt) && cnt >= 0) {
        this.onlineCount.set(cnt);
      }
      return;
    }

    if (msg.type === 'simulation:updated') {
      const running = Boolean(msg.payload['running']);
      this.simulationRunning.set(running);
      this.pushTicker(
        'info',
        running ? 'Live scanner-simulatie gestart' : 'Live scanner-simulatie gestopt',
        msg.timestamp
      );
      return;
    }

    this.dashboardTick.update((n) => n + 1);

    if (msg.type.startsWith('badgeowner:')) {
      this.badgeownersTick.update((n) => n + 1);
      this.companiesTick.update((n) => n + 1);
      this.infrastructureTick.update((n) => n + 1);
      this.profileTick.update((n) => n + 1);
      const uid = String(msg.payload['badgeUid'] ?? '');
      this.pushTicker(
        'info',
        uid ? `Badge ${uid} live bijgewerkt` : 'Badgeowner gegevens bijgewerkt',
        msg.timestamp
      );
    } else if (msg.type.startsWith('company:')) {
      this.companiesTick.update((n) => n + 1);
      this.infrastructureTick.update((n) => n + 1);
      this.usersTick.update((n) => n + 1);
      this.badgeownersTick.update((n) => n + 1);
      this.pushTicker('info', 'Company-overzicht gesynchroniseerd', msg.timestamp);
    } else if (msg.type.startsWith('infrastructure:')) {
      this.infrastructureTick.update((n) => n + 1);
      this.companiesTick.update((n) => n + 1);
      this.badgeownersTick.update((n) => n + 1);
      this.profileTick.update((n) => n + 1);
      this.pushTicker('info', 'Datacenter-infrastructuur bijgewerkt', msg.timestamp);
    } else if (msg.type.startsWith('user:')) {
      this.usersTick.update((n) => n + 1);
      this.companiesTick.update((n) => n + 1);
      this.profileTick.update((n) => n + 1);
      this.pushTicker('info', 'Gebruikerslijst live bijgewerkt', msg.timestamp);
    } else if (msg.type === 'session:updated') {
      this.scansTick.update((n) => n + 1);
      const uid = String(msg.payload['badge_uid'] ?? '');
      const room = String(msg.payload['room_code'] ?? '');
      const action = String(msg.payload['action'] ?? '');
      const label =
        action === 'logbook'
          ? `Werklogboek bijgewerkt voor ${room}`
          : action === 'exit'
            ? `${uid} verliet ${room}`
            : `${uid} ging ${room} binnen`;
      this.pushTicker('info', label, msg.timestamp);
    } else if (msg.type === 'scan:logged') {
      this.scansTick.update((n) => n + 1);
      const granted = Boolean(msg.payload['granted']);
      const uid = String(msg.payload['badge_uid'] ?? '');
      const room = String(msg.payload['room_code'] ?? '');
      this.pushTicker(
        granted ? 'ok' : 'danger',
        `Scan ${uid} @ ${room} — ${granted ? 'Toegestaan' : 'Geweigerd'}`,
        msg.timestamp
      );
    }
  }

  private pushTicker(kind: LiveTickerItem['kind'], text: string, timestamp: string): void {
    this.liveTicker.set({
      id: this.nextTickerId++,
      kind,
      text,
      timestamp,
    });
    if (this.tickerClearTimer) {
      clearTimeout(this.tickerClearTimer);
    }
    this.tickerClearTimer = setTimeout(() => {
      this.liveTicker.set(null);
    }, 6500);
  }

  private startFallbackPolling(): void {
    if (this.fallbackPollTimer) return;
    this.fallbackPollTimer = setInterval(() => {
      if (!this.auth.isAuthenticated()) return;
      this.lastSyncAt.set(new Date().toISOString());
      this.dashboardTick.update((n) => n + 1);
      this.badgeownersTick.update((n) => n + 1);
      this.scansTick.update((n) => n + 1);
      this.profileTick.update((n) => n + 1);
    }, 10000);
  }

  private stopFallbackPolling(): void {
    if (this.fallbackPollTimer) {
      clearInterval(this.fallbackPollTimer);
      this.fallbackPollTimer = null;
    }
  }

  private cleanupTimers(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.tickerClearTimer) {
      clearTimeout(this.tickerClearTimer);
      this.tickerClearTimer = null;
    }
    this.stopFallbackPolling();
  }

  disconnect(): void {
    this.cleanupTimers();
    this.reconnectAttempts = 0;
    if (this.socket) {
      this.socket.onclose = null;
      this.socket.close();
      this.socket = null;
    }
    this.onlineCount.set(0);
    this.liveTicker.set(null);
    this.connectionState.set('disconnected');
  }
}
