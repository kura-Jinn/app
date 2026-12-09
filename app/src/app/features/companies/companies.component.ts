import { Component, computed, effect, inject, signal } from '@angular/core';
import { ApiError, ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Company } from '../../core/models';
import { RealtimeService } from '../../core/realtime.service';
import { ToastService } from '../../core/toast.service';

/**
 * Overzicht van bedrijven (companies) met aantallen clients, badgeowners, serverruimtes en datacenters.
 * Superadmin heeft volledige CRUD-rechten; NOC Admin & Security hebben leesrechten.
 */
@Component({
  selector: 'app-companies',
  template: `
    <div class="page-header">
      <div>
        <h1 class="page-title">Companies</h1>
        <p class="page-subtitle">
          Klantbedrijven met meerdere clients en serverruimtes verspreid over datacenters
        </p>
      </div>
      @if (isSuperadmin()) {
        <button type="button" class="btn btn-primary" (click)="openCreate()">
          + Nieuwe company
        </button>
      }
    </div>

    @if (error()) {
      <div class="alert alert-error" role="alert">{{ error() }}</div>
    }

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Bedrijfsnaam</th>
            <th>BTW-nummer</th>
            <th>Contact</th>
            <th>Clients</th>
            <th>Badgeowners</th>
            <th>Serverruimtes</th>
            <th>Datacenters</th>
            @if (isSuperadmin()) {
              <th>Acties</th>
            }
          </tr>
        </thead>
        <tbody>
          @if (loading() && companies().length === 0) {
            <tr>
              <td [attr.colspan]="isSuperadmin() ? 8 : 7" class="empty-state">Laden...</td>
            </tr>
          } @else {
            @for (c of companies(); track c.id) {
              <tr>
                <td><strong>{{ c.name }}</strong></td>
                <td class="mono">{{ c.vat_number }}</td>
                <td>
                  <div>{{ c.contact_email }}</div>
                  @if (c.phone) {
                    <div class="sub">{{ c.phone }}</div>
                  }
                </td>
                <td><span class="pill pill-info">{{ c.clients_count ?? 0 }}</span></td>
                <td><span class="pill pill-ok">{{ c.badgeowners_count ?? 0 }}</span></td>
                <td>{{ c.rooms_count ?? 0 }}</td>
                <td>{{ c.datacenters_count ?? 0 }}</td>
                @if (isSuperadmin()) {
                  <td>
                    <div class="actions">
                      <button type="button" class="btn btn-sm" (click)="openEdit(c)">
                        Bewerken
                      </button>
                      <button type="button" class="btn btn-sm btn-danger" (click)="remove(c)">
                        Verwijderen
                      </button>
                    </div>
                  </td>
                }
              </tr>
            }
          }
        </tbody>
      </table>
    </div>

    @if (modalOpen()) {
      <div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="comp-modal-title">
        <div class="modal-panel">
          <div class="modal-header">
            <h2 id="comp-modal-title">
              {{ editingId() ? 'Company bewerken' : 'Nieuwe company' }}
            </h2>
            <button type="button" class="btn btn-sm" (click)="modalOpen.set(false)">Sluiten</button>
          </div>
          <form (submit)="save($event)">
            <div class="form-grid">
              <div class="field">
                <label for="c-name">Bedrijfsnaam *</label>
                <input
                  id="c-name"
                  required
                  [value]="form().name"
                  (input)="form.update(f => ({ ...f, name: $any($event.target).value }))"
                />
              </div>
              <div class="field">
                <label for="c-vat">BTW-nummer *</label>
                <input
                  id="c-vat"
                  required
                  placeholder="BE0123.456.789"
                  [value]="form().vat_number"
                  (input)="form.update(f => ({ ...f, vat_number: $any($event.target).value }))"
                />
              </div>
              <div class="field">
                <label for="c-email">Contact e-mail *</label>
                <input
                  id="c-email"
                  type="email"
                  required
                  [value]="form().contact_email"
                  (input)="form.update(f => ({ ...f, contact_email: $any($event.target).value }))"
                />
              </div>
              <div class="field">
                <label for="c-phone">Telefoonnummer</label>
                <input
                  id="c-phone"
                  [value]="form().phone"
                  (input)="form.update(f => ({ ...f, phone: $any($event.target).value }))"
                />
              </div>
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
export class CompaniesComponent {
  private readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly realtime = inject(RealtimeService);
  private readonly toast = inject(ToastService);

  protected readonly companies = signal<Company[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly isSuperadmin = computed(() => this.auth.role() === 'superadmin');

  protected readonly modalOpen = signal(false);
  protected readonly editingId = signal<number | null>(null);
  protected readonly form = signal({ name: '', vat_number: '', contact_email: '', phone: '' });

  constructor() {
    effect(() => {
      this.realtime.companiesTick();
      void this.loadCompanies();
    });
  }

  private async loadCompanies(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.get<{ companies: Company[] }>('/companies');
      this.companies.set(res.companies);
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'Fout bij laden companies.');
    } finally {
      this.loading.set(false);
    }
  }

  protected openCreate(): void {
    this.editingId.set(null);
    this.form.set({ name: '', vat_number: '', contact_email: '', phone: '' });
    this.modalOpen.set(true);
  }

  protected openEdit(company: Company): void {
    this.editingId.set(company.id);
    this.form.set({
      name: company.name,
      vat_number: company.vat_number,
      contact_email: company.contact_email,
      phone: company.phone,
    });
    this.modalOpen.set(true);
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    try {
      const id = this.editingId();
      if (id) {
        await this.api.put(`/companies/${id}`, this.form());
        this.toast.success('Company bijgewerkt.');
      } else {
        await this.api.post('/companies', this.form());
        this.toast.success('Nieuwe company aangemaakt.');
      }
      this.modalOpen.set(false);
      await this.loadCompanies();
    } catch (err) {
      this.toast.error(err instanceof ApiError ? err.message : 'Opslaan mislukt.');
    }
  }

  protected async remove(company: Company): Promise<void> {
    if (!confirm(`Company "${company.name}" verwijderen?`)) return;
    try {
      await this.api.delete(`/companies/${company.id}`);
      this.toast.success('Company verwijderd.');
      await this.loadCompanies();
    } catch (err) {
      this.toast.error(err instanceof ApiError ? err.message : 'Verwijderen mislukt.');
    }
  }
}
