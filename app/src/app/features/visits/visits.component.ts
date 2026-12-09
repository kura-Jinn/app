import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { ApiError, ApiService } from '../../core/api.service';
import { RoomSession, RoomSessionsResponse } from '../../core/models';
import { RealtimeService } from '../../core/realtime.service';
import { ToastService } from '../../core/toast.service';

/**
 * Ruimtebezoek-logboek voor Superadmin, NOC Admin & Security:
 * toont wie wanneer een serverruimte binnenging, wanneer deze verlaten werd
 * en hoe lang de persoon in de ruimte aanwezig was (met live timer voor actieve bezoeken).
 */
@Component({
  selector: 'app-visits',
  imports: [DatePipe],
  template: `
    <div class="page-header">
      <div>
        <h1 class="page-title">Ruimtebezoeken &amp; Verblijfsduur</h1>
        <p class="page-subtitle">
          Live logboek van wie een serverruimte betrad, het tijdstip van binnenkomst en de verblijfsduur
        </p>
      </div>
    </div>

    <section class="stats-grid" aria-label="Aanwezigheidscijfers">
      <div class="stat-card stat-card-ok">
        <div class="stat-top">
          <span class="stat-label">Nu in serverruimte</span>
        </div>
        <div class="stat-value">{{ activeCount() }}</div>
        <div class="stat-hint">Actieve aanwezigheid (live timer)</div>
      </div>

      <div class="stat-card stat-card-cyan">
        <div class="stat-top">
          <span class="stat-label">Voltooide bezoeken</span>
        </div>
        <div class="stat-value">{{ completedCount() }}</div>
        <div class="stat-hint">Geregistreerde binnen- en buitenscans</div>
      </div>

      <div class="stat-card">
        <div class="stat-top">
          <span class="stat-label">Gemiddelde duur</span>
        </div>
        <div class="stat-value">{{ averageDurationLabel() }}</div>
        <div class="stat-hint">Over afgeronde ruimtebezoeken</div>
      </div>
    </section>

    <div class="toolbar">
      <input
        type="search"
        placeholder="Zoek op naam, badge-UID, bedrijf of lokaal..."
        aria-label="Zoek ruimtebezoeken"
        [value]="searchQuery()"
        (input)="searchQuery.set($any($event.target).value)"
      />
      <select
        aria-label="Filter op status"
        [value]="statusFilter()"
        (change)="statusFilter.set($any($event.target).value)"
      >
        <option value="all">Alle bezoeken</option>
        <option value="active">Nu aanwezig</option>
        <option value="completed">Afgerond</option>
      </select>
    </div>

    @if (error()) {
      <div class="alert alert-error" role="alert">{{ error() }}</div>
    }

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Wie (Badgeowner)</th>
            <th>Serverruimte</th>
            <th>Binnengekomen</th>
            <th>Verlaten</th>
            <th>Verblijfsduur</th>
            <th>Actie</th>
          </tr>
        </thead>
        <tbody>
          @if (loading() && sessions().length === 0) {
            <tr>
              <td colspan="6" class="empty-state">Bezoeklog laden...</td>
            </tr>
          } @else if (filteredSessions().length === 0) {
            <tr>
              <td colspan="6" class="empty-state">
                Geen ruimtebezoeken gevonden voor deze filter.
              </td>
            </tr>
          } @else {
            @for (s of filteredSessions(); track s.id) {
              <tr class="row-live">
                <td>
                  <div class="visitor-cell">
                    <span class="avatar" aria-hidden="true">
                      @if (s.avatar_url) {
                        <img class="avatar-img" [src]="s.avatar_url" alt="" />
                      } @else {
                        {{ initials(s.badgeowner_name) }}
                      }
                    </span>
                    <div>
                      <div class="visitor-name">{{ s.badgeowner_name }}</div>
                      <div class="sub-text">
                        <span class="mono">{{ s.badge_uid }}</span> · {{ s.company_name }}
                      </div>
                    </div>
                  </div>
                </td>
                <td>
                  <div class="mono room-code">{{ s.room_code }}</div>
                  <div class="sub-text">
                    {{ s.room_name }} ({{ s.datacenter_code }} / {{ s.hall_name }})
                  </div>
                </td>
                <td class="mono">{{ s.entered_at | date: 'dd/MM/yyyy HH:mm:ss' }}</td>
                <td>
                  @if (s.is_active) {
                    <span class="pill pill-ok">
                      <span class="live-dot" aria-hidden="true"></span>
                      Nu aanwezig
                    </span>
                  } @else {
                    <span class="mono">{{ s.exited_at | date: 'dd/MM/yyyy HH:mm:ss' }}</span>
                  }
                </td>
                <td>
                  <span
                    class="mono duration-badge"
                    [class.duration-live]="s.is_active"
                  >
                    {{ formatDuration(liveDurationSeconds(s)) }}
                  </span>
                </td>
                <td>
                  @if (s.is_active) {
                    <button
                      type="button"
                      class="btn btn-sm"
                      [disabled]="checkingOutId() === s.id"
                      (click)="checkout(s)"
                    >
                      {{ checkingOutId() === s.id ? 'Uitchecken...' : 'Uitchecken' }}
                    </button>
                  } @else {
                    <span class="pill pill-neutral">Afgerond</span>
                  }
                </td>
              </tr>
            }
          }
        </tbody>
      </table>
    </div>
  `,
  styles: `
    .visitor-cell {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .visitor-name {
      font-weight: 600;
    }
    .room-code {
      font-weight: 700;
      color: var(--accent);
    }
    .sub-text {
      font-size: 0.78rem;
      color: var(--text-secondary);
    }
    .live-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: currentColor;
      animation: pulse-ring 1.8s infinite;
    }
    .duration-badge {
      display: inline-block;
      padding: 3px 9px;
      border-radius: 6px;
      background: var(--bg-subtle);
      border: 1px solid var(--border);
      font-weight: 700;
    }
    .duration-live {
      background: var(--ok-bg);
      border-color: var(--ok-border);
      color: var(--ok);
    }
  `,
})
export class VisitsComponent {
  private readonly api = inject(ApiService);
  private readonly realtime = inject(RealtimeService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly sessions = signal<RoomSession[]>([]);
  protected readonly activeCount = signal(0);
  protected readonly completedCount = signal(0);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly checkingOutId = signal<number | null>(null);

  protected readonly searchQuery = signal('');
  protected readonly statusFilter = signal<'all' | 'active' | 'completed'>('all');

  // Elke seconde bijgewerkt zodat actieve verblijfsduren live doortikken zonder RxJS
  protected readonly nowMs = signal(Date.now());

  protected readonly filteredSessions = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const status = this.statusFilter();

    return this.sessions().filter((s) => {
      if (status === 'active' && !s.is_active) return false;
      if (status === 'completed' && s.is_active) return false;
      if (!q) return true;
      const hay = `${s.badgeowner_name} ${s.badge_uid} ${s.company_name} ${s.room_code} ${s.room_name} ${s.datacenter_code}`.toLowerCase();
      return hay.includes(q);
    });
  });

  protected readonly averageDurationLabel = computed(() => {
    const completed = this.sessions().filter((s) => !s.is_active && s.duration_seconds > 0);
    if (completed.length === 0) return '—';
    const avg = Math.round(
      completed.reduce((sum, s) => sum + s.duration_seconds, 0) / completed.length
    );
    return this.formatDuration(avg);
  });

  constructor() {
    const clock = setInterval(() => this.nowMs.set(Date.now()), 1000);
    this.destroyRef.onDestroy(() => clearInterval(clock));

    effect(() => {
      this.realtime.scansTick();
      void this.loadSessions();
    });
  }

  private async loadSessions(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.get<RoomSessionsResponse>('/scanner/sessions?limit=150');
      this.sessions.set(res.sessions);
      this.activeCount.set(res.active_count);
      this.completedCount.set(res.completed_count);
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'Fout bij laden ruimtebezoeken.');
    } finally {
      this.loading.set(false);
    }
  }

  protected liveDurationSeconds(session: RoomSession): number {
    if (!session.is_active) {
      return session.duration_seconds;
    }
    const diff = Math.round((this.nowMs() - new Date(session.entered_at).getTime()) / 1000);
    return Math.max(1, diff);
  }

  protected formatDuration(totalSeconds: number): string {
    const sec = Math.max(0, Math.floor(totalSeconds));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return `${h}u ${m}m ${s}s`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
  }

  protected initials(fullName: string): string {
    const parts = fullName.trim().split(/\s+/);
    return parts
      .slice(0, 2)
      .map((p) => p.charAt(0).toUpperCase())
      .join('');
  }

  protected async checkout(session: RoomSession): Promise<void> {
    this.checkingOutId.set(session.id);
    try {
      await this.api.post(`/scanner/sessions/${session.id}/checkout`, {});
      this.toast.success(`${session.badgeowner_name} uitgecheckt uit ${session.room_code}.`);
      await this.loadSessions();
    } catch (err) {
      this.toast.error(err instanceof ApiError ? err.message : 'Uitchecken mislukt.');
    } finally {
      this.checkingOutId.set(null);
    }
  }
}
