import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { ApiError, ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { badgeStatusLabel, badgeStatusPill } from '../../core/format.utils';
import {
  BadgeStatus,
  BadgeType,
  Badgeowner,
  Company,
  SecurityLevel,
  ServerRoom,
} from '../../core/models';
import { RealtimeService } from '../../core/realtime.service';
import { ToastService } from '../../core/toast.service';

const CLEARANCE_RANK: Record<SecurityLevel, number> = {
  standard: 1,
  high: 2,
  critical: 3,
};

interface DayVisitorFormState {
  visitor_origin: 'external' | 'partner_company';
  company_id: number;
  source_badgeowner_id: number | null;
  source_company_id: number;
  clearance_level: SecurityLevel;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  duration_hours: number;
  notes: string;
  room_ids: number[];
}

interface BadgeownerFormState {
  email: string;
  password: string;
  first_name: string;
  last_name: string;
  phone: string;
  emergency_contact: string;
  company_id: number;
  badge_uid: string;
  badge_type: BadgeType;
  status: BadgeStatus;
  valid_from: string;
  valid_until: string;
  notes: string;
  room_ids: number[];
}

/**
 * Beheer- en inspectiepagina voor Badgeowners.
 * - Superadmin & NOC Admin: volledig beheer over alle companies
 * - Client: maakt langdurige en tijdelijke badgeowners aan voor eigen company en kent specifieke lokalen toe
 * - Security: read-only inspectie van gegevens, status en toegangsrechten
 */
@Component({
  selector: 'app-badgeowners',
  imports: [DatePipe],
  template: `
    <div class="page-header">
      <div>
        <h1 class="page-title">Badgeowners</h1>
        <p class="page-subtitle">
          @if (isReadOnly()) {
            Security-overzicht: raadpleeg badgeowners en maak tijdelijke dagpassen aan voor bezoekers
          } @else if (auth.role() === 'client') {
            Beheer langdurige en tijdelijke badgeowners voor {{ auth.user()?.company_name }}
          } @else {
            Beheer alle badgeowners, badge-statussen en serverruimte-toegang
          }
        </p>
      </div>
      <div class="header-btns">
        @if (canIssueDayVisitor()) {
          <button type="button" class="btn btn-primary" (click)="openVisitorModal()">
            + Dagpas bezoeker (24u)
          </button>
        }
        @if (!isReadOnly()) {
          <button type="button" class="btn" [class.btn-primary]="!canIssueDayVisitor()" (click)="openCreateModal()">
            + Nieuwe badgeowner
          </button>
        }
      </div>
    </div>

    <div class="toolbar">
      <input
        type="search"
        placeholder="Zoek op naam, e-mail of badge-UID..."
        aria-label="Zoek badgeowners"
        [value]="searchQuery()"
        (input)="searchQuery.set($any($event.target).value)"
      />
      <select
        aria-label="Filter op badgetype"
        [value]="typeFilter()"
        (change)="typeFilter.set($any($event.target).value)"
      >
        <option value="all">Alle types</option>
        <option value="permanent">Langdurig</option>
        <option value="temporary">Tijdelijk</option>
      </select>
      <select
        aria-label="Filter op effectieve status"
        [value]="statusFilter()"
        (change)="statusFilter.set($any($event.target).value)"
      >
        <option value="all">Alle statussen</option>
        <option value="active">Actief</option>
        <option value="expired">Verlopen</option>
        <option value="suspended">Geschorst</option>
        <option value="revoked">Ingetrokken</option>
        <option value="scheduled">Gepland</option>
      </select>
      @if (auth.role() !== 'client' && companies().length > 0) {
        <select
          aria-label="Filter op bedrijf"
          [value]="companyFilter()"
          (change)="companyFilter.set($any($event.target).value)"
        >
          <option value="all">Alle bedrijven</option>
          @for (c of companies(); track c.id) {
            <option [value]="c.id">{{ c.name }}</option>
          }
        </select>
      }
    </div>

    @if (error()) {
      <div class="alert alert-error" role="alert">{{ error() }}</div>
    }

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Badgeowner</th>
            <th>Badge &amp; Type</th>
            <th>Status &amp; Geldigheid</th>
            <th>Bedrijf</th>
            <th>Toegewezen Serverruimtes</th>
            @if (!isReadOnly()) {
              <th>Acties</th>
            }
          </tr>
        </thead>
        <tbody>
          @if (loading() && badgeowners().length === 0) {
            <tr>
              <td [attr.colspan]="isReadOnly() ? 5 : 6" class="empty-state">Laden...</td>
            </tr>
          } @else if (filteredBadgeowners().length === 0) {
            <tr>
              <td [attr.colspan]="isReadOnly() ? 5 : 6" class="empty-state">
                Geen badgeowners gevonden voor deze filter.
              </td>
            </tr>
          } @else {
            @for (bo of filteredBadgeowners(); track bo.id) {
              <tr>
                <td>
                  <div class="owner-cell">
                    <span class="avatar" aria-hidden="true">
                      @if (bo.avatar_url) {
                        <img class="avatar-img" [src]="bo.avatar_url" alt="" />
                      } @else {
                        {{ bo.first_name.charAt(0) }}{{ bo.last_name.charAt(0) }}
                      }
                    </span>
                    <div>
                      <div class="owner-name">{{ bo.first_name }} {{ bo.last_name }}</div>
                      <div class="sub-text">{{ bo.email }}</div>
                      @if (bo.phone) {
                        <div class="sub-text">Tel: {{ bo.phone }}</div>
                      }
                      @if (bo.emergency_contact) {
                        <div class="sub-text">Nood: {{ bo.emergency_contact }}</div>
                      }
                    </div>
                  </div>
                </td>
                <td>
                  <div class="mono badge-uid">{{ bo.badge.badge_uid }}</div>
                  <div class="mt-4 badge-tags">
                    @if (bo.badge.badge_type === 'permanent') {
                      <span class="pill pill-info">Langdurig</span>
                    } @else {
                      <span class="pill pill-warn">Tijdelijk</span>
                    }
                    @if (bo.badge.visitor_origin === 'external') {
                      <span class="pill pill-danger">Externe bezoeker</span>
                    } @else if (bo.badge.visitor_origin === 'partner_company') {
                      <span class="pill pill-info">Partner ({{ bo.badge.source_company_name }})</span>
                    }
                    @if (bo.badge.clearance_level) {
                      <span class="pill pill-neutral">Clearance: {{ bo.badge.clearance_level }}</span>
                    }
                  </div>
                </td>
                <td>
                  <span class="pill" [class]="statusPillClass(bo.badge.effective_status)">
                    {{ statusLabel(bo.badge.effective_status) }}
                  </span>
                  <div class="sub-text mt-4">
                    Vanaf: {{ bo.badge.valid_from | date: 'dd/MM/yyyy HH:mm' }}
                  </div>
                  @if (bo.badge.valid_until) {
                    <div class="sub-text">
                      Tot: {{ bo.badge.valid_until | date: 'dd/MM/yyyy HH:mm' }}
                    </div>
                  } @else {
                    <div class="sub-text">Onbeperkte looptijd</div>
                  }
                </td>
                <td>{{ bo.company_name }}</td>
                <td>
                  @if (bo.rooms.length === 0) {
                    <span class="sub-text">Geen lokalen toegewezen</span>
                  } @else {
                    <div class="rooms-list">
                      @for (r of bo.rooms; track r.id) {
                        <span class="room-chip" [title]="r.datacenter_name + ' · ' + r.hall_name + ' · ' + r.name">
                          {{ r.room_code }} ({{ r.datacenter_code }}/{{ r.hall_name }})
                        </span>
                      }
                    </div>
                  }
                </td>
                @if (!isReadOnly()) {
                  <td>
                    <div class="action-col">
                      <button type="button" class="btn btn-sm" (click)="openEditModal(bo)">
                        Bewerken
                      </button>
                      @if (bo.badge.status === 'active') {
                        <button
                          type="button"
                          class="btn btn-sm"
                          (click)="changeStatus(bo, 'suspended')"
                        >
                          Schorsen
                        </button>
                      } @else {
                        <button
                          type="button"
                          class="btn btn-sm"
                          (click)="changeStatus(bo, 'active')"
                        >
                          Heractiveren
                        </button>
                      }
                      <button
                        type="button"
                        class="btn btn-sm btn-danger"
                        (click)="deleteBadgeowner(bo)"
                      >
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
      <div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="bo-modal-title">
        <div class="modal-panel">
          <div class="modal-header">
            <h2 id="bo-modal-title">
              {{ editingId() ? 'Badgeowner bewerken' : 'Nieuwe badgeowner aanmaken' }}
            </h2>
            <button type="button" class="btn btn-sm" (click)="closeModal()">Sluiten</button>
          </div>

          @if (formError()) {
            <div class="alert alert-error" role="alert">{{ formError() }}</div>
          }

          <form (submit)="saveBadgeowner($event)">
            <div class="form-grid">
              <div class="field">
                <label for="bo-first">Voornaam *</label>
                <input
                  id="bo-first"
                  required
                  [value]="formState().first_name"
                  (input)="patchForm({ first_name: $any($event.target).value })"
                />
              </div>
              <div class="field">
                <label for="bo-last">Achternaam *</label>
                <input
                  id="bo-last"
                  required
                  [value]="formState().last_name"
                  (input)="patchForm({ last_name: $any($event.target).value })"
                />
              </div>
              <div class="field">
                <label for="bo-email">E-mailadres *</label>
                <input
                  id="bo-email"
                  type="email"
                  required
                  [value]="formState().email"
                  (input)="patchForm({ email: $any($event.target).value })"
                />
              </div>
              <div class="field">
                <label for="bo-password">
                  {{ editingId() ? 'Nieuw wachtwoord (optioneel)' : 'Wachtwoord * (min. 6 tekens)' }}
                </label>
                <input
                  id="bo-password"
                  type="password"
                  [required]="!editingId()"
                  [value]="formState().password"
                  (input)="patchForm({ password: $any($event.target).value })"
                />
              </div>
              <div class="field">
                <label for="bo-phone">Telefoonnummer</label>
                <input
                  id="bo-phone"
                  [value]="formState().phone"
                  (input)="patchForm({ phone: $any($event.target).value })"
                />
              </div>
              <div class="field">
                <label for="bo-emergency">Noodcontact</label>
                <input
                  id="bo-emergency"
                  [value]="formState().emergency_contact"
                  (input)="patchForm({ emergency_contact: $any($event.target).value })"
                />
              </div>

              @if (auth.role() !== 'client') {
                <div class="field">
                  <label for="bo-company">Bedrijf *</label>
                  <select
                    id="bo-company"
                    [disabled]="editingId() !== null"
                    [value]="formState().company_id"
                    (change)="onCompanyChange(+$any($event.target).value)"
                  >
                    @for (c of companies(); track c.id) {
                      <option [value]="c.id">{{ c.name }}</option>
                    }
                  </select>
                </div>
              }

              <div class="field">
                <label for="bo-type">Type badge *</label>
                <select
                  id="bo-type"
                  [value]="formState().badge_type"
                  (change)="patchForm({ badge_type: $any($event.target).value })"
                >
                  <option value="permanent">Langdurig (Permanent)</option>
                  <option value="temporary">Tijdelijk (Temporary)</option>
                </select>
              </div>

              <div class="field">
                <label for="bo-status">Badge-status</label>
                <select
                  id="bo-status"
                  [value]="formState().status"
                  (change)="patchForm({ status: $any($event.target).value })"
                >
                  <option value="active">Actief</option>
                  <option value="suspended">Geschorst</option>
                  <option value="revoked">Ingetrokken</option>
                </select>
              </div>

              @if (!editingId()) {
                <div class="field">
                  <label for="bo-uid">Badge-UID (leeg = automatisch)</label>
                  <input
                    id="bo-uid"
                    placeholder="bv. DC-BDG-4001"
                    [value]="formState().badge_uid"
                    (input)="patchForm({ badge_uid: $any($event.target).value })"
                  />
                </div>
              }

              <div class="field">
                <label for="bo-from">Geldig vanaf *</label>
                <input
                  id="bo-from"
                  type="datetime-local"
                  required
                  [value]="formState().valid_from"
                  (input)="patchForm({ valid_from: $any($event.target).value })"
                />
              </div>

              @if (formState().badge_type === 'temporary') {
                <div class="field">
                  <label for="bo-until">Geldig tot * (verplicht voor tijdelijk)</label>
                  <input
                    id="bo-until"
                    type="datetime-local"
                    required
                    [value]="formState().valid_until"
                    (input)="patchForm({ valid_until: $any($event.target).value })"
                  />
                </div>
              }
            </div>

            <div class="field mt-14">
              <label for="bo-notes">Notities</label>
              <textarea
                id="bo-notes"
                rows="2"
                [value]="formState().notes"
                (input)="patchForm({ notes: $any($event.target).value })"
              ></textarea>
            </div>

            <fieldset class="rooms-fieldset">
              <legend>
                Toegestane serverruimtes van dit bedrijf ({{ formState().room_ids.length }} /
                {{ availableRoomsForForm().length }} geselecteerd)
              </legend>
              <p class="rooms-help">
                Bedrijfsregel: niet elke badgeowner heeft toegang tot alle lokalen van zijn werkgever.
              </p>
              @if (availableRoomsForForm().length === 0) {
                <div class="sub-text">Geen serverruimtes gevonden voor dit bedrijf.</div>
              } @else {
                <div class="room-checkbox-grid">
                  @for (room of availableRoomsForForm(); track room.id) {
                    <label class="room-check-card">
                      <input
                        type="checkbox"
                        [checked]="formState().room_ids.includes(room.id)"
                        (change)="toggleRoom(room.id)"
                      />
                      <span>
                        <strong class="mono">{{ room.room_code }}</strong> — {{ room.name }}
                        <span class="sub-text block">
                          {{ room.datacenter_code }} · {{ room.hall_name }} ({{ room.floor }})
                        </span>
                      </span>
                    </label>
                  }
                </div>
              }
            </fieldset>

            <div class="modal-actions">
              <button type="button" class="btn" (click)="closeModal()">Annuleren</button>
              <button type="submit" class="btn btn-primary" [disabled]="saving()">
                {{ saving() ? 'Opslaan...' : 'Opslaan' }}
              </button>
            </div>
          </form>
        </div>
      </div>
    }

    <!-- Modal: Tijdelijke Dagpas voor Bezoekers (Security & Admins) -->
    @if (visitorModalOpen()) {
      <div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="vis-modal-title">
        <div class="modal-panel">
          <div class="modal-header">
            <h2 id="vis-modal-title">Dagpas aanmaken voor bezoeker (max. 24u)</h2>
            <button type="button" class="btn btn-sm" (click)="visitorModalOpen.set(false)">
              Sluiten
            </button>
          </div>

          @if (visitorError()) {
            <div class="alert alert-error" role="alert">{{ visitorError() }}</div>
          }

          <form (submit)="saveDayVisitor($event)">
            <div class="form-grid">
              <div class="field">
                <label for="vis-origin">Herkomst bezoeker *</label>
                <select
                  id="vis-origin"
                  [value]="visitorForm().visitor_origin"
                  (change)="onVisitorOriginChange($any($event.target).value)"
                >
                  <option value="external">Externe bezoeker (laagste clearance: standard)</option>
                  <option value="partner_company">Medewerker ander datacenter-bedrijf (eigen-site clearance)</option>
                </select>
              </div>

              <div class="field">
                <label for="vis-target-comp">Te bezoeken bedrijf (doel-site) *</label>
                <select
                  id="vis-target-comp"
                  [value]="visitorForm().company_id"
                  (change)="onVisitorTargetCompanyChange(+$any($event.target).value)"
                >
                  @for (c of companies(); track c.id) {
                    <option [value]="c.id">{{ c.name }}</option>
                  }
                </select>
              </div>

              @if (visitorForm().visitor_origin === 'partner_company') {
                <div class="field">
                  <label for="vis-partner-bo">Kies bestaande badgeowner van ander bedrijf</label>
                  <select
                    id="vis-partner-bo"
                    [value]="visitorForm().source_badgeowner_id ?? ''"
                    (change)="onPartnerBadgeownerSelected($any($event.target).value)"
                  >
                    <option value="">-- Of kies herkomstbedrijf hiernaast --</option>
                    @for (bo of partnerBadgeownersForVisitor(); track bo.id) {
                      <option [value]="bo.id">
                        {{ bo.first_name }} {{ bo.last_name }} ({{ bo.company_name }} · eigen clearance: {{ bo.badge.own_site_clearance }})
                      </option>
                    }
                  </select>
                </div>

                @if (!visitorForm().source_badgeowner_id) {
                  <div class="field">
                    <label for="vis-src-comp">Herkomstbedrijf *</label>
                    <select
                      id="vis-src-comp"
                      [value]="visitorForm().source_company_id"
                      (change)="patchVisitor({ source_company_id: +$any($event.target).value })"
                    >
                      @for (c of otherCompaniesForVisitor(); track c.id) {
                        <option [value]="c.id">{{ c.name }}</option>
                      }
                    </select>
                  </div>

                  <div class="field">
                    <label for="vis-clearance">Clearance op eigen site *</label>
                    <select
                      id="vis-clearance"
                      [value]="visitorForm().clearance_level"
                      (change)="onVisitorClearanceChange($any($event.target).value)"
                    >
                      <option value="standard">Standard</option>
                      <option value="high">High</option>
                      <option value="critical">Critical</option>
                    </select>
                  </div>
                }
              }

              <div class="field">
                <label for="vis-first">Voornaam *</label>
                <input
                  id="vis-first"
                  required
                  [value]="visitorForm().first_name"
                  (input)="patchVisitor({ first_name: $any($event.target).value })"
                />
              </div>

              <div class="field">
                <label for="vis-last">Achternaam *</label>
                <input
                  id="vis-last"
                  required
                  [value]="visitorForm().last_name"
                  (input)="patchVisitor({ last_name: $any($event.target).value })"
                />
              </div>

              <div class="field">
                <label for="vis-email">E-mailadres (uniek voor dagpas) *</label>
                <input
                  id="vis-email"
                  type="email"
                  required
                  placeholder="bezoeker.dagpas@voorbeeld.be"
                  [value]="visitorForm().email"
                  (input)="patchVisitor({ email: $any($event.target).value })"
                />
              </div>

              <div class="field">
                <label for="vis-phone">Telefoonnummer</label>
                <input
                  id="vis-phone"
                  [value]="visitorForm().phone"
                  (input)="patchVisitor({ phone: $any($event.target).value })"
                />
              </div>

              <div class="field">
                <label for="vis-hours">Geldigheidsduur (1–24 uur) *</label>
                <input
                  id="vis-hours"
                  type="number"
                  min="1"
                  max="24"
                  required
                  [value]="visitorForm().duration_hours"
                  (input)="patchVisitor({ duration_hours: +$any($event.target).value })"
                />
              </div>
            </div>

            <div class="alert alert-info mt-14">
              @if (visitorForm().visitor_origin === 'external') {
                <strong>Beveiligingsregel (externe bezoeker):</strong>
                Beperkt tot de <strong>laagste clearance (standard)</strong> zodat kritieke servers en
                bedrijfsdata beschermd blijven.
              } @else {
                <strong>Inter-company dagpas:</strong>
                Deze bezoeker krijgt exact dezelfde clearance als op de eigen site:
                <strong class="mono">{{ effectiveVisitorClearance() }}</strong>.
              }
            </div>

            <div class="field">
              <label for="vis-notes">Reden van bezoek</label>
              <input
                id="vis-notes"
                placeholder="Bv. Inspectie rackbekabeling onder begeleiding"
                [value]="visitorForm().notes"
                (input)="patchVisitor({ notes: $any($event.target).value })"
              />
            </div>

            <fieldset class="rooms-fieldset">
              <legend>
                Toegestane lokalen voor clearance {{ effectiveVisitorClearance() }}
                ({{ visitorForm().room_ids.length }} geselecteerd)
              </legend>
              @if (visitorTargetRooms().length === 0) {
                <div class="sub-text">Geen serverruimtes gevonden voor dit bedrijf.</div>
              } @else {
                <div class="room-checkbox-grid">
                  @for (room of visitorTargetRooms(); track room.id) {
                    <label
                      class="room-check-card"
                      [class.room-locked]="!isRoomAllowedForVisitor(room)"
                    >
                      <input
                        type="checkbox"
                        [disabled]="!isRoomAllowedForVisitor(room)"
                        [checked]="visitorForm().room_ids.includes(room.id)"
                        (change)="toggleVisitorRoom(room.id)"
                      />
                      <span>
                        <strong class="mono">{{ room.room_code }}</strong> — {{ room.name }}
                        <span class="sub-text block">
                          {{ room.datacenter_code }} · {{ room.hall_name }} ·
                          <strong>{{ room.security_level }}</strong>
                          @if (!isRoomAllowedForVisitor(room)) {
                            — vergrendeld (clearance te laag)
                          }
                        </span>
                      </span>
                    </label>
                  }
                </div>
              }
            </fieldset>

            <div class="modal-actions">
              <button type="button" class="btn" (click)="visitorModalOpen.set(false)">Annuleren</button>
              <button type="submit" class="btn btn-primary" [disabled]="savingVisitor()">
                {{ savingVisitor() ? 'Aanmaken...' : 'Dagpas aanmaken' }}
              </button>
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
      flex-wrap: wrap;
    }
    .badge-tags {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }
    .room-locked {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .owner-cell {
      display: flex;
      align-items: flex-start;
      gap: 10px;
    }
    .owner-name {
      font-weight: 600;
      color: var(--text-primary);
    }
    .sub-text {
      font-size: 0.78rem;
      color: var(--text-secondary);
    }
    .block {
      display: block;
    }
    .badge-uid {
      font-weight: 700;
      color: var(--text-primary);
    }
    .mt-4 {
      margin-top: 4px;
    }
    .mt-14 {
      margin-top: 14px;
    }
    .rooms-list {
      display: flex;
      flex-wrap: wrap;
      max-width: 320px;
    }
    .action-col {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .rooms-fieldset {
      margin-top: 16px;
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      padding: 12px 14px;
    }
    .rooms-fieldset legend {
      font-weight: 600;
      font-size: 0.85rem;
      padding: 0 6px;
    }
    .rooms-help {
      margin: 0 0 10px;
      font-size: 0.78rem;
      color: var(--text-muted);
    }
    .room-checkbox-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
      gap: 8px;
    }
    .room-check-card {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      padding: 8px 10px;
      border: 1px solid var(--border);
      border-radius: 7px;
      cursor: pointer;
      background: var(--bg-subtle);
    }
    .room-check-card:hover {
      border-color: var(--accent);
    }
  `,
})
export class BadgeownersComponent {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly realtime = inject(RealtimeService);
  private readonly toast = inject(ToastService);

  protected readonly badgeowners = signal<Badgeowner[]>([]);
  protected readonly companies = signal<Company[]>([]);
  protected readonly allRooms = signal<ServerRoom[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected readonly searchQuery = signal('');
  protected readonly typeFilter = signal('all');
  protected readonly statusFilter = signal('all');
  protected readonly companyFilter = signal('all');

  protected readonly modalOpen = signal(false);
  protected readonly editingId = signal<number | null>(null);
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly formState = signal<BadgeownerFormState>(this.emptyForm());

  protected readonly isReadOnly = computed(() => this.auth.role() === 'security');
  protected readonly canIssueDayVisitor = computed(() =>
    this.auth.hasRole('security', 'superadmin', 'noc_admin')
  );

  protected readonly visitorModalOpen = signal(false);
  protected readonly savingVisitor = signal(false);
  protected readonly visitorError = signal<string | null>(null);
  protected readonly visitorForm = signal<DayVisitorFormState>({
    visitor_origin: 'external',
    company_id: 0,
    source_badgeowner_id: null,
    source_company_id: 0,
    clearance_level: 'standard',
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    duration_hours: 8,
    notes: '',
    room_ids: [],
  });

  protected readonly otherCompaniesForVisitor = computed(() => {
    const targetId = this.visitorForm().company_id;
    return this.companies().filter((c) => c.id !== targetId);
  });

  protected readonly partnerBadgeownersForVisitor = computed(() => {
    const targetId = this.visitorForm().company_id;
    return this.badgeowners().filter(
      (bo) => bo.company_id !== targetId && bo.badge.visitor_origin !== 'external'
    );
  });

  protected readonly effectiveVisitorClearance = computed<SecurityLevel>(() => {
    const f = this.visitorForm();
    if (f.visitor_origin === 'external') return 'standard';
    if (f.source_badgeowner_id) {
      const bo = this.badgeowners().find((b) => b.id === f.source_badgeowner_id);
      return bo?.badge.own_site_clearance ?? 'standard';
    }
    return f.clearance_level;
  });

  protected readonly visitorTargetRooms = computed(() => {
    const targetId = this.visitorForm().company_id;
    return this.allRooms().filter((r) => r.company_id === targetId);
  });

  protected readonly filteredBadgeowners = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const type = this.typeFilter();
    const status = this.statusFilter();
    const comp = this.companyFilter();

    return this.badgeowners().filter((bo) => {
      if (type !== 'all' && bo.badge.badge_type !== type) return false;
      if (status !== 'all' && bo.badge.effective_status !== status) return false;
      if (comp !== 'all' && String(bo.company_id) !== comp) return false;
      if (!q) return true;
      const hay = `${bo.first_name} ${bo.last_name} ${bo.email} ${bo.badge.badge_uid} ${bo.company_name}`.toLowerCase();
      return hay.includes(q);
    });
  });

  protected readonly availableRoomsForForm = computed(() => {
    const compId = this.formState().company_id;
    return this.allRooms().filter((r) => r.company_id === compId);
  });

  constructor() {
    effect(() => {
      this.realtime.badgeownersTick();
      this.realtime.infrastructureTick();
      this.realtime.companiesTick();
      void this.loadAll();
    });
  }

  private async loadAll(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const [boRes, roomsRes, compRes] = await Promise.all([
        this.api.get<{ badgeowners: Badgeowner[] }>('/badgeowners'),
        this.api.get<{ server_rooms: ServerRoom[] }>('/server-rooms'),
        this.api.get<{ companies: Company[] }>('/companies'),
      ]);
      this.badgeowners.set(boRes.badgeowners);
      this.allRooms.set(roomsRes.server_rooms);
      this.companies.set(compRes.companies);
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'Fout bij ophalen van badgeowners.');
    } finally {
      this.loading.set(false);
    }
  }

  protected readonly statusLabel = badgeStatusLabel;
  protected readonly statusPillClass = badgeStatusPill;

  protected openVisitorModal(): void {
    this.visitorError.set(null);
    const targetComp = this.companies()[0]?.id ?? 0;
    const otherComp = this.companies().find((c) => c.id !== targetComp)?.id ?? 0;
    this.visitorForm.set({
      visitor_origin: 'external',
      company_id: targetComp,
      source_badgeowner_id: null,
      source_company_id: otherComp,
      clearance_level: 'standard',
      first_name: '',
      last_name: '',
      email: '',
      phone: '',
      duration_hours: 8,
      notes: '',
      room_ids: [],
    });
    this.visitorModalOpen.set(true);
  }

  protected patchVisitor(partial: Partial<DayVisitorFormState>): void {
    this.visitorForm.update((curr) => ({ ...curr, ...partial }));
  }

  protected onVisitorOriginChange(origin: 'external' | 'partner_company'): void {
    this.visitorForm.update((curr) => ({
      ...curr,
      visitor_origin: origin,
      source_badgeowner_id: null,
      clearance_level: 'standard',
      room_ids: [],
    }));
  }

  protected onVisitorTargetCompanyChange(companyId: number): void {
    const otherComp = this.companies().find((c) => c.id !== companyId)?.id ?? 0;
    this.visitorForm.update((curr) => ({
      ...curr,
      company_id: companyId,
      source_badgeowner_id: null,
      source_company_id: otherComp,
      room_ids: [],
    }));
  }

  protected onPartnerBadgeownerSelected(rawId: string): void {
    const id = rawId ? Number(rawId) : null;
    if (!id) {
      this.patchVisitor({ source_badgeowner_id: null, room_ids: [] });
      return;
    }
    const bo = this.badgeowners().find((b) => b.id === id);
    if (!bo) return;
    const dayTag = Date.now().toString().slice(-4);
    const [local, domain] = bo.email.split('@');
    this.visitorForm.update((curr) => ({
      ...curr,
      source_badgeowner_id: bo.id,
      source_company_id: bo.company_id,
      clearance_level: bo.badge.own_site_clearance ?? 'standard',
      first_name: bo.first_name,
      last_name: bo.last_name,
      email: `${local}+dagpas${dayTag}@${domain || 'datacenter.be'}`,
      phone: bo.phone || '',
      room_ids: [],
    }));
  }

  protected onVisitorClearanceChange(level: SecurityLevel): void {
    this.visitorForm.update((curr) => ({
      ...curr,
      clearance_level: level,
      room_ids: [],
    }));
  }

  protected isRoomAllowedForVisitor(room: ServerRoom): boolean {
    const allowedRank = CLEARANCE_RANK[this.effectiveVisitorClearance()];
    return CLEARANCE_RANK[room.security_level] <= allowedRank;
  }

  protected toggleVisitorRoom(roomId: number): void {
    this.visitorForm.update((curr) => {
      const exists = curr.room_ids.includes(roomId);
      const next = exists
        ? curr.room_ids.filter((id) => id !== roomId)
        : [...curr.room_ids, roomId];
      return { ...curr, room_ids: next };
    });
  }

  protected async saveDayVisitor(event: Event): Promise<void> {
    event.preventDefault();
    this.visitorError.set(null);
    const f = this.visitorForm();

    this.savingVisitor.set(true);
    try {
      await this.api.post('/badgeowners/day-visitor', {
        visitor_origin: f.visitor_origin,
        company_id: f.company_id,
        source_badgeowner_id: f.visitor_origin === 'partner_company' ? f.source_badgeowner_id : null,
        source_company_id: f.visitor_origin === 'partner_company' ? f.source_company_id : null,
        clearance_level: this.effectiveVisitorClearance(),
        first_name: f.first_name.trim(),
        last_name: f.last_name.trim(),
        email: f.email.trim(),
        phone: f.phone.trim(),
        duration_hours: f.duration_hours,
        notes: f.notes.trim(),
        room_ids: f.room_ids,
      });
      this.toast.success('Tijdelijke dagpas aangemaakt.');
      this.visitorModalOpen.set(false);
      await this.loadAll();
    } catch (err) {
      this.visitorError.set(err instanceof ApiError ? err.message : 'Dagpas aanmaken mislukt.');
    } finally {
      this.savingVisitor.set(false);
    }
  }

  protected openCreateModal(): void {
    this.editingId.set(null);
    this.formError.set(null);
    const defaultCompanyId =
      this.auth.role() === 'client'
        ? (this.auth.user()?.company_id ?? 0)
        : (this.companies()[0]?.id ?? 0);

    this.formState.set({
      ...this.emptyForm(),
      company_id: defaultCompanyId,
    });
    this.modalOpen.set(true);
  }

  protected openEditModal(bo: Badgeowner): void {
    this.editingId.set(bo.id);
    this.formError.set(null);
    this.formState.set({
      email: bo.email,
      password: '',
      first_name: bo.first_name,
      last_name: bo.last_name,
      phone: bo.phone,
      emergency_contact: bo.emergency_contact,
      company_id: bo.company_id,
      badge_uid: bo.badge.badge_uid,
      badge_type: bo.badge.badge_type,
      status: bo.badge.status,
      valid_from: this.toDatetimeLocal(bo.badge.valid_from),
      valid_until: bo.badge.valid_until ? this.toDatetimeLocal(bo.badge.valid_until) : '',
      notes: bo.badge.notes,
      room_ids: bo.rooms.map((r) => r.id),
    });
    this.modalOpen.set(true);
  }

  protected closeModal(): void {
    this.modalOpen.set(false);
  }

  protected patchForm(partial: Partial<BadgeownerFormState>): void {
    this.formState.update((curr) => ({ ...curr, ...partial }));
  }

  protected onCompanyChange(companyId: number): void {
    // Reset geselecteerde lokalen wanneer van bedrijf wordt gewisseld
    this.formState.update((curr) => ({ ...curr, company_id: companyId, room_ids: [] }));
  }

  protected toggleRoom(roomId: number): void {
    this.formState.update((curr) => {
      const exists = curr.room_ids.includes(roomId);
      const next = exists
        ? curr.room_ids.filter((id) => id !== roomId)
        : [...curr.room_ids, roomId];
      return { ...curr, room_ids: next };
    });
  }

  protected async saveBadgeowner(event: Event): Promise<void> {
    event.preventDefault();
    this.formError.set(null);
    const state = this.formState();

    if (state.badge_type === 'temporary' && !state.valid_until) {
      this.formError.set('Een tijdelijke badge vereist een einddatum.');
      return;
    }

    this.saving.set(true);
    try {
      const payload = {
        email: state.email.trim(),
        password: state.password || undefined,
        first_name: state.first_name.trim(),
        last_name: state.last_name.trim(),
        phone: state.phone.trim(),
        emergency_contact: state.emergency_contact.trim(),
        company_id: state.company_id,
        badge_uid: state.badge_uid.trim() || undefined,
        badge_type: state.badge_type,
        status: state.status,
        valid_from: new Date(state.valid_from).toISOString(),
        valid_until:
          state.badge_type === 'temporary' && state.valid_until
            ? new Date(state.valid_until).toISOString()
            : null,
        notes: state.notes.trim(),
        room_ids: state.room_ids,
      };

      const id = this.editingId();
      if (id) {
        await this.api.put(`/badgeowners/${id}`, payload);
        this.toast.success('Badgeowner bijgewerkt.');
      } else {
        await this.api.post('/badgeowners', payload);
        this.toast.success('Nieuwe badgeowner aangemaakt.');
      }

      this.closeModal();
      await this.loadAll();
    } catch (err) {
      this.formError.set(err instanceof ApiError ? err.message : 'Opslaan mislukt.');
    } finally {
      this.saving.set(false);
    }
  }

  protected async changeStatus(bo: Badgeowner, status: BadgeStatus): Promise<void> {
    try {
      await this.api.patch(`/badgeowners/${bo.id}/status`, { status });
      this.toast.success(
        `Badge ${bo.badge.badge_uid} status gewijzigd naar ${this.statusLabel(status)}.`
      );
      await this.loadAll();
    } catch (err) {
      this.toast.error(err instanceof ApiError ? err.message : 'Status wijzigen mislukt.');
    }
  }

  protected async deleteBadgeowner(bo: Badgeowner): Promise<void> {
    if (!confirm(`Badgeowner ${bo.first_name} ${bo.last_name} (${bo.badge.badge_uid}) verwijderen?`)) {
      return;
    }
    try {
      await this.api.delete(`/badgeowners/${bo.id}`);
      this.toast.success('Badgeowner verwijderd.');
      await this.loadAll();
    } catch (err) {
      this.toast.error(err instanceof ApiError ? err.message : 'Verwijderen mislukt.');
    }
  }

  private emptyForm(): BadgeownerFormState {
    const now = new Date();
    const inTwoWeeks = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
    return {
      email: '',
      password: '',
      first_name: '',
      last_name: '',
      phone: '',
      emergency_contact: '',
      company_id: 0,
      badge_uid: '',
      badge_type: 'permanent',
      status: 'active',
      valid_from: this.toDatetimeLocal(now.toISOString()),
      valid_until: this.toDatetimeLocal(inTwoWeeks.toISOString()),
      notes: '',
      room_ids: [],
    };
  }

  private toDatetimeLocal(iso: string): string {
    const d = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
}
