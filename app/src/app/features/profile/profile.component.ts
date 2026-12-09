import { DatePipe } from '@angular/common';
import { Component, effect, inject, signal } from '@angular/core';
import { FormField, email, form, required, submit } from '@angular/forms/signals';
import { ApiError, ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { BadgeInfo, EffectiveBadgeStatus, ProfileResponse, ServerRoom } from '../../core/models';
import { RealtimeService } from '../../core/realtime.service';
import { ToastService } from '../../core/toast.service';

/**
 * Profielpagina voor alle gebruikers, met focus op Badgeowners:
 * - Persoonlijke gegevens aanpassen met Angular 22 Signal Forms
 * - Live weergave van badge-status en toegewezen serverruimtes (read-only voor badgeowner)
 */
@Component({
  selector: 'app-profile',
  imports: [DatePipe, FormField],
  template: `
    <div class="page-header">
      <div>
        <h1 class="page-title">Mijn Profiel &amp; Toegangsbadge</h1>
        <p class="page-subtitle">
          Beheer je persoonlijke gegevens — wijzigingen worden direct gesynchroniseerd via WebSockets
        </p>
      </div>
    </div>

    <div class="profile-grid">
      <section class="card" aria-labelledby="personal-form-heading">
        <div class="card-header">
          <h2 id="personal-form-heading" class="card-title">Persoonlijke gegevens aanpassen</h2>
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
            <div class="badge-visual-top">
              <span class="badge-org">{{ auth.user()?.company_name }}</span>
              <span class="badge-type-tag">
                {{ b.badge_type === 'permanent' ? 'LANGDURIG' : 'TIJDELIJK' }}
              </span>
            </div>
            <div class="badge-visual-uid mono">{{ b.badge_uid }}</div>
            <div class="badge-visual-owner">{{ auth.fullName() }}</div>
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
        </section>
      }
    </div>
  `,
  styles: `
    .profile-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
      gap: 20px;
      align-items: start;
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
      background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%);
      color: #f8fafc;
      border-radius: 12px;
      padding: 20px;
      margin-bottom: 18px;
    }
    .badge-visual-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 0.78rem;
      opacity: 0.85;
    }
    .badge-type-tag {
      padding: 2px 8px;
      border-radius: 4px;
      background: rgba(255, 255, 255, 0.16);
      font-weight: 700;
      letter-spacing: 0.05em;
    }
    .badge-visual-uid {
      margin-top: 16px;
      font-size: 1.45rem;
      font-weight: 700;
      letter-spacing: 0.06em;
    }
    .badge-visual-owner {
      margin-top: 6px;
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
    .rooms-stack {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .room-item {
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
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => {
      this.realtime.profileTick();
      void this.loadProfile();
    });
  }

  private async loadProfile(): Promise<void> {
    try {
      const res = await this.api.get<ProfileResponse>('/auth/me');
      this.auth.updateLocalUser(res.user);
      this.badge.set(res.badge ?? null);
      this.rooms.set(res.rooms ?? []);

      // Overschrijf het formulier enkel als de gebruiker niet actief aan het typen is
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
