import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { ApiError, ApiService } from '../../core/api.service';
import { RoomSession } from '../../core/models';
import { RealtimeService } from '../../core/realtime.service';
import { ToastService } from '../../core/toast.service';

/**
 * Eigen Datacenter Bezoeklogboek voor badgeowners:
 * geeft per ruimtebezoek het tijdstip en de duur weer en laat de gebruiker
 * toelichten welke werkzaamheden zijn uitgevoerd (live zichtbaar voor Admins & Security).
 */
@Component({
  selector: 'app-logbook',
  imports: [DatePipe],
  template: `
    <div class="page-header">
      <div>
        <h1 class="page-title">Mijn Logboek</h1>
        <p class="page-subtitle">
          Leg na elk datacenterbezoek uit wat je hebt uitgevoerd — live zichtbaar voor Admins en Security
        </p>
      </div>
    </div>

    <section class="stats-grid" aria-label="Logboek overzicht">
      <div class="stat-card">
        <div class="stat-top">
          <span class="stat-label">Mijn bezoeken</span>
        </div>
        <div class="stat-value">{{ sessions().length }}</div>
        <div class="stat-hint">Geregistreerd via entry point scanners</div>
      </div>

      <div class="stat-card stat-card-ok">
        <div class="stat-top">
          <span class="stat-label">Verslag ingevuld</span>
        </div>
        <div class="stat-value">{{ completedLogsCount() }}</div>
        <div class="stat-hint">Gedocumenteerde werkzaamheden</div>
      </div>

      <div class="stat-card stat-card-warn">
        <div class="stat-top">
          <span class="stat-label">Nog in te vullen</span>
        </div>
        <div class="stat-value">{{ pendingLogsCount() }}</div>
        <div class="stat-hint">Wachten op korte toelichting</div>
      </div>
    </section>

    <div class="toolbar">
      <input
        type="search"
        placeholder="Zoek op lokaalcode, datacenter of verslag..."
        aria-label="Zoek in mijn logboek"
        [value]="searchQuery()"
        (input)="searchQuery.set($any($event.target).value)"
      />
      <select
        aria-label="Filter op verslagstatus"
        [value]="statusFilter()"
        (change)="statusFilter.set($any($event.target).value)"
      >
        <option value="all">Alle bezoeken</option>
        <option value="pending">Nog in te vullen</option>
        <option value="filled">Verslag ingevuld</option>
      </select>
    </div>

    @if (error()) {
      <div class="alert alert-error" role="alert">{{ error() }}</div>
    }

    @if (loading() && sessions().length === 0) {
      <div class="card">Bezoeken laden...</div>
    } @else if (filteredSessions().length === 0) {
      <div class="card empty-state">
        @if (sessions().length === 0) {
          Nog geen datacenter-bezoeken geregistreerd op je badge. Zodra je een serverruimte binnenscant, verschijnt je bezoek hier.
        } @else {
          Geen bezoeken gevonden voor deze filter.
        }
      </div>
    } @else {
      <div class="logbook-grid">
        @for (visit of filteredSessions(); track visit.id) {
          <article class="card logbook-card row-live">
            <div class="logbook-top">
              <div>
                <span class="mono room-code">{{ visit.room_code }}</span>
                <strong class="room-title">{{ visit.room_name }}</strong>
                <div class="room-meta">
                  {{ visit.datacenter_code }} · {{ visit.datacenter_name }} · {{ visit.hall_name }}
                </div>
              </div>
              <div class="status-pills">
                @if (visit.is_active) {
                  <span class="pill pill-info">Nu aanwezig</span>
                }
                @if (visit.work_log) {
                  <span class="pill pill-ok">Verslag ingevuld</span>
                } @else {
                  <span class="pill pill-warn">Nog in te vullen</span>
                }
              </div>
            </div>

            <div class="logbook-times mono">
              <span>Binnen: {{ visit.entered_at | date: 'dd/MM/yyyy HH:mm:ss' }}</span>
              <span>
                @if (visit.is_active) {
                  Verlaten: nog actief
                } @else {
                  Verlaten: {{ visit.exited_at | date: 'dd/MM/yyyy HH:mm:ss' }}
                }
              </span>
              <span>Duur: <strong>{{ formatDuration(visit.duration_seconds) }}</strong></span>
            </div>

            <div class="field">
              <label [for]="'worklog-' + visit.id">
                Wat heb je tijdens dit bezoek uitgevoerd?
              </label>
              <textarea
                [id]="'worklog-' + visit.id"
                rows="3"
                maxlength="1500"
                placeholder="Bv. Defecte SFP+ module vervangen op core-switch SW-02, bekabeling gecontroleerd in rack 4..."
                [value]="logDraft(visit)"
                (input)="setLogDraft(visit.id, $any($event.target).value)"
              ></textarea>
            </div>

            <div class="logbook-footer">
              <span class="room-meta">
                @if (visit.work_log_updated_at) {
                  Laatst opgeslagen: {{ visit.work_log_updated_at | date: 'dd/MM/yyyy HH:mm' }}
                } @else {
                  Nog geen werkverslag opgeslagen
                }
              </span>
              <button
                type="button"
                class="btn btn-sm btn-primary"
                [disabled]="savingLogId() === visit.id || !logDraft(visit).trim()"
                (click)="saveWorkLog(visit)"
              >
                {{ savingLogId() === visit.id ? 'Opslaan...' : 'Verslag opslaan' }}
              </button>
            </div>
          </article>
        }
      </div>
    }
  `,
  styles: `
    .logbook-grid {
      display: flex;
      flex-direction: column;
      gap: 18px;
    }
    .logbook-card {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .logbook-top,
    .logbook-footer {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-start;
      gap: 10px;
    }
    .status-pills {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }
    .room-code {
      display: inline-block;
      margin-right: 8px;
      color: var(--accent);
      font-weight: 700;
    }
    .room-title {
      font-size: 0.98rem;
    }
    .room-meta {
      font-size: 0.78rem;
      color: var(--text-secondary);
      margin-top: 2px;
    }
    .logbook-times {
      display: flex;
      flex-wrap: wrap;
      gap: 16px;
      padding: 8px 12px;
      border-radius: 8px;
      background: var(--bg-subtle);
      border: 1px solid var(--border);
      font-size: 0.8rem;
      color: var(--text-secondary);
    }
  `,
})
export class LogbookComponent {
  private readonly api = inject(ApiService);
  private readonly realtime = inject(RealtimeService);
  private readonly toast = inject(ToastService);

  protected readonly sessions = signal<RoomSession[]>([]);
  protected readonly logDrafts = signal<Record<number, string>>({});
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly savingLogId = signal<number | null>(null);

  protected readonly searchQuery = signal('');
  protected readonly statusFilter = signal<'all' | 'pending' | 'filled'>('all');

  protected readonly completedLogsCount = computed(
    () => this.sessions().filter((s) => Boolean(s.work_log?.trim())).length
  );

  protected readonly pendingLogsCount = computed(
    () => this.sessions().filter((s) => !s.work_log?.trim()).length
  );

  protected readonly filteredSessions = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const filter = this.statusFilter();

    return this.sessions().filter((s) => {
      const filled = Boolean(s.work_log?.trim());
      if (filter === 'pending' && filled) return false;
      if (filter === 'filled' && !filled) return false;
      if (!q) return true;
      const hay = `${s.room_code} ${s.room_name} ${s.datacenter_code} ${s.hall_name} ${s.work_log ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  });

  constructor() {
    effect(() => {
      this.realtime.scansTick();
      void this.loadMySessions();
    });
  }

  private async loadMySessions(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.get<{ sessions: RoomSession[] }>('/scanner/my-sessions');
      this.sessions.set(res.sessions);
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'Fout bij laden van jouw logboek.');
    } finally {
      this.loading.set(false);
    }
  }

  protected logDraft(visit: RoomSession): string {
    const drafts = this.logDrafts();
    return drafts[visit.id] !== undefined ? drafts[visit.id] : visit.work_log || '';
  }

  protected setLogDraft(sessionId: number, text: string): void {
    this.logDrafts.update((curr) => ({ ...curr, [sessionId]: text }));
  }

  protected async saveWorkLog(visit: RoomSession): Promise<void> {
    const text = this.logDraft(visit).trim();
    if (!text) return;

    this.savingLogId.set(visit.id);
    try {
      const res = await this.api.patch<{
        session: { id: number; work_log: string; work_log_updated_at: string };
      }>(`/scanner/my-sessions/${visit.id}/logbook`, { work_log: text });

      this.sessions.update((list) =>
        list.map((item) =>
          item.id === visit.id
            ? {
                ...item,
                work_log: res.session.work_log,
                work_log_updated_at: res.session.work_log_updated_at,
              }
            : item
        )
      );
      this.logDrafts.update((curr) => {
        const next = { ...curr };
        delete next[visit.id];
        return next;
      });
      this.toast.success(`Werkverslag voor ${visit.room_code} opgeslagen.`);
    } catch (err) {
      this.toast.error(err instanceof ApiError ? err.message : 'Verslag opslaan mislukt.');
    } finally {
      this.savingLogId.set(null);
    }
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
}
