import { DatePipe } from '@angular/common';
import { Component, effect, inject, signal } from '@angular/core';
import { ApiError, ApiService } from '../../core/api.service';
import {
  AuthorizedRoomWhitelist,
  Badgeowner,
  ScanLog,
  ScanVerifyResponse,
  ServerRoom,
} from '../../core/models';
import { RealtimeService } from '../../core/realtime.service';

/**
 * Entry Point Scanner Simulator & live audit feed.
 * Demonstreert de REST API-endpoints die fysieke datacenter-scanners voeden:
 * - POST /api/scanner/verify (real-time toegangscontrole)
 * - GET  /api/scanner/rooms/:roomCode/authorized (actuele whitelist per deur/lokaal)
 * - GET  /api/scanner/logs (live bijgewerkt via WebSockets)
 */
@Component({
  selector: 'app-scanner',
  imports: [DatePipe],
  template: `
    <div class="page-header">
      <div>
        <h1 class="page-title">Entry Point Scanner</h1>
        <p class="page-subtitle">
          Simuleer badge-scans aan een serverruimte-toegangspunt en bekijk live scanner-whitelists
        </p>
      </div>
    </div>

    <div class="scanner-grid">
      <!-- Simulator paneel -->
      <section class="card" aria-labelledby="scan-sim-heading">
        <div class="card-header">
          <h2 id="scan-sim-heading" class="card-title">Badge scannen aan toegangspunt</h2>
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
            {{ scanning() ? 'Verifiëren...' : 'Scan badge' }}
          </button>
        </form>

        @if (scanError()) {
          <div class="alert alert-error mt-14" role="alert">{{ scanError() }}</div>
        }

        @if (lastResult(); as res) {
          <div
            class="scan-result"
            [class.result-granted]="res.granted"
            [class.result-denied]="!res.granted"
            role="status"
            aria-live="assertive"
          >
            <div class="result-banner">
              {{ res.granted ? 'TOEGANG VERLEEND' : 'TOEGANG GEWEIGERD' }}
            </div>
            <div class="result-reason">{{ res.reason }}</div>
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
        <h2 id="logs-heading" class="card-title">Live Scanner Audit Log</h2>
        <span class="sub-text">{{ logs().length }} recente pogingen</span>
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
              @for (log of logs(); track log.id) {
                <tr>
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
      }
    </section>
  `,
  styles: `
    .scanner-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
      gap: 20px;
      align-items: start;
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
      border-radius: 10px;
      border: 1px solid transparent;
    }
    .result-granted {
      background: #ecfdf5;
      border-color: #6ee7b7;
      color: #065f46;
    }
    .result-denied {
      background: #fef2f2;
      border-color: #fca5a5;
      color: #991b1b;
    }
    .result-banner {
      font-weight: 800;
      font-size: 1.05rem;
      letter-spacing: 0.04em;
    }
    .result-reason {
      margin-top: 4px;
      font-weight: 600;
    }
    .result-details {
      margin-top: 10px;
      padding-top: 10px;
      border-top: 1px solid rgba(0, 0, 0, 0.1);
      font-size: 0.82rem;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .wl-endpoint {
      margin: 0 0 12px;
      padding: 6px 10px;
      border-radius: 6px;
      background: #f1f5f9;
      color: #334155;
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
  `,
})
export class ScannerComponent {
  private readonly api = inject(ApiService);
  private readonly realtime = inject(RealtimeService);

  protected readonly rooms = signal<ServerRoom[]>([]);
  protected readonly badgeowners = signal<Badgeowner[]>([]);
  protected readonly logs = signal<ScanLog[]>([]);
  protected readonly whitelist = signal<AuthorizedRoomWhitelist | null>(null);

  protected readonly selectedRoomCode = signal('');
  protected readonly badgeUid = signal('DC-BDG-1001');
  protected readonly scanning = signal(false);
  protected readonly scanError = signal<string | null>(null);
  protected readonly lastResult = signal<ScanVerifyResponse | null>(null);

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
      const [roomsRes, boRes, logsRes] = await Promise.all([
        this.api.get<{ server_rooms: ServerRoom[] }>('/server-rooms'),
        this.api.get<{ badgeowners: Badgeowner[] }>('/badgeowners'),
        this.api.get<{ logs: ScanLog[] }>('/scanner/logs?limit=40'),
      ]);
      this.rooms.set(roomsRes.server_rooms);
      this.badgeowners.set(boRes.badgeowners);
      this.logs.set(logsRes.logs);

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

  protected async runScan(event: Event): Promise<void> {
    event.preventDefault();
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
}
