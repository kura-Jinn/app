import { DatePipe } from '@angular/common';
import { Component, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { DashboardResponse, ROLE_LABELS } from '../../core/models';
import { RealtimeService } from '../../core/realtime.service';

/**
 * Rolspecifiek live overzicht. Herlaadt automatisch bij WebSocket-events zonder paginarefresh.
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
        @if (auth.hasRole('superadmin', 'noc_admin', 'client')) {
          <a routerLink="/badgeowners" class="btn btn-primary">Badgeowners beheren</a>
        }
        @if (auth.hasRole('superadmin', 'security', 'noc_admin')) {
          <a routerLink="/scanner" class="btn">Scanner testen</a>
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
          <div class="stat-label">Badgeowners</div>
          <div class="stat-value">{{ d.stats['badgeowners'] ?? 0 }}</div>
          <div class="stat-hint">{{ d.stats['temporary_badges'] ?? 0 }} tijdelijke badges</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Actieve badges</div>
          <div class="stat-value stat-ok">{{ d.stats['active_badges'] ?? 0 }}</div>
          <div class="stat-hint">Geldig voor scanners</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Verlopen / Geblokkeerd</div>
          <div class="stat-value stat-danger">{{ d.stats['blocked_or_expired'] ?? 0 }}</div>
          <div class="stat-hint">Geweigerd aan toegangspunt</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Serverruimtes</div>
          <div class="stat-value">{{ d.stats['server_rooms'] ?? 0 }}</div>
          <div class="stat-hint">Verspreid over {{ d.stats['datacenters'] ?? 0 }} datacenters</div>
        </div>
        @if (auth.hasRole('superadmin', 'noc_admin', 'security')) {
          <div class="stat-card">
            <div class="stat-label">Companies</div>
            <div class="stat-value">{{ d.stats['companies'] ?? 0 }}</div>
            <div class="stat-hint">{{ d.stats['clients'] ?? 0 }} client-accounts</div>
          </div>
        }
      </section>

      <section class="card" aria-labelledby="recent-scans-heading">
        <div class="card-header">
          <h2 id="recent-scans-heading" class="card-title">Recente Entry Point Scans (Live)</h2>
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
                  <tr>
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
    }
    .header-actions a {
      text-decoration: none;
    }
    .stat-ok {
      color: var(--ok);
    }
    .stat-danger {
      color: var(--danger);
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

  protected readonly data = signal<DashboardResponse | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected roleTitle(): string {
    const role = this.auth.role();
    return role ? ROLE_LABELS[role] : '';
  }

  constructor() {
    // Reageert op elke WebSocket-update en haalt live data op zonder harde refresh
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
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'Fout bij ophalen van dashboard.');
    } finally {
      this.loading.set(false);
    }
  }
}
