import { Component, computed, effect, inject, signal } from '@angular/core';
import { ApiError, ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Company, Datacenter, SecurityLevel } from '../../core/models';
import { RealtimeService } from '../../core/realtime.service';
import { ToastService } from '../../core/toast.service';

/**
 * Overzicht en beheer van de fysieke hiërarchie: Datacenter -> Zalen -> Serverruimtes.
 * Enkel Superadmin mag infrastructuur toevoegen of verwijderen; overige rollen zien live data.
 */
@Component({
  selector: 'app-infrastructure',
  template: `
    <div class="page-header">
      <div>
        <h1 class="page-title">Datacenters, Zalen &amp; Serverruimtes</h1>
        <p class="page-subtitle">
          @if (auth.role() === 'client') {
            Serverruimtes van {{ auth.user()?.company_name }} verspreid over zalen en datacenters
          } @else {
            Fysieke locatiestructuur per datacenter, zaal en klant-serverruimte
          }
        </p>
      </div>
      @if (isSuperadmin()) {
        <div class="header-btns">
          <button type="button" class="btn btn-primary" (click)="dcModalOpen.set(true)">
            + Datacenter
          </button>
        </div>
      }
    </div>

    @if (error()) {
      <div class="alert alert-error" role="alert">{{ error() }}</div>
    }

    @if (loading() && datacenters().length === 0) {
      <div class="card">Infrastructuur laden...</div>
    } @else if (datacenters().length === 0) {
      <div class="card empty-state">Geen datacenters of serverruimtes gevonden.</div>
    } @else {
      <div class="dc-stack">
        @for (dc of datacenters(); track dc.id) {
          <section class="card dc-card">
            <div class="dc-header">
              <div>
                <div class="dc-title-row">
                  <span class="mono dc-code">{{ dc.code }}</span>
                  <h2 class="dc-name">{{ dc.name }}</h2>
                </div>
                <p class="dc-address">{{ dc.city }} · {{ dc.address }}</p>
              </div>
              @if (isSuperadmin()) {
                <div class="dc-actions">
                  <button type="button" class="btn btn-sm" (click)="openHallModal(dc.id)">
                    + Zaal
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm btn-danger"
                    (click)="deleteDatacenter(dc)"
                  >
                    Verwijderen
                  </button>
                </div>
              }
            </div>

            @if (dc.halls.length === 0) {
              <p class="empty-inline">Nog geen zalen in dit datacenter.</p>
            } @else {
              <div class="halls-grid">
                @for (hall of dc.halls; track hall.id) {
                  <div class="hall-box">
                    <div class="hall-header">
                      <div>
                        <strong>{{ hall.name }}</strong>
                        <span class="hall-floor">{{ hall.floor }}</span>
                      </div>
                      @if (isSuperadmin()) {
                        <div class="hall-actions">
                          <button
                            type="button"
                            class="btn btn-sm"
                            (click)="openRoomModal(hall.id)"
                          >
                            + Serverruimte
                          </button>
                          <button
                            type="button"
                            class="btn btn-sm btn-danger"
                            (click)="deleteHall(hall.id, hall.name)"
                          >
                            ×
                          </button>
                        </div>
                      }
                    </div>

                    @if (hall.server_rooms.length === 0) {
                      <div class="empty-inline">Geen serverruimtes in deze zaal.</div>
                    } @else {
                      <div class="rooms-list">
                        @for (room of hall.server_rooms; track room.id) {
                          <div class="room-card">
                            <div class="room-top">
                              <span class="mono room-code">{{ room.room_code }}</span>
                              <span class="pill" [class]="secPill(room.security_level)">
                                {{ room.security_level }}
                              </span>
                            </div>
                            <div class="room-name">{{ room.name }}</div>
                            <div class="room-meta">
                              <span>Bedrijf: <strong>{{ room.company_name }}</strong></span>
                              <span>{{ room.authorized_badges_count ?? 0 }} badges</span>
                            </div>
                            @if (isSuperadmin()) {
                              <div class="room-footer">
                                <button
                                  type="button"
                                  class="btn btn-sm btn-danger"
                                  (click)="deleteRoom(room.id, room.room_code)"
                                >
                                  Verwijderen
                                </button>
                              </div>
                            }
                          </div>
                        }
                      </div>
                    }
                  </div>
                }
              </div>
            }
          </section>
        }
      </div>
    }

    <!-- Modal: Nieuw Datacenter -->
    @if (dcModalOpen()) {
      <div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="dc-modal-title">
        <div class="modal-panel">
          <div class="modal-header">
            <h2 id="dc-modal-title">Nieuw Datacenter</h2>
            <button type="button" class="btn btn-sm" (click)="dcModalOpen.set(false)">Sluiten</button>
          </div>
          <form (submit)="createDatacenter($event)">
            <div class="form-grid">
              <div class="field">
                <label for="dc-code">Code *</label>
                <input
                  id="dc-code"
                  required
                  placeholder="DC-LIE-01"
                  [value]="dcForm().code"
                  (input)="dcForm.update(f => ({ ...f, code: $any($event.target).value }))"
                />
              </div>
              <div class="field">
                <label for="dc-name">Naam *</label>
                <input
                  id="dc-name"
                  required
                  placeholder="Liege South Core"
                  [value]="dcForm().name"
                  (input)="dcForm.update(f => ({ ...f, name: $any($event.target).value }))"
                />
              </div>
              <div class="field">
                <label for="dc-city">Stad *</label>
                <input
                  id="dc-city"
                  required
                  [value]="dcForm().city"
                  (input)="dcForm.update(f => ({ ...f, city: $any($event.target).value }))"
                />
              </div>
              <div class="field">
                <label for="dc-addr">Adres *</label>
                <input
                  id="dc-addr"
                  required
                  [value]="dcForm().address"
                  (input)="dcForm.update(f => ({ ...f, address: $any($event.target).value }))"
                />
              </div>
            </div>
            <div class="modal-actions">
              <button type="button" class="btn" (click)="dcModalOpen.set(false)">Annuleren</button>
              <button type="submit" class="btn btn-primary">Aanmaken</button>
            </div>
          </form>
        </div>
      </div>
    }

    <!-- Modal: Nieuwe Zaal -->
    @if (hallModalDcId() !== null) {
      <div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="hall-modal-title">
        <div class="modal-panel">
          <div class="modal-header">
            <h2 id="hall-modal-title">Nieuwe Zaal toevoegen</h2>
            <button type="button" class="btn btn-sm" (click)="hallModalDcId.set(null)">Sluiten</button>
          </div>
          <form (submit)="createHall($event)">
            <div class="form-grid">
              <div class="field">
                <label for="hall-name">Zaalnaam *</label>
                <input
                  id="hall-name"
                  required
                  placeholder="Zaal C"
                  [value]="hallForm().name"
                  (input)="hallForm.update(f => ({ ...f, name: $any($event.target).value }))"
                />
              </div>
              <div class="field">
                <label for="hall-floor">Verdieping *</label>
                <input
                  id="hall-floor"
                  required
                  placeholder="Verdieping 2"
                  [value]="hallForm().floor"
                  (input)="hallForm.update(f => ({ ...f, floor: $any($event.target).value }))"
                />
              </div>
            </div>
            <div class="modal-actions">
              <button type="button" class="btn" (click)="hallModalDcId.set(null)">Annuleren</button>
              <button type="submit" class="btn btn-primary">Toevoegen</button>
            </div>
          </form>
        </div>
      </div>
    }

    <!-- Modal: Nieuwe Serverruimte -->
    @if (roomModalHallId() !== null) {
      <div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="room-modal-title">
        <div class="modal-panel">
          <div class="modal-header">
            <h2 id="room-modal-title">Nieuwe Serverruimte toevoegen</h2>
            <button type="button" class="btn btn-sm" (click)="roomModalHallId.set(null)">Sluiten</button>
          </div>
          <form (submit)="createRoom($event)">
            <div class="form-grid">
              <div class="field">
                <label for="rm-code">Ruimtecode *</label>
                <input
                  id="rm-code"
                  required
                  placeholder="BRU1-C-401"
                  [value]="roomForm().room_code"
                  (input)="roomForm.update(f => ({ ...f, room_code: $any($event.target).value }))"
                />
              </div>
              <div class="field">
                <label for="rm-name">Naam *</label>
                <input
                  id="rm-name"
                  required
                  placeholder="Cloud Core Suite 401"
                  [value]="roomForm().name"
                  (input)="roomForm.update(f => ({ ...f, name: $any($event.target).value }))"
                />
              </div>
              <div class="field">
                <label for="rm-company">Eigenaar (Company) *</label>
                <select
                  id="rm-company"
                  [value]="roomForm().company_id"
                  (change)="roomForm.update(f => ({ ...f, company_id: +$any($event.target).value }))"
                >
                  @for (c of companies(); track c.id) {
                    <option [value]="c.id">{{ c.name }}</option>
                  }
                </select>
              </div>
              <div class="field">
                <label for="rm-sec">Beveiligingsniveau</label>
                <select
                  id="rm-sec"
                  [value]="roomForm().security_level"
                  (change)="roomForm.update(f => ({ ...f, security_level: $any($event.target).value }))"
                >
                  <option value="standard">Standard</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
            </div>
            <div class="modal-actions">
              <button type="button" class="btn" (click)="roomModalHallId.set(null)">Annuleren</button>
              <button type="submit" class="btn btn-primary">Aanmaken</button>
            </div>
          </form>
        </div>
      </div>
    }
  `,
  styles: `
    .header-btns {
      display: flex;
      gap: 10px;
    }
    .dc-stack {
      display: flex;
      flex-direction: column;
      gap: 18px;
    }
    .dc-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      padding-bottom: 14px;
      border-bottom: 1px solid var(--border);
      margin-bottom: 16px;
    }
    .dc-title-row {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .dc-code {
      padding: 3px 8px;
      border-radius: 6px;
      background: #0f172a;
      color: #f8fafc;
      font-weight: 700;
    }
    .dc-name {
      margin: 0;
      font-size: 1.15rem;
    }
    .dc-address {
      margin: 4px 0 0;
      color: var(--text-secondary);
      font-size: 0.85rem;
    }
    .dc-actions,
    .hall-actions {
      display: flex;
      gap: 6px;
    }
    .halls-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(310px, 1fr));
      gap: 14px;
    }
    .hall-box {
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      background: var(--bg-subtle);
      padding: 14px;
    }
    .hall-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 12px;
    }
    .hall-floor {
      margin-left: 8px;
      font-size: 0.78rem;
      color: var(--text-muted);
    }
    .rooms-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .room-card {
      background: var(--bg-surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 10px 12px;
    }
    .room-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .room-code {
      font-weight: 700;
      color: var(--accent);
    }
    .room-name {
      margin-top: 4px;
      font-weight: 600;
      font-size: 0.9rem;
    }
    .room-meta {
      margin-top: 6px;
      display: flex;
      justify-content: space-between;
      font-size: 0.78rem;
      color: var(--text-secondary);
    }
    .room-footer {
      margin-top: 8px;
      display: flex;
      justify-content: flex-end;
    }
    .empty-inline {
      font-size: 0.84rem;
      color: var(--text-muted);
    }
  `,
})
export class InfrastructureComponent {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly realtime = inject(RealtimeService);
  private readonly toast = inject(ToastService);

  protected readonly datacenters = signal<Datacenter[]>([]);
  protected readonly companies = signal<Company[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected readonly isSuperadmin = computed(() => this.auth.role() === 'superadmin');

  protected readonly dcModalOpen = signal(false);
  protected readonly hallModalDcId = signal<number | null>(null);
  protected readonly roomModalHallId = signal<number | null>(null);

  protected readonly dcForm = signal({ code: '', name: '', city: '', address: '' });
  protected readonly hallForm = signal({ name: '', floor: '' });
  protected readonly roomForm = signal<{
    room_code: string;
    name: string;
    company_id: number;
    security_level: SecurityLevel;
  }>({ room_code: '', name: '', company_id: 0, security_level: 'standard' });

  constructor() {
    effect(() => {
      this.realtime.infrastructureTick();
      this.realtime.companiesTick();
      void this.loadAll();
    });
  }

  private async loadAll(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const [dcRes, compRes] = await Promise.all([
        this.api.get<{ datacenters: Datacenter[] }>('/datacenters'),
        this.api.get<{ companies: Company[] }>('/companies'),
      ]);
      this.datacenters.set(dcRes.datacenters);
      this.companies.set(compRes.companies);
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'Fout bij laden infrastructuur.');
    } finally {
      this.loading.set(false);
    }
  }

  protected secPill(level: SecurityLevel): string {
    if (level === 'critical') return 'pill-danger';
    if (level === 'high') return 'pill-warn';
    return 'pill-info';
  }

  protected async createDatacenter(event: Event): Promise<void> {
    event.preventDefault();
    try {
      await this.api.post('/datacenters', this.dcForm());
      this.dcModalOpen.set(false);
      this.dcForm.set({ code: '', name: '', city: '', address: '' });
      this.toast.success('Datacenter aangemaakt.');
      await this.loadAll();
    } catch (err) {
      this.toast.error(err instanceof ApiError ? err.message : 'Aanmaken mislukt.');
    }
  }

  protected async deleteDatacenter(dc: Datacenter): Promise<void> {
    if (!confirm(`Datacenter ${dc.code} (${dc.name}) en alle zalen/serverruimtes verwijderen?`)) {
      return;
    }
    try {
      await this.api.delete(`/datacenters/${dc.id}`);
      this.toast.success('Datacenter verwijderd.');
      await this.loadAll();
    } catch (err) {
      this.toast.error(err instanceof ApiError ? err.message : 'Verwijderen mislukt.');
    }
  }

  protected openHallModal(dcId: number): void {
    this.hallForm.set({ name: '', floor: '' });
    this.hallModalDcId.set(dcId);
  }

  protected async createHall(event: Event): Promise<void> {
    event.preventDefault();
    const dcId = this.hallModalDcId();
    if (!dcId) return;
    try {
      await this.api.post(`/datacenters/${dcId}/halls`, this.hallForm());
      this.hallModalDcId.set(null);
      this.toast.success('Zaal toegevoegd.');
      await this.loadAll();
    } catch (err) {
      this.toast.error(err instanceof ApiError ? err.message : 'Zaal toevoegen mislukt.');
    }
  }

  protected async deleteHall(hallId: number, name: string): Promise<void> {
    if (!confirm(`Zaal "${name}" verwijderen?`)) return;
    try {
      await this.api.delete(`/halls/${hallId}`);
      this.toast.success('Zaal verwijderd.');
      await this.loadAll();
    } catch (err) {
      this.toast.error(err instanceof ApiError ? err.message : 'Verwijderen mislukt.');
    }
  }

  protected openRoomModal(hallId: number): void {
    this.roomForm.set({
      room_code: '',
      name: '',
      company_id: this.companies()[0]?.id ?? 0,
      security_level: 'standard',
    });
    this.roomModalHallId.set(hallId);
  }

  protected async createRoom(event: Event): Promise<void> {
    event.preventDefault();
    const hallId = this.roomModalHallId();
    if (!hallId) return;
    try {
      await this.api.post('/server-rooms', { ...this.roomForm(), hall_id: hallId });
      this.roomModalHallId.set(null);
      this.toast.success('Serverruimte aangemaakt.');
      await this.loadAll();
    } catch (err) {
      this.toast.error(err instanceof ApiError ? err.message : 'Serverruimte aanmaken mislukt.');
    }
  }

  protected async deleteRoom(roomId: number, roomCode: string): Promise<void> {
    if (!confirm(`Serverruimte ${roomCode} verwijderen?`)) return;
    try {
      await this.api.delete(`/server-rooms/${roomId}`);
      this.toast.success('Serverruimte verwijderd.');
      await this.loadAll();
    } catch (err) {
      this.toast.error(err instanceof ApiError ? err.message : 'Verwijderen mislukt.');
    }
  }
}
