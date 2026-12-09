import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { ApiError, ApiService } from '../../core/api.service';
import {
  AuthorizedRoomWhitelist,
  Badgeowner,
  ScanLog,
  ScanVerifyResponse,
  ServerRoom,
} from '../../core/models';
import { RealtimeService } from '../../core/realtime.service';
import { ToastService } from '../../core/toast.service';

interface QuickScenario {
  label: string;
  badgeUid: string;
  roomCode: string;
  tone: 'ok' | 'warn' | 'danger';
}

/**
 * Entry Point Scanner Simulator & live audit feed met 1-klik testscenario's
 * en een live traffic simulator voor real-time WebSocket-demonstraties.
 */
@Component({
  selector: 'app-scanner',
  imports: [DatePipe],
  template: `
    <div class="page-header">
      <div>
        <h1 class="page-title">Entry Point Scanner</h1>
        <p class="page-subtitle">
          Simuleer RFID badge-scans aan een serverruimte-toegangspunt en bekijk live scanner-whitelists
        </p>
      </div>
      <button
        type="button"
        class="btn"
        [class.btn-live]="realtime.simulationRunning()"
        [disabled]="togglingSim()"
        (click)="toggleSimulation()"
      >
        <span class="sim-dot" [class.sim-dot-on]="realtime.simulationRunning()" aria-hidden="true"></span>
        {{ realtime.simulationRunning() ? 'Auto-verkeer stoppen' : 'Auto-verkeer starten' }}
      </button>
    </div>

    <!-- Sneltest scenario's -->
    <section class="presets-bar" aria-label="Sneltest scenario's">
      <span class="presets-label">Sneltest:</span>
      @for (preset of quickScenarios; track preset.label) {
        <button
          type="button"
          class="preset-pill"
          [class.preset-ok]="preset.tone === 'ok'"
          [class.preset-warn]="preset.tone === 'warn'"
          [class.preset-danger]="preset.tone === 'danger'"
          [disabled]="scanning()"
          (click)="runQuickScenario(preset)"
        >
          {{ preset.label }}
        </button>
      }
    </section>

    <div class="scanner-grid">
      <!-- Simulator paneel -->
      <section class="card" aria-labelledby="scan-sim-heading">
        <div class="card-header">
          <div class="reader-head">
            <span class="rfid-ring" [class.rfid-scanning]="scanning()" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M2 12a10 10 0 0 1 20 0" />
                <path d="M6 12a6 6 0 0 1 12 0" />
                <circle cx="12" cy="14" r="2" />
              </svg>
            </span>
            <h2 id="scan-sim-heading" class="card-title">RFID Lezer — Toegangspunt</h2>
          </div>
          <span class="mono room-pill">{{ selectedRoomCode() || '—' }}</span>
        </div>

        <form (submit)="runScan($event)" class="scan-form">
          <div class="field">
            <label for="scan-room">Serverruimte (Entry Point) *</label>
            <select
              id="scan-room"
              [value]="selectedRoomCode()"
              (change)="onRoomSelected($any($event.target).value)"
            >
              @for (room of rooms(); track room.id) {
                <option [value]="room.room_code">
                  {{ room.room_code }} — {{ room.name }} ({{ room.datacenter_code }} / {{ room.hall_name }} · {{ room.company_name }})
                </option>
              }
            </select>
          </div>

          <div class="field">
            <label for="scan-badge-pick">Kies bekende badge (of vul hieronder manueel in)</label>
            <select
              id="scan-badge-pick"
              [value]="badgeUid()"
              (change)="badgeUid.set($any($event.target).value)"
            >
              <option value="">-- Kies een badge --</option>
              @for (bo of badgeowners(); track bo.id) {
                <option [value]="bo.badge.badge_uid">
                  {{ bo.badge.badge_uid }} — {{ bo.first_name }} {{ bo.last_name }} ({{ bo.company_name }} · {{ bo.badge.effective_status }})
                </option>
              }
            </select>
          </div>

          <div class="field">
            <label for="scan-uid">Badge UID *</label>
            <input
              id="scan-uid"
              required
              placeholder="bv. DC-BDG-1001"
              class="mono"
              [value]="badgeUid()"
              (input)="badgeUid.set($any($event.target).value)"
            />
          </div>

          <button type="submit" class="btn btn-primary" [disabled]="scanning()">
            {{ scanning() ? 'Verifiëren...' : 'Scan badge aan toegangspunt' }}
          </button>
        </form>

        @if (scanError()) {
          <div class="alert alert-error mt-14" role="alert">{{ scanError() }}</div>
        }

        @if (lastResult(); as res) {
          <div
            class="scan-result animate-in"
            [class.result-granted]="res.granted"
            [class.result-denied]="!res.granted"
            role="status"
            aria-live="assertive"
          >
            <div class="result-top">
              <span class="result-icon" aria-hidden="true">
                @if (res.granted) {
                  ✓
                } @else {
                  ✕
                }
              </span>
              <div>
                <div class="result-banner">
                  {{ res.granted ? 'TOEGANG VERLEEND' : 'TOEGANG GEWEIGERD' }}
                </div>
                <div class="result-reason">{{ res.reason }}</div>
              </div>
            </div>
            <div class="result-details">
              <div><strong>Lokaal:</strong> <span class="mono">{{ res.room.room_code }}</span> ({{ res.room.datacenter_code }} / {{ res.room.hall_name }})</div>
              @if (res.badge) {
                <div><strong>Badgeowner:</strong> {{ res.badge.owner_name }} ({{ res.badge.company_name }})</div>
                <div><strong>Status:</strong> {{ res.badge.effective_status }} · {{ res.badge.badge_type }}</div>
              }
            </div>
          </div>
        }
      </section>

      <!-- Whitelist paneel voor de gekozen serverruimte -->
      <section class="card" aria-labelledby="whitelist-heading">
        <div class="card-header">
          <h2 id="whitelist-heading" class="card-title">
            Geautoriseerde badges voor <span class="mono">{{ selectedRoomCode() || '—' }}</span>
          </h2>
          @if (whitelist(); as wl) {
            <span class="pill pill-ok">{{ wl.authorized_count }} geldig</span>
          }
        </div>
        <p class="wl-endpoint mono">
          GET /api/scanner/rooms/{{ selectedRoomCode() || ':roomCode' }}/authorized
        </p>

        @if (!whitelist() || whitelist()!.authorized_badges.length === 0) {
          <div class="empty-state">
            Momenteel geen actieve badges geautoriseerd voor dit toegangspunt.
          </div>
        } @else {
          <div class="wl-list">
            @for (b of whitelist()!.authorized_badges; track b.badge_uid) {
              <div class="wl-item">
                <div>
                  <span class="mono wl-uid">{{ b.badge_uid }}</span>
                  <strong>{{ b.owner_name }}</strong>
                </div>
                <span class="pill" [class]="b.badge_type === 'permanent' ? 'pill-info' : 'pill-warn'">
                  {{ b.badge_type === 'permanent' ? 'Langdurig' : 'Tijdelijk' }}
                </span>
              </div>
            }
          </div>
        }
      </section>
    </div>

    <!-- Live Scan Logs -->
    <section class="card mt-20" aria-labelledby="logs-heading">
      <div class="card-header">
        <div class="reader-head">
          <h2 id="logs-heading" class="card-title">Live Scanner Audit Log</h2>
          <span class="pill pill-ok">Real-time</span>
        </div>
        <span class="sub-text">
          {{ visibleLogs().length }} van {{ logs().length }} recente pogingen
        </span>
      </div>

      @if (logs().length === 0) {
        <div class="empty-state">Nog geen scanlogs beschikbaar.</div>
      } @else {
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Tijdstip</th>
                <th>Badge UID</th>
                <th>Badgeowner</th>
                <th>Serverruimte</th>
                <th>Beslissing</th>
                <th>Reden</th>
              </tr>
            </thead>
            <tbody>
              @for (log of visibleLogs(); track log.id) {
                <tr class="row-live">
                  <td class="mono">{{ log.scanned_at | date: 'dd/MM HH:mm:ss' }}</td>
                  <td class="mono">{{ log.badge_uid }}</td>
                  <td>{{ log.badgeowner_name || 'Onbekend' }}</td>
                  <td>
                    <span class="mono">{{ log.room_code }}</span>
                    @if (log.datacenter_code) {
                      <span class="sub-text"> ({{ log.datacenter_code }}/{{ log.hall_name }})</span>
                    }
                  </td>
                  <td>
                    @if (log.granted) {
                      <span class="pill pill-ok">Toegestaan</span>
                    } @else {
                      <span class="pill pill-danger">Geweigerd</span>
                    }
                  </td>
                  <td>{{ log.reason }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        @if (logs().length > 10) {
          <div class="logs-pagination">
            @if (hasMoreLogs()) {
              <button type="button" class="btn btn-sm" (click)="showMoreLogs()">
                Toon meer (+10)
              </button>
            }
            @if (visibleLogLimit() > 10) {
              <button type="button" class="btn btn-sm" (click)="resetLogLimit()">
                Toon minder (max 10)
              </button>
            }
          </div>
        }
      }
    </section>
  `,
  styles: `
    .sim-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #94a3b8;
    }
    .sim-dot-on {
      background: var(--ok);
      animation: pulse-ring 1.6s infinite;
    }
    .presets-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      margin-bottom: 18px;
      padding: 12px 14px;
      background: var(--bg-surface);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
    }
    .presets-label {
      font-size: 0.78rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted);
      margin-right: 4px;
    }
    .preset-pill {
      border: 1px solid var(--border-strong);
      border-radius: 999px;
      padding: 5px 12px;
      font-size: 0.78rem;
      font-weight: 600;
      cursor: pointer;
      background: var(--bg-subtle);
      transition: transform 0.12s ease, background 0.15s ease;
    }
    .preset-pill:hover:not(:disabled) {
      transform: translateY(-1px);
    }
    .preset-ok {
      border-color: var(--ok-border);
      background: var(--ok-bg);
      color: var(--ok);
    }
    .preset-warn {
      border-color: var(--warn-border);
      background: var(--warn-bg);
      color: var(--warn);
    }
    .preset-danger {
      border-color: var(--danger-border);
      background: var(--danger-bg);
      color: var(--danger);
    }
    .scanner-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
      gap: 20px;
      align-items: start;
    }
    .reader-head {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .rfid-ring {
      width: 34px;
      height: 34px;
      border-radius: 9px;
      background: var(--accent-soft);
      color: var(--accent);
      display: grid;
      place-items: center;
    }
    .rfid-scanning {
      animation: pulse-ring 1s infinite;
    }
    .room-pill {
      padding: 3px 9px;
      border-radius: 6px;
      background: #0f172a;
      color: #f8fafc;
      font-weight: 700;
    }
    .scan-form {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .mt-14 {
      margin-top: 14px;
    }
    .mt-20 {
      margin-top: 20px;
    }
    .scan-result {
      margin-top: 16px;
      padding: 16px;
      border-radius: 11px;
      border: 1px solid transparent;
    }
    .result-top {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .result-icon {
      width: 36px;
      height: 36px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      font-weight: 900;
      font-size: 1.1rem;
      background: var(--bg-surface);
      flex-shrink: 0;
    }
    .result-granted {
      background: var(--ok-bg);
      border-color: var(--ok-border);
      color: var(--ok);
    }
    .result-denied {
      background: var(--danger-bg);
      border-color: var(--danger-border);
      color: var(--danger);
    }
    .result-banner {
      font-weight: 800;
      font-size: 1.05rem;
      letter-spacing: 0.04em;
    }
    .result-reason {
      margin-top: 2px;
      font-weight: 600;
    }
    .result-details {
      margin-top: 12px;
      padding-top: 10px;
      border-top: 1px solid var(--border);
      font-size: 0.82rem;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .wl-endpoint {
      margin: 0 0 12px;
      padding: 6px 10px;
      border-radius: 6px;
      background: var(--bg-subtle);
      color: var(--text-secondary);
      border: 1px solid var(--border);
      font-size: 0.78rem;
    }
    .wl-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .wl-item {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 9px 12px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--bg-subtle);
    }
    .wl-uid {
      margin-right: 10px;
      color: var(--accent);
      font-weight: 700;
    }
    .sub-text {
      font-size: 0.78rem;
      color: var(--text-muted);
    }
    .logs-pagination {
      display: flex;
      justify-content: center;
      gap: 10px;
      margin-top: 14px;
    }
  `,
})
export class ScannerComponent {
  private readonly api = inject(ApiService);
  protected readonly realtime = inject(RealtimeService);
  private readonly toast = inject(ToastService);

  protected readonly rooms = signal<ServerRoom[]>([]);
  protected readonly badgeowners = signal<Badgeowner[]>([]);
  protected readonly logs = signal<ScanLog[]>([]);
  protected readonly visibleLogLimit = signal(10);
  protected readonly whitelist = signal<AuthorizedRoomWhitelist | null>(null);

  protected readonly visibleLogs = computed(() =>
    this.logs().slice(0, this.visibleLogLimit())
  );
  protected readonly hasMoreLogs = computed(() => this.logs().length > this.visibleLogLimit());

  protected readonly selectedRoomCode = signal('');
  protected readonly badgeUid = signal('DC-BDG-1001');
  protected readonly scanning = signal(false);
  protected readonly togglingSim = signal(false);
  protected readonly scanError = signal<string | null>(null);
  protected readonly lastResult = signal<ScanVerifyResponse | null>(null);

  protected readonly quickScenarios: QuickScenario[] = [
    {
      label: 'Geldige scan (Jan @ BRU1-A-101)',
      badgeUid: 'DC-BDG-1001',
      roomCode: 'BRU1-A-101',
      tone: 'ok',
    },
    {
      label: 'Geen recht op lokaal (Jan @ BRU1-B-102)',
      badgeUid: 'DC-BDG-1001',
      roomCode: 'BRU1-B-102',
      tone: 'warn',
    },
    {
      label: 'Verlopen badge (Thomas @ GNT1-A-301)',
      badgeUid: 'DC-BDG-1003',
      roomCode: 'GNT1-A-301',
      tone: 'danger',
    },
    {
      label: 'Geschorste badge (Kevin @ ANT1-B-206)',
      badgeUid: 'DC-BDG-2002',
      roomCode: 'ANT1-B-206',
      tone: 'danger',
    },
  ];

  constructor() {
    effect(() => {
      this.realtime.scansTick();
      this.realtime.badgeownersTick();
      this.realtime.infrastructureTick();
      void this.loadAll();
    });
  }

  private async loadAll(): Promise<void> {
    try {
      const [roomsRes, boRes, logsRes, simRes] = await Promise.all([
        this.api.get<{ server_rooms: ServerRoom[] }>('/server-rooms'),
        this.api.get<{ badgeowners: Badgeowner[] }>('/badgeowners'),
        this.api.get<{ logs: ScanLog[] }>('/scanner/logs?limit=100'),
        this.api.get<{ running: boolean }>('/scanner/simulation'),
      ]);
      this.rooms.set(roomsRes.server_rooms);
      this.badgeowners.set(boRes.badgeowners);
      this.logs.set(logsRes.logs);
      this.realtime.simulationRunning.set(simRes.running);

      if (!this.selectedRoomCode() && roomsRes.server_rooms.length > 0) {
        this.selectedRoomCode.set(roomsRes.server_rooms[0].room_code);
      }
      if (this.selectedRoomCode()) {
        await this.loadWhitelist(this.selectedRoomCode());
      }
    } catch {
      // Errors worden zichtbaar bij directe interactie
    }
  }

  protected showMoreLogs(): void {
    this.visibleLogLimit.update((n) => n + 10);
  }

  protected resetLogLimit(): void {
    this.visibleLogLimit.set(10);
  }

  protected async onRoomSelected(roomCode: string): Promise<void> {
    this.selectedRoomCode.set(roomCode);
    await this.loadWhitelist(roomCode);
  }

  private async loadWhitelist(roomCode: string): Promise<void> {
    if (!roomCode) return;
    try {
      const wl = await this.api.get<AuthorizedRoomWhitelist>(
        `/scanner/rooms/${encodeURIComponent(roomCode)}/authorized`
      );
      this.whitelist.set(wl);
    } catch {
      this.whitelist.set(null);
    }
  }

  protected async runQuickScenario(preset: QuickScenario): Promise<void> {
    this.badgeUid.set(preset.badgeUid);
    this.selectedRoomCode.set(preset.roomCode);
    await this.loadWhitelist(preset.roomCode);
    await this.verifyCurrent();
  }

  protected async runScan(event: Event): Promise<void> {
    event.preventDefault();
    await this.verifyCurrent();
  }

  private async verifyCurrent(): Promise<void> {
    this.scanError.set(null);
    const uid = this.badgeUid().trim();
    const roomCode = this.selectedRoomCode().trim();
    if (!uid || !roomCode) return;

    this.scanning.set(true);
    try {
      const res = await this.api.post<ScanVerifyResponse>('/scanner/verify', {
        badge_uid: uid,
        room_code: roomCode,
      });
      this.lastResult.set(res);
    } catch (err) {
      this.scanError.set(err instanceof ApiError ? err.message : 'Scan verificatie mislukt.');
    } finally {
      this.scanning.set(false);
    }
  }

  protected async toggleSimulation(): Promise<void> {
    this.togglingSim.set(true);
    try {
      const next = !this.realtime.simulationRunning();
      const res = await this.api.post<{ running: boolean }>('/scanner/simulation', {
        enabled: next,
      });
      this.realtime.simulationRunning.set(res.running);
      this.toast.success(
        res.running ? 'Auto-verkeer actief (elke 4,5s een live scan).' : 'Auto-verkeer gestopt.'
      );
    } catch (err) {
      this.toast.error(err instanceof ApiError ? err.message : 'Simulatie schakelen mislukt.');
    } finally {
      this.togglingSim.set(false);
    }
  }
}
