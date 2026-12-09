import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiError, ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { DashboardResponse, ROLE_LABELS } from '../../core/models';
import { RealtimeService } from '../../core/realtime.service';
import { ToastService } from '../../core/toast.service';

/**
 * Rolspecifiek live dashboard met KPI-kaarten, datacenter-activiteitsbalken,
 * toegangsratio-meter en een live scanner-simulatieknop (zonder harde refresh).
 */
@Component({
  selector: 'app-dashboard',
  imports: [DatePipe, RouterLink],
  template: `
    <div class="page-header">
      <div>
        <h1 class="page-title">Overzicht — {{ roleTitle() }}</h1>
        <p class="page-subtitle">
          @if (auth.user()?.company_name) {
            Omgeving voor <strong>{{ auth.user()?.company_name }}</strong> · Real-time gesynchroniseerd via WebSockets
          } @else {
            Live overzicht van datacenter-toegangsbadges en entry point scanners
          }
        </p>
      </div>
      <div class="header-actions">
        @if (canSimulate()) {
          <button
            type="button"
            class="btn"
            [class.btn-live]="realtime.simulationRunning()"
            [disabled]="togglingSim()"
            (click)="toggleSimulation()"
          >
            <span class="sim-dot" [class.sim-dot-on]="realtime.simulationRunning()" aria-hidden="true"></span>
            {{ realtime.simulationRunning() ? 'Live verkeer stoppen' : 'Live scanner-verkeer starten' }}
          </button>
        }
        @if (auth.hasRole('superadmin', 'noc_admin', 'client')) {
          <a routerLink="/badgeowners" class="btn btn-primary">Badgeowners beheren</a>
        }
        @if (auth.hasRole('superadmin', 'security', 'noc_admin')) {
          <a routerLink="/visits" class="btn">Ruimtebezoeken</a>
          <a routerLink="/scanner" class="btn">Entry Point Scanner</a>
        }
      </div>
    </div>

    @if (error()) {
      <div class="alert alert-error" role="alert">{{ error() }}</div>
    }

    @if (loading() && !data()) {
      <div class="card">Gegevens laden...</div>
    } @else if (data(); as d) {
      <section class="stats-grid" aria-label="Kerncijfers">
        <div class="stat-card">
          <div class="stat-top">
            <span class="stat-label">Badgeowners</span>
            <span class="stat-icon" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <circle cx="9" cy="10" r="2" />
                <path d="M15 9h3M15 13h3M7 16c.8-1.5 3.2-1.5 4 0" />
              </svg>
            </span>
          </div>
          <div class="stat-value">{{ d.stats['badgeowners'] ?? 0 }}</div>
          <div class="stat-hint">{{ d.stats['temporary_badges'] ?? 0 }} tijdelijke badges</div>
        </div>

        <div class="stat-card stat-card-ok">
          <div class="stat-top">
            <span class="stat-label">Actieve badges</span>
            <span class="stat-icon stat-icon-ok" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                <path d="m9 12 2 2 4-4" />
              </svg>
            </span>
          </div>
          <div class="stat-value stat-ok">{{ d.stats['active_badges'] ?? 0 }}</div>
          <div class="stat-hint">Geldig voor entry points</div>
        </div>

        <div class="stat-card stat-card-danger">
          <div class="stat-top">
            <span class="stat-label">Verlopen / Geblokkeerd</span>
            <span class="stat-icon stat-icon-danger" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="9" />
                <path d="m15 9-6 6M9 9l6 6" />
              </svg>
            </span>
          </div>
          <div class="stat-value stat-danger">{{ d.stats['blocked_or_expired'] ?? 0 }}</div>
          <div class="stat-hint">Geweigerd aan toegangspunt</div>
        </div>

        <div class="stat-card stat-card-cyan">
          <div class="stat-top">
            <span class="stat-label">Serverruimtes</span>
            <span class="stat-icon stat-icon-cyan" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <rect x="3" y="3" width="18" height="7" rx="2" />
                <rect x="3" y="14" width="18" height="7" rx="2" />
                <path d="M7 6.5h.01M7 17.5h.01" />
              </svg>
            </span>
          </div>
          <div class="stat-value">{{ d.stats['server_rooms'] ?? 0 }}</div>
          <div class="stat-hint">
            Over {{ d.stats['datacenters'] ?? 0 }} datacenters ·
            {{ d.stats['active_in_rooms'] ?? 0 }} nu aanwezig
          </div>
        </div>

        @if (auth.hasRole('superadmin', 'noc_admin', 'security')) {
          <div class="stat-card stat-card-warn">
            <div class="stat-top">
              <span class="stat-label">Companies</span>
              <span class="stat-icon" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M3 21h18M5 21V7l8-4v18M19 21V11l-6-4" />
                </svg>
              </span>
            </div>
            <div class="stat-value">{{ d.stats['companies'] ?? 0 }}</div>
            <div class="stat-hint">{{ d.stats['clients'] ?? 0 }} client-accounts</div>
          </div>
        }
      </section>

      <!-- Live Telemetry & Datacenter Activiteit -->
      @if ((d.datacenter_activity?.length ?? 0) > 0) {
        <section class="telemetry-grid" aria-label="Datacenter activiteit en toegangsratio">
          <div class="card">
            <div class="card-header">
              <h2 class="card-title">Activiteit per Datacenter</h2>
              <span class="sync-stamp">{{ totalScans() }} scans totaal</span>
            </div>
            <div class="dc-bars">
              @for (dc of d.datacenter_activity!; track dc.code) {
                <div class="dc-bar-row">
                  <div class="dc-bar-meta">
                    <span>
                      <strong class="mono">{{ dc.code }}</strong> · {{ dc.city }}
                    </span>
                    <span class="sub-loc">
                      {{ dc.rooms_count }} lokalen · <strong>{{ dc.scans_count }}</strong> scans
                    </span>
                  </div>
                  <div class="bar-track">
                    <div
                      class="bar-fill"
                      [style.width.%]="dcBarPercent(dc.scans_count)"
                    ></div>
                  </div>
                </div>
              }
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <h2 class="card-title">Toegangsbeslissingen (Live Ratio)</h2>
              <span class="pill pill-ok">{{ grantedPercent() }}% toegestaan</span>
            </div>
            <div class="ratio-bar" aria-label="Verhouding toegestaan en geweigerd">
              <div class="ratio-ok" [style.width.%]="grantedPercent()"></div>
              <div class="ratio-denied" [style.width.%]="100 - grantedPercent()"></div>
            </div>
            <div class="ratio-legend">
              <div>
                <span class="legend-dot dot-ok"></span>
                Toegestaan: <strong>{{ d.scan_summary?.granted_count ?? 0 }}</strong>
              </div>
              <div>
                <span class="legend-dot dot-danger"></span>
                Geweigerd: <strong>{{ d.scan_summary?.denied_count ?? 0 }}</strong>
              </div>
            </div>
            <p class="ratio-tip">
              Tip: start <em>Live scanner-verkeer</em> of open een tweede tabblad als andere rol om
              real-time WebSocket-updates direct te zien binnenkomen.
            </p>
          </div>
        </section>
      }

      <section class="card" aria-labelledby="recent-scans-heading">
        <div class="card-header">
          <div class="title-with-live">
            <h2 id="recent-scans-heading" class="card-title">Recente Entry Point Scans</h2>
            <span class="live-chip">LIVE FEED</span>
          </div>
          @if (realtime.lastSyncAt()) {
            <span class="sync-stamp">
              Laatste sync: {{ realtime.lastSyncAt() | date: 'HH:mm:ss' }}
            </span>
          }
        </div>

        @if (d.recent_scans.length === 0) {
          <div class="empty-state">Nog geen scanpogingen geregistreerd.</div>
        } @else {
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Tijdstip</th>
                  <th>Badge UID</th>
                  <th>Badgeowner</th>
                  <th>Locatie / Lokaal</th>
                  <th>Resultaat</th>
                  <th>Reden</th>
                </tr>
              </thead>
              <tbody>
                @for (scan of d.recent_scans; track scan.id) {
                  <tr class="row-live">
                    <td class="mono">{{ scan.scanned_at | date: 'dd/MM HH:mm:ss' }}</td>
                    <td class="mono">{{ scan.badge_uid }}</td>
                    <td>{{ scan.badgeowner_name || 'Onbekend' }}</td>
                    <td>
                      <span class="mono">{{ scan.room_code }}</span>
                      @if (scan.datacenter_code) {
                        <span class="sub-loc">({{ scan.datacenter_code }})</span>
                      }
                    </td>
                    <td>
                      @if (scan.granted) {
                        <span class="pill pill-ok">Toegestaan</span>
                      } @else {
                        <span class="pill pill-danger">Geweigerd</span>
                      }
                    </td>
                    <td>{{ scan.reason }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>
    }
  `,
  styles: `
    .header-actions {
      display: flex;
      gap: 10px;
      flex-wrap: wrap;
      align-items: center;
    }
    .header-actions a {
      text-decoration: none;
    }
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
    .stat-ok {
      color: var(--ok);
    }
    .stat-danger {
      color: var(--danger);
    }
    .telemetry-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(330px, 1fr));
      gap: 16px;
      margin-bottom: 20px;
    }
    .dc-bars {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .dc-bar-meta {
      display: flex;
      justify-content: space-between;
      font-size: 0.84rem;
      margin-bottom: 5px;
    }
    .bar-track {
      height: 8px;
      border-radius: 999px;
      background: var(--bg-track);
      overflow: hidden;
    }
    .bar-fill {
      height: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, #1d4ed8, #0284c7);
      transition: width 0.45s ease;
      min-width: 6%;
    }
    .ratio-bar {
      display: flex;
      height: 14px;
      border-radius: 999px;
      overflow: hidden;
      background: var(--bg-track);
      margin-bottom: 12px;
    }
    .ratio-ok {
      background: linear-gradient(90deg, #059669, #10b981);
      transition: width 0.45s ease;
    }
    .ratio-denied {
      background: linear-gradient(90deg, #dc2626, #ef4444);
      transition: width 0.45s ease;
    }
    .ratio-legend {
      display: flex;
      justify-content: space-between;
      font-size: 0.85rem;
    }
    .legend-dot {
      display: inline-block;
      width: 9px;
      height: 9px;
      border-radius: 50%;
      margin-right: 6px;
    }
    .dot-ok {
      background: #059669;
    }
    .dot-danger {
      background: #dc2626;
    }
    .ratio-tip {
      margin: 14px 0 0;
      font-size: 0.78rem;
      color: var(--text-muted);
      line-height: 1.45;
    }
    .title-with-live {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .live-chip {
      font-size: 0.68rem;
      font-weight: 800;
      letter-spacing: 0.06em;
      padding: 2px 7px;
      border-radius: 4px;
      background: var(--ok-bg);
      color: var(--ok);
    }
    .sync-stamp {
      font-size: 0.78rem;
      color: var(--text-muted);
    }
    .sub-loc {
      color: var(--text-muted);
      font-size: 0.8rem;
      margin-left: 4px;
    }
  `,
})
export class DashboardComponent {
  protected readonly auth = inject(AuthService);
  protected readonly realtime = inject(RealtimeService);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);

  protected readonly data = signal<DashboardResponse | null>(null);
  protected readonly loading = signal(true);
  protected readonly togglingSim = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly canSimulate = computed(() =>
    this.auth.hasRole('superadmin', 'security', 'noc_admin')
  );

  protected readonly totalScans = computed(() => {
    const s = this.data()?.scan_summary;
    return (s?.granted_count ?? 0) + (s?.denied_count ?? 0);
  });

  protected readonly grantedPercent = computed(() => {
    const total = this.totalScans();
    if (total === 0) return 100;
    return Math.round(((this.data()?.scan_summary?.granted_count ?? 0) / total) * 100);
  });

  protected roleTitle(): string {
    const role = this.auth.role();
    return role ? ROLE_LABELS[role] : '';
  }

  protected dcBarPercent(scansCount: number): number {
    const list = this.data()?.datacenter_activity ?? [];
    const max = Math.max(1, ...list.map((d) => d.scans_count));
    return Math.round((scansCount / max) * 100);
  }

  constructor() {
    effect(() => {
      this.realtime.dashboardTick();
      this.realtime.scansTick();
      void this.loadDashboard();
    });
  }

  private async loadDashboard(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.get<DashboardResponse>('/dashboard');
      this.data.set(res);
      if (res.simulation_running !== undefined) {
        this.realtime.simulationRunning.set(res.simulation_running);
      }
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'Fout bij ophalen van dashboard.');
    } finally {
      this.loading.set(false);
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
        res.running
          ? 'Live entry point scanner-verkeer actief (elke 4,5s een scan).'
          : 'Live scanner-verkeer gestopt.'
      );
    } catch (err) {
      this.toast.error(err instanceof ApiError ? err.message : 'Simulatie schakelen mislukt.');
    } finally {
      this.togglingSim.set(false);
    }
  }
}
