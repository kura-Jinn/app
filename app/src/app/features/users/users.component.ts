import { Component, computed, effect, inject, signal } from '@angular/core';
import { ApiError, ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Company, ROLE_LABELS, User, UserRole } from '../../core/models';
import { RealtimeService } from '../../core/realtime.service';
import { ToastService } from '../../core/toast.service';

interface UserFormState {
  email: string;
  password: string;
  role: UserRole;
  first_name: string;
  last_name: string;
  phone: string;
  company_id: number;
  is_active: boolean;
}

/**
 * Beheer van Clients (door NOC Admin & Superadmin) en systeemrollen (enkel Superadmin).
 * Handhaaft de bedrijfsregel dat elke client deel uitmaakt van een company.
 */
@Component({
  selector: 'app-users',
  template: `
    <div class="page-header">
      <div>
        <h1 class="page-title">
          {{ isSuperadmin() ? 'Clients & Systeemgebruikers' : 'Clients beheren' }}
        </h1>
        <p class="page-subtitle">
          @if (isSuperadmin()) {
            Beheer Superadmins, NOC admins, Security-medewerkers en klant-clients
          } @else {
            NOC Admin: beheer client-accounts per company (een company kan meerdere clients hebben)
          }
        </p>
      </div>
      <button type="button" class="btn btn-primary" (click)="openCreate()">
        {{ isSuperadmin() ? '+ Nieuwe gebruiker' : '+ Nieuwe client' }}
      </button>
    </div>

    @if (error()) {
      <div class="alert alert-error" role="alert">{{ error() }}</div>
    }

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Naam</th>
            <th>E-mail</th>
            <th>Rol</th>
            <th>Company</th>
            <th>Status</th>
            <th>Acties</th>
          </tr>
        </thead>
        <tbody>
          @if (loading() && users().length === 0) {
            <tr>
              <td colspan="6" class="empty-state">Laden...</td>
            </tr>
          } @else if (users().length === 0) {
            <tr>
              <td colspan="6" class="empty-state">Geen gebruikers gevonden.</td>
            </tr>
          } @else {
            @for (u of users(); track u.id) {
              <tr>
                <td>
                  <strong>{{ u.first_name }} {{ u.last_name }}</strong>
                  @if (u.phone) {
                    <div class="sub">{{ u.phone }}</div>
                  }
                </td>
                <td class="mono">{{ u.email }}</td>
                <td><span class="pill pill-info">{{ roleLabel(u.role) }}</span></td>
                <td>{{ u.company_name || '— (Datacenter staf)' }}</td>
                <td>
                  @if (u.is_active) {
                    <span class="pill pill-ok">Actief</span>
                  } @else {
                    <span class="pill pill-danger">Gedeactiveerd</span>
                  }
                </td>
                <td>
                  <div class="actions">
                    <button type="button" class="btn btn-sm" (click)="openEdit(u)">
                      Bewerken
                    </button>
                    @if (u.id !== auth.user()?.id) {
                      <button type="button" class="btn btn-sm btn-danger" (click)="remove(u)">
                        Verwijderen
                      </button>
                    }
                  </div>
                </td>
              </tr>
            }
          }
        </tbody>
      </table>
    </div>

    @if (modalOpen()) {
      <div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="usr-modal-title">
        <div class="modal-panel">
          <div class="modal-header">
            <h2 id="usr-modal-title">
              {{ editingId() ? 'Gebruiker bewerken' : 'Nieuwe gebruiker' }}
            </h2>
            <button type="button" class="btn btn-sm" (click)="modalOpen.set(false)">Sluiten</button>
          </div>

          <form (submit)="save($event)">
            <div class="form-grid">
              <div class="field">
                <label for="u-first">Voornaam *</label>
                <input
                  id="u-first"
                  required
                  [value]="form().first_name"
                  (input)="patchForm({ first_name: $any($event.target).value })"
                />
              </div>
              <div class="field">
                <label for="u-last">Achternaam *</label>
                <input
                  id="u-last"
                  required
                  [value]="form().last_name"
                  (input)="patchForm({ last_name: $any($event.target).value })"
                />
              </div>
              <div class="field">
                <label for="u-email">E-mailadres *</label>
                <input
                  id="u-email"
                  type="email"
                  required
                  [value]="form().email"
                  (input)="patchForm({ email: $any($event.target).value })"
                />
              </div>
              <div class="field">
                <label for="u-pass">
                  {{ editingId() ? 'Nieuw wachtwoord (optioneel)' : 'Wachtwoord * (min. 6 tekens)' }}
                </label>
                <input
                  id="u-pass"
                  type="password"
                  [required]="!editingId()"
                  [value]="form().password"
                  (input)="patchForm({ password: $any($event.target).value })"
                />
              </div>
              <div class="field">
                <label for="u-phone">Telefoonnummer</label>
                <input
                  id="u-phone"
                  [value]="form().phone"
                  (input)="patchForm({ phone: $any($event.target).value })"
                />
              </div>

              @if (isSuperadmin()) {
                <div class="field">
                  <label for="u-role">Rol *</label>
                  <select
                    id="u-role"
                    [value]="form().role"
                    (change)="patchForm({ role: $any($event.target).value })"
                  >
                    <option value="client">Client</option>
                    <option value="noc_admin">NOC Admin</option>
                    <option value="security">Security</option>
                    <option value="superadmin">Superadmin</option>
                  </select>
                </div>
              }

              @if (form().role === 'client') {
                <div class="field">
                  <label for="u-company">Company * (verplicht voor client)</label>
                  <select
                    id="u-company"
                    [value]="form().company_id"
                    (change)="patchForm({ company_id: +$any($event.target).value })"
                  >
                    @for (c of companies(); track c.id) {
                      <option [value]="c.id">{{ c.name }}</option>
                    }
                  </select>
                </div>
              }

              @if (editingId()) {
                <div class="field">
                  <label for="u-active">Accountstatus</label>
                  <select
                    id="u-active"
                    [value]="form().is_active ? '1' : '0'"
                    (change)="patchForm({ is_active: $any($event.target).value === '1' })"
                  >
                    <option value="1">Actief</option>
                    <option value="0">Gedeactiveerd</option>
                  </select>
                </div>
              }
            </div>

            <div class="modal-actions">
              <button type="button" class="btn" (click)="modalOpen.set(false)">Annuleren</button>
              <button type="submit" class="btn btn-primary">Opslaan</button>
            </div>
          </form>
        </div>
      </div>
    }
  `,
  styles: `
    .sub {
      font-size: 0.78rem;
      color: var(--text-secondary);
    }
    .actions {
      display: flex;
      gap: 6px;
    }
  `,
})
export class UsersComponent {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly realtime = inject(RealtimeService);
  private readonly toast = inject(ToastService);

  protected readonly users = signal<User[]>([]);
  protected readonly companies = signal<Company[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly isSuperadmin = computed(() => this.auth.role() === 'superadmin');

  protected readonly modalOpen = signal(false);
  protected readonly editingId = signal<number | null>(null);
  protected readonly form = signal<UserFormState>({
    email: '',
    password: '',
    role: 'client',
    first_name: '',
    last_name: '',
    phone: '',
    company_id: 0,
    is_active: true,
  });

  constructor() {
    effect(() => {
      this.realtime.usersTick();
      this.realtime.companiesTick();
      void this.loadAll();
    });
  }

  private async loadAll(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const [usrRes, compRes] = await Promise.all([
        this.api.get<{ users: User[] }>('/users'),
        this.api.get<{ companies: Company[] }>('/companies'),
      ]);
      this.users.set(usrRes.users);
      this.companies.set(compRes.companies);
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'Fout bij laden gebruikers.');
    } finally {
      this.loading.set(false);
    }
  }

  protected roleLabel(role: UserRole): string {
    return ROLE_LABELS[role];
  }

  protected openCreate(): void {
    this.editingId.set(null);
    this.form.set({
      email: '',
      password: '',
      role: 'client',
      first_name: '',
      last_name: '',
      phone: '',
      company_id: this.companies()[0]?.id ?? 0,
      is_active: true,
    });
    this.modalOpen.set(true);
  }

  protected openEdit(user: User): void {
    this.editingId.set(user.id);
    this.form.set({
      email: user.email,
      password: '',
      role: user.role,
      first_name: user.first_name,
      last_name: user.last_name,
      phone: user.phone || '',
      company_id: user.company_id ?? (this.companies()[0]?.id ?? 0),
      is_active: Boolean(user.is_active),
    });
    this.modalOpen.set(true);
  }

  protected patchForm(partial: Partial<UserFormState>): void {
    this.form.update((curr) => ({ ...curr, ...partial }));
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    const s = this.form();
    const payload = {
      email: s.email.trim(),
      password: s.password || undefined,
      role: this.isSuperadmin() ? s.role : 'client',
      first_name: s.first_name.trim(),
      last_name: s.last_name.trim(),
      phone: s.phone.trim(),
      company_id: s.role === 'client' ? s.company_id : null,
      is_active: s.is_active,
    };

    try {
      const id = this.editingId();
      if (id) {
        await this.api.put(`/users/${id}`, payload);
        this.toast.success('Gebruiker bijgewerkt.');
      } else {
        await this.api.post('/users', payload);
        this.toast.success('Nieuwe gebruiker aangemaakt.');
      }
      this.modalOpen.set(false);
      await this.loadAll();
    } catch (err) {
      this.toast.error(err instanceof ApiError ? err.message : 'Opslaan mislukt.');
    }
  }

  protected async remove(user: User): Promise<void> {
    if (!confirm(`Account ${user.first_name} ${user.last_name} (${user.email}) verwijderen?`)) {
      return;
    }
    try {
      await this.api.delete(`/users/${user.id}`);
      this.toast.success('Gebruiker verwijderd.');
      await this.loadAll();
    } catch (err) {
      this.toast.error(err instanceof ApiError ? err.message : 'Verwijderen mislukt.');
    }
  }
}
