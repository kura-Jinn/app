import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormField, email, form, required, submit } from '@angular/forms/signals';
import { ApiError, ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import {
  BadgeInfo,
  EffectiveBadgeStatus,
  ProfileResponse,
  RoomSession,
  ScanLog,
  ServerRoom,
} from '../../core/models';
import { RealtimeService } from '../../core/realtime.service';
import { ToastService } from '../../core/toast.service';

/**
 * Profielpagina voor alle gebruikers, met focus op Badgeowners:
 * - Profielfoto wijzigen via telefoongalerij of camera (automatisch bijgesneden & gecomprimeerd)
 * - Persoonlijke gegevens aanpassen met Angular 22 Signal Forms
 * - Visuele RFID-toegangsbadge met pasfoto, geautoriseerde lokalen en eigen live scanlogs
 */
@Component({
  selector: 'app-profile',
  imports: [DatePipe, FormField],
  template: `
    <div class="page-header">
      <div>
        <h1 class="page-title">Mijn Profiel &amp; Toegangsbadge</h1>
        <p class="page-subtitle">
          Beheer je profielfoto en persoonlijke gegevens — wijzigingen worden live gesynchroniseerd
        </p>
      </div>
    </div>

    <div class="profile-grid">
      <section class="card" aria-labelledby="personal-form-heading">
        <div class="card-header">
          <h2 id="personal-form-heading" class="card-title">Persoonlijke gegevens</h2>
        </div>

        <!-- Profielfoto sectie (galerij + camera voor gsm/desktop) -->
        <div class="avatar-panel">
          <div class="avatar avatar-lg">
            @if (auth.user()?.avatar_url; as avatar) {
              <img class="avatar-img" [src]="avatar" [alt]="'Profielfoto van ' + auth.fullName()" />
            } @else {
              <span>{{ userInitials() }}</span>
            }
          </div>

          <div class="avatar-controls">
            <div class="avatar-title">Profielfoto</div>
            <p class="avatar-hint">
              Kies een foto uit je galerij of neem er meteen één met je telefooncamera.
            </p>
            <div class="avatar-btns">
              <label class="btn btn-sm btn-primary file-btn" [class.btn-disabled]="uploadingAvatar()">
                <input
                  type="file"
                  accept="image/*"
                  class="sr-only"
                  [disabled]="uploadingAvatar()"
                  (change)="onAvatarSelected($event)"
                />
                {{ uploadingAvatar() ? 'Verwerken...' : 'Kies uit galerij' }}
              </label>

              <label class="btn btn-sm file-btn" [class.btn-disabled]="uploadingAvatar()">
                <input
                  type="file"
                  accept="image/*"
                  capture="user"
                  class="sr-only"
                  [disabled]="uploadingAvatar()"
                  (change)="onAvatarSelected($event)"
                />
                Foto nemen (camera)
              </label>

              @if (auth.user()?.avatar_url) {
                <button
                  type="button"
                  class="btn btn-sm btn-danger"
                  [disabled]="uploadingAvatar()"
                  (click)="removeAvatar()"
                >
                  Verwijderen
                </button>
              }
            </div>
          </div>
        </div>

        @if (error()) {
          <div class="alert alert-error" role="alert">{{ error() }}</div>
        }

        <form (submit)="onSave($event)" novalidate class="profile-form">
          <div class="form-grid">
            <div class="field">
              <label for="prof-first">Voornaam *</label>
              <input id="prof-first" [formField]="profileForm.first_name" />
              @if (profileForm.first_name().touched() && profileForm.first_name().invalid()) {
                @for (err of profileForm.first_name().errors(); track err.kind) {
                  <span class="field-error">{{ err.message }}</span>
                }
              }
            </div>

            <div class="field">
              <label for="prof-last">Achternaam *</label>
              <input id="prof-last" [formField]="profileForm.last_name" />
              @if (profileForm.last_name().touched() && profileForm.last_name().invalid()) {
                @for (err of profileForm.last_name().errors(); track err.kind) {
                  <span class="field-error">{{ err.message }}</span>
                }
              }
            </div>

            <div class="field">
              <label for="prof-email">E-mailadres *</label>
              <input id="prof-email" type="email" [formField]="profileForm.email" />
              @if (profileForm.email().touched() && profileForm.email().invalid()) {
                @for (err of profileForm.email().errors(); track err.kind) {
                  <span class="field-error">{{ err.message }}</span>
                }
              }
            </div>

            <div class="field">
              <label for="prof-phone">Telefoonnummer</label>
              <input id="prof-phone" [formField]="profileForm.phone" />
            </div>

            <div class="field">
              <label for="prof-emergency">Noodcontact</label>
              <input id="prof-emergency" [formField]="profileForm.emergency_contact" />
            </div>

            <div class="field">
              <label for="prof-password">Nieuw wachtwoord (optioneel)</label>
              <input
                id="prof-password"
                type="password"
                autocomplete="new-password"
                placeholder="Laat leeg om te behouden"
                [formField]="profileForm.password"
              />
            </div>
          </div>

          <div class="actions">
            <button type="submit" class="btn btn-primary" [disabled]="saving()">
              {{ saving() ? 'Opslaan...' : 'Gegevens opslaan' }}
            </button>
          </div>
        </form>
      </section>

      @if (badge(); as b) {
        <section class="card badge-card" aria-labelledby="badge-card-heading">
          <div class="card-header">
            <h2 id="badge-card-heading" class="card-title">Mijn Datacenter Badge</h2>
            <span class="pill" [class]="statusPillClass(b.effective_status)">
              {{ statusLabel(b.effective_status) }}
            </span>
          </div>

          <div class="badge-visual">
            <div class="badge-shimmer" aria-hidden="true"></div>
            <div class="badge-visual-top">
              <span class="badge-org">{{ auth.user()?.company_name }}</span>
              <span class="badge-type-tag">
                {{ b.badge_type === 'permanent' ? 'LANGDURIG' : 'TIJDELIJK' }}
              </span>
            </div>
            <div class="badge-identity">
              <div class="avatar badge-photo">
                @if (auth.user()?.avatar_url; as avatar) {
                  <img class="avatar-img" [src]="avatar" alt="" />
                } @else {
                  <span>{{ userInitials() }}</span>
                }
              </div>
              <div>
                <div class="badge-visual-uid mono">{{ b.badge_uid }}</div>
                <div class="badge-visual-owner">{{ auth.fullName() }}</div>
              </div>
            </div>
            <div class="badge-visual-dates">
              <span>Geldig vanaf: {{ b.valid_from | date: 'dd/MM/yyyy HH:mm' }}</span>
              <span>
                @if (b.valid_until) {
                  Tot: {{ b.valid_until | date: 'dd/MM/yyyy HH:mm' }}
                } @else {
                  Onbeperkte looptijd
                }
              </span>
            </div>
          </div>

          <h3 class="rooms-heading">
            Mijn geautoriseerde serverruimtes ({{ rooms().length }})
          </h3>
          @if (rooms().length === 0) {
            <p class="empty-inline">Er zijn momenteel geen serverruimtes aan je badge gekoppeld.</p>
          } @else {
            <div class="rooms-stack">
              @for (room of rooms(); track room.id) {
                <div class="room-item">
                  <div>
                    <span class="mono room-code">{{ room.room_code }}</span>
                    <strong>{{ room.name }}</strong>
                    <div class="room-meta">
                      {{ room.datacenter_code }} · {{ room.datacenter_name }} · {{ room.hall_name }} ({{ room.floor }})
                    </div>
                  </div>
                  <span class="pill pill-neutral">{{ room.security_level }}</span>
                </div>
              }
            </div>
          }

          @if (myScans().length > 0) {
            <h3 class="rooms-heading mt-18">Recente scans met mijn badge (Live)</h3>
            <div class="scans-mini">
              @for (scan of myScans(); track scan.id) {
                <div class="scan-mini-row row-live">
                  <div>
                    <span class="mono room-code">{{ scan.room_code }}</span>
                    <span class="room-meta">{{ scan.scanned_at | date: 'dd/MM HH:mm:ss' }}</span>
                  </div>
                  <span class="pill" [class]="scan.granted ? 'pill-ok' : 'pill-danger'">
                    {{ scan.granted ? 'Toegestaan' : 'Geweigerd' }}
                  </span>
                </div>
              }
            </div>
          }
        </section>
      }
    </div>

    <!-- Datacenter bezoeklogboek: gebruiker legt uit wat er tijdens elk bezoek uitgevoerd is -->
    @if (badge() || mySessions().length > 0) {
      <section class="card logbook-card" aria-labelledby="logbook-heading">
        <div class="card-header">
          <div>
            <h2 id="logbook-heading" class="card-title">Mijn Datacenter Bezoeklogboek</h2>
            <p class="room-meta">
              Leg na je bezoek uit welke werken je uitvoerde — zichtbaar voor Admins en Security bij incidentonderzoek
            </p>
          </div>
          <span class="pill pill-info">{{ mySessions().length }} bezoeken</span>
        </div>

        @if (mySessions().length === 0) {
          <div class="empty-state">
            Nog geen datacenter-bezoeken geregistreerd op je badge. Zodra je een lokaal binnenscant, verschijnt je bezoek hier.
          </div>
        } @else {
          <div class="logbook-list">
            @for (visit of mySessions(); track visit.id) {
              <article class="logbook-item">
                <div class="logbook-top">
                  <div>
                    <span class="mono room-code">{{ visit.room_code }}</span>
                    <strong>{{ visit.room_name }}</strong>
                    <span class="room-meta">
                      ({{ visit.datacenter_code }} / {{ visit.hall_name }})
                    </span>
                  </div>
                  @if (visit.work_log) {
                    <span class="pill pill-ok">Verslag ingevuld</span>
                  } @else {
                    <span class="pill pill-warn">Nog in te vullen</span>
                  }
                </div>

                <div class="logbook-times mono">
                  <span>Binnen: {{ visit.entered_at | date: 'dd/MM/yyyy HH:mm:ss' }}</span>
                  <span>
                    @if (visit.is_active) {
                      Status: Nu aanwezig
                    } @else {
                      Verlaten: {{ visit.exited_at | date: 'dd/MM/yyyy HH:mm:ss' }}
                    }
                  </span>
                  <span>Duur: {{ formatDuration(visit.duration_seconds) }}</span>
                </div>

                <div class="field">
                  <label [for]="'worklog-' + visit.id">
                    Wat heb je uitgevoerd tijdens dit bezoek?
                  </label>
                  <textarea
                    [id]="'worklog-' + visit.id"
                    rows="2"
                    maxlength="1500"
                    placeholder="Bv. Defecte kabel vervangen in rack 4, firmware-update op switch SW-02, visuele controle..."
                    [value]="logDraft(visit)"
                    (input)="setLogDraft(visit.id, $any($event.target).value)"
                  ></textarea>
                </div>

                <div class="logbook-footer">
                  <span class="room-meta">
                    @if (visit.work_log_updated_at) {
                      Laatst opgeslagen: {{ visit.work_log_updated_at | date: 'dd/MM/yyyy HH:mm' }}
                    } @else {
                      Nog niet ingevuld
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
      </section>
    }
  `,
  styles: `
    .profile-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
      gap: 20px;
      align-items: start;
    }
    .avatar-panel {
      display: flex;
      align-items: center;
      gap: 16px;
      padding: 14px;
      margin-bottom: 18px;
      border-radius: 12px;
      background: var(--bg-subtle);
      border: 1px solid var(--border);
    }
    .avatar-lg {
      width: 72px;
      height: 72px;
      font-size: 1.45rem;
      border: 2px solid var(--border-strong);
    }
    .avatar-controls {
      min-width: 0;
      flex: 1;
    }
    .avatar-title {
      font-weight: 650;
      font-size: 0.92rem;
    }
    .avatar-hint {
      margin: 2px 0 10px;
      font-size: 0.78rem;
      color: var(--text-secondary);
    }
    .avatar-btns {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .file-btn {
      position: relative;
    }
    .btn-disabled {
      opacity: 0.55;
      pointer-events: none;
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }
    .profile-form {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
    }
    .badge-visual {
      position: relative;
      overflow: hidden;
      background: linear-gradient(135deg, #0b1324 0%, #1e3a8a 58%, #0369a1 100%);
      color: #f8fafc;
      border-radius: 14px;
      padding: 22px;
      margin-bottom: 18px;
      box-shadow: 0 14px 32px rgba(15, 23, 42, 0.25);
    }
    .badge-shimmer {
      position: absolute;
      inset: 0;
      width: 45%;
      background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.14), transparent);
      animation: shimmer-slide 5.5s ease-in-out infinite;
      pointer-events: none;
    }
    .badge-visual-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 0.78rem;
      opacity: 0.9;
    }
    .badge-type-tag {
      padding: 2px 8px;
      border-radius: 4px;
      background: rgba(255, 255, 255, 0.18);
      font-weight: 700;
      letter-spacing: 0.05em;
    }
    .badge-identity {
      display: flex;
      align-items: center;
      gap: 14px;
      margin-top: 16px;
    }
    .badge-photo {
      width: 56px;
      height: 56px;
      font-size: 1.15rem;
      border: 2px solid rgba(255, 255, 255, 0.55);
    }
    .badge-visual-uid {
      font-size: 1.38rem;
      font-weight: 750;
      letter-spacing: 0.06em;
    }
    .badge-visual-owner {
      margin-top: 3px;
      font-size: 1.02rem;
      font-weight: 600;
    }
    .badge-visual-dates {
      margin-top: 14px;
      padding-top: 10px;
      border-top: 1px solid rgba(255, 255, 255, 0.18);
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 6px;
      font-size: 0.78rem;
      color: #cbd5e1;
    }
    .rooms-heading {
      margin: 0 0 10px;
      font-size: 0.92rem;
      color: var(--text-primary);
    }
    .mt-18 {
      margin-top: 18px;
    }
    .rooms-stack,
    .scans-mini {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .room-item,
    .scan-mini-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      padding: 10px 12px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--bg-subtle);
    }
    .room-code {
      display: inline-block;
      margin-right: 8px;
      color: var(--accent);
      font-weight: 700;
    }
    .room-meta {
      font-size: 0.78rem;
      color: var(--text-secondary);
      margin-top: 2px;
    }
    .empty-inline {
      color: var(--text-muted);
      font-size: 0.86rem;
    }
    .logbook-card {
      margin-top: 20px;
    }
    .logbook-list {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .logbook-item {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 14px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--bg-subtle);
    }
    .logbook-top,
    .logbook-footer {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
    }
    .logbook-times {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      font-size: 0.78rem;
      color: var(--text-secondary);
    }
  `,
})
export class ProfileComponent {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly realtime = inject(RealtimeService);
  private readonly toast = inject(ToastService);

  protected readonly profileModel = signal({
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    emergency_contact: '',
    password: '',
  });

  protected readonly profileForm = form(this.profileModel, (path) => {
    required(path.first_name, { message: 'Voornaam is verplicht.' });
    required(path.last_name, { message: 'Achternaam is verplicht.' });
    required(path.email, { message: 'E-mailadres is verplicht.' });
    email(path.email, { message: 'Voer een geldig e-mailadres in.' });
  });

  protected readonly badge = signal<BadgeInfo | null>(null);
  protected readonly rooms = signal<ServerRoom[]>([]);
  protected readonly myScans = signal<ScanLog[]>([]);
  protected readonly mySessions = signal<RoomSession[]>([]);
  protected readonly logDrafts = signal<Record<number, string>>({});
  protected readonly savingLogId = signal<number | null>(null);
  protected readonly saving = signal(false);
  protected readonly uploadingAvatar = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly userInitials = computed(() => {
    const u = this.auth.user();
    if (!u) return '?';
    return `${u.first_name.charAt(0)}${u.last_name.charAt(0)}`.toUpperCase();
  });

  constructor() {
    effect(() => {
      this.realtime.profileTick();
      this.realtime.scansTick();
      void this.loadProfile();
    });
  }

  private async loadProfile(): Promise<void> {
    try {
      const res = await this.api.get<ProfileResponse>('/auth/me');
      this.auth.updateLocalUser(res.user);
      this.badge.set(res.badge ?? null);
      this.rooms.set(res.rooms ?? []);

      if (res.user.role === 'badgeowner') {
        const [scansRes, sessionsRes] = await Promise.all([
          this.api.get<{ logs: ScanLog[] }>('/scanner/logs?limit=6'),
          this.api.get<{ sessions: RoomSession[] }>('/scanner/my-sessions'),
        ]);
        this.myScans.set(scansRes.logs);
        this.mySessions.set(sessionsRes.sessions);
      }

      if (!this.profileForm().dirty()) {
        this.profileModel.set({
          first_name: res.user.first_name,
          last_name: res.user.last_name,
          email: res.user.email,
          phone: res.user.phone || '',
          emergency_contact: res.user.emergency_contact || '',
          password: '',
        });
      }
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'Fout bij laden van profiel.');
    }
  }

  protected async onAvatarSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      this.toast.error('Kies een geldig afbeeldingsbestand (JPEG, PNG of WebP).');
      return;
    }

    this.uploadingAvatar.set(true);
    this.error.set(null);
    try {
      const dataUrl = await this.compressToSquareJpeg(file, 256);
      const res = await this.api.put<ProfileResponse>('/auth/me/avatar', {
        avatar_url: dataUrl,
      });
      this.auth.updateLocalUser(res.user);
      this.toast.success('Profielfoto opgeslagen.');
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Kon de afbeelding niet verwerken. Probeer een andere foto.';
      this.toast.error(msg);
    } finally {
      this.uploadingAvatar.set(false);
    }
  }

  protected async removeAvatar(): Promise<void> {
    this.uploadingAvatar.set(true);
    try {
      await this.api.delete('/auth/me/avatar');
      const curr = this.auth.user();
      if (curr) {
        this.auth.updateLocalUser({ ...curr, avatar_url: null });
      }
      this.toast.success('Profielfoto verwijderd.');
    } catch (err) {
      this.toast.error(err instanceof ApiError ? err.message : 'Verwijderen mislukt.');
    } finally {
      this.uploadingAvatar.set(false);
    }
  }

  /**
   * Snijdt een foto van telefoon/galerij vierkant bij (center-crop) en comprimeert naar 256x256 JPEG.
   */
  private compressToSquareJpeg(file: File, size: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Bestand lezen mislukt.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Afbeelding laden mislukt.'));
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas niet ondersteund.'));
            return;
          }

          const minSide = Math.min(img.width, img.height);
          const sx = (img.width - minSide) / 2;
          const sy = (img.height - minSide) / 2;
          ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
          resolve(canvas.toDataURL('image/jpeg', 0.85));
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });
  }

  protected async onSave(event: Event): Promise<void> {
    event.preventDefault();
    this.error.set(null);

    await submit(this.profileForm, async () => {
      this.saving.set(true);
      try {
        const val = this.profileModel();
        const res = await this.api.patch<ProfileResponse>('/auth/me', {
          first_name: val.first_name.trim(),
          last_name: val.last_name.trim(),
          email: val.email.trim(),
          phone: val.phone.trim(),
          emergency_contact: val.emergency_contact.trim(),
          password: val.password ? val.password : undefined,
        });
        this.auth.updateLocalUser(res.user);
        this.badge.set(res.badge ?? null);
        this.rooms.set(res.rooms ?? []);
        this.profileModel.set({
          first_name: res.user.first_name,
          last_name: res.user.last_name,
          email: res.user.email,
          phone: res.user.phone || '',
          emergency_contact: res.user.emergency_contact || '',
          password: '',
        });
        this.toast.success('Persoonlijke gegevens opgeslagen.');
      } catch (err) {
        this.error.set(err instanceof ApiError ? err.message : 'Opslaan mislukt.');
      } finally {
        this.saving.set(false);
      }
    });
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

      this.mySessions.update((list) =>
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

  protected statusLabel(status: EffectiveBadgeStatus): string {
    const map: Record<EffectiveBadgeStatus, string> = {
      active: 'Actief',
      suspended: 'Geschorst',
      revoked: 'Ingetrokken',
      expired: 'Verlopen',
      scheduled: 'Gepland',
      unknown: 'Onbekend',
    };
    return map[status];
  }

  protected statusPillClass(status: EffectiveBadgeStatus): string {
    switch (status) {
      case 'active':
        return 'pill-ok';
      case 'scheduled':
        return 'pill-info';
      case 'suspended':
        return 'pill-warn';
      default:
        return 'pill-danger';
    }
  }
}
