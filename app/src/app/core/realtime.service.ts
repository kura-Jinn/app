import { Service, effect, inject, signal } from '@angular/core';
import { WS_BASE_URL } from './api.service';
import { AuthService } from './auth.service';
import { RealtimeMessage } from './models';

export type ConnectionState = 'connected' | 'connecting' | 'disconnected';

/**
 * Real-time synchronisatie via native WebSockets (zonder RxJS) met automatische herverbinding
 * en fallback-polling wanneer de socket tijdelijk offline is.
 * Elke relevante wijziging verhoogt een domein-signal zodat componenten live herladen zonder refresh.
 */
@Service()
export class RealtimeService {
  private readonly auth = inject(AuthService);

  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private fallbackPollTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectAttempts = 0;

  readonly connectionState = signal<ConnectionState>('disconnected');
  readonly lastEvent = signal<RealtimeMessage | null>(null);
  readonly lastSyncAt = signal<string | null>(null);

  // Domeinspecifieke ticks: componenten reageren via effect() op updates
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

      // Alleen herverbinden wanneer de gebruiker nog ingelogd is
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

    if (msg.type === 'connected') {
      return;
    }

    // Altijd dashboard verversen bij elke domeinwijziging
    this.dashboardTick.update((n) => n + 1);

    if (msg.type.startsWith('badgeowner:')) {
      this.badgeownersTick.update((n) => n + 1);
      this.companiesTick.update((n) => n + 1);
      this.infrastructureTick.update((n) => n + 1);
      this.profileTick.update((n) => n + 1);
    } else if (msg.type.startsWith('company:')) {
      this.companiesTick.update((n) => n + 1);
      this.infrastructureTick.update((n) => n + 1);
      this.usersTick.update((n) => n + 1);
      this.badgeownersTick.update((n) => n + 1);
    } else if (msg.type.startsWith('infrastructure:')) {
      this.infrastructureTick.update((n) => n + 1);
      this.companiesTick.update((n) => n + 1);
      this.badgeownersTick.update((n) => n + 1);
      this.profileTick.update((n) => n + 1);
    } else if (msg.type.startsWith('user:')) {
      this.usersTick.update((n) => n + 1);
      this.companiesTick.update((n) => n + 1);
      this.profileTick.update((n) => n + 1);
    } else if (msg.type === 'scan:logged') {
      this.scansTick.update((n) => n + 1);
    }
  }

  /**
   * Valt automatisch terug op rustige polling (10s) wanneer WebSockets tijdelijk onbereikbaar zijn.
   */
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
    this.connectionState.set('disconnected');
  }
}
