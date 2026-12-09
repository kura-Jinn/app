import { Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { RealtimeService } from '../core/realtime.service';
import { ToastService } from '../core/toast.service';
import { ROLE_LABELS, UserRole } from '../core/models';

interface NavLinkItem {
  label: string;
  route: string;
  roles: UserRole[];
  badge?: string;
}

/**
 * Hoofdshell met rolgebaseerde navigatie, pulserende WebSocket-status,
 * live operator-teller en real-time event-ticker.
 */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <div class="shell">
      <aside class="sidebar" aria-label="Hoofdnavigatie">
        <div class="sidebar-brand">
          <span class="brand-badge" aria-hidden="true">DC</span>
          <div>
            <div class="brand-name">DC-Gate</div>
            <div class="brand-sub">Datacenter Access Control</div>
          </div>
        </div>

        <nav class="nav-list">
          @for (item of visibleLinks(); track item.route) {
            <a
              class="nav-link"
              [routerLink]="item.route"
              routerLinkActive="nav-link-active"
            >
              <span>{{ item.label }}</span>
              @if (item.badge) {
                <span class="nav-tag" [class.nav-tag-live]="realtime.simulationRunning()">
                  {{ realtime.simulationRunning() ? 'LIVE ●' : item.badge }}
                </span>
              }
            </a>
          }
        </nav>

        <div class="sidebar-footer">
          <div class="user-card">
            <div class="user-row">
              <span class="avatar" aria-hidden="true">{{ userInitials() }}</span>
              <div class="user-info">
                <div class="user-name">{{ auth.fullName() }}</div>
                <div class="user-meta">
                  <span class="role-badge">{{ roleLabel() }}</span>
                </div>
              </div>
            </div>
            @if (auth.user()?.company_name) {
              <div class="company-tag">{{ auth.user()?.company_name }}</div>
            }
          </div>
          <button type="button" class="logout-btn" (click)="auth.logout()">
            Afmelden
          </button>
        </div>
      </aside>

      <div class="main-area">
        <header class="topbar">
          <div class="topbar-left">
            @if (realtime.liveTicker(); as tick) {
              <div
                class="live-ticker"
                [class.ticker-ok]="tick.kind === 'ok'"
                [class.ticker-danger]="tick.kind === 'danger'"
                [class.ticker-info]="tick.kind === 'info'"
                role="status"
                aria-live="polite"
              >
                <span class="ticker-pulse" aria-hidden="true"></span>
                <span>{{ tick.text }}</span>
              </div>
            } @else {
              <span class="session-hint">
                JWT sessie in <code class="mono">sessionStorage</code> · Geen harde refresh
              </span>
            }
          </div>

          <div class="topbar-right">
            @if (realtime.onlineCount() > 0) {
              <span class="operators-pill" title="Actief verbonden browsers via WebSocket">
                {{ realtime.onlineCount() }} {{ realtime.onlineCount() === 1 ? 'operator' : 'operators' }} online
              </span>
            }
            <span
              class="ws-indicator"
              [class.ws-connected]="realtime.connectionState() === 'connected'"
              [class.ws-connecting]="realtime.connectionState() === 'connecting'"
              [class.ws-disconnected]="realtime.connectionState() === 'disconnected'"
              role="status"
              aria-live="polite"
            >
              <span class="ws-dot" aria-hidden="true"></span>
              @switch (realtime.connectionState()) {
                @case ('connected') {
                  Live WebSocket
                }
                @case ('connecting') {
                  Verbinden...
                }
                @default {
                  Fallback polling
                }
              }
            </span>
          </div>
        </header>

        <main class="content animate-in">
          <router-outlet />
        </main>
      </div>
    </div>

    @if (toast.toasts().length > 0) {
      <div class="toast-stack" aria-live="polite" aria-atomic="true">
        @for (item of toast.toasts(); track item.id) {
          <div
            class="toast"
            [class.toast-success]="item.kind === 'success'"
            [class.toast-error]="item.kind === 'error'"
            [class.toast-info]="item.kind === 'info'"
          >
            <span>{{ item.message }}</span>
            <button
              type="button"
              class="toast-close"
              aria-label="Melding sluiten"
              (click)="toast.dismiss(item.id)"
            >
              ×
            </button>
          </div>
        }
      </div>
    }
  `,
  styles: `
    .shell {
      display: grid;
      grid-template-columns: 262px 1fr;
      min-height: 100vh;
    }
    .sidebar {
      background: linear-gradient(180deg, #091122 0%, #0f1b33 100%);
      color: var(--text-on-dark);
      display: flex;
      flex-direction: column;
      padding: 20px 14px;
      border-right: 1px solid rgba(148, 163, 184, 0.14);
    }
    .sidebar-brand {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 4px 10px 20px;
      border-bottom: 1px solid rgba(148, 163, 184, 0.14);
      margin-bottom: 16px;
    }
    .brand-badge {
      width: 40px;
      height: 40px;
      border-radius: 10px;
      background: linear-gradient(135deg, #2563eb, #0284c7);
      display: grid;
      place-items: center;
      font-weight: 800;
      letter-spacing: 0.04em;
      box-shadow: 0 4px 14px rgba(37, 99, 235, 0.45);
    }
    .brand-name {
      font-weight: 750;
      font-size: 1.06rem;
    }
    .brand-sub {
      font-size: 0.72rem;
      color: var(--text-on-dark-muted);
    }
    .nav-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
      flex: 1;
    }
    .nav-link {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 12px;
      border-radius: 9px;
      color: #cbd5e1;
      text-decoration: none;
      font-weight: 500;
      transition: background 0.15s ease, color 0.15s ease, transform 0.12s ease;
    }
    .nav-link:hover {
      background: var(--bg-sidebar-hover);
      color: #ffffff;
      transform: translateX(2px);
    }
    .nav-link-active {
      background: linear-gradient(135deg, #1d4ed8, #1e40af);
      color: #ffffff;
      font-weight: 600;
      box-shadow: 0 4px 12px rgba(29, 78, 216, 0.35);
    }
    .nav-tag {
      font-size: 0.67rem;
      text-transform: uppercase;
      padding: 2px 7px;
      border-radius: 999px;
      background: rgba(148, 163, 184, 0.2);
      color: #e2e8f0;
      font-weight: 700;
    }
    .nav-tag-live {
      background: rgba(16, 185, 129, 0.25);
      color: #6ee7b7;
    }
    .sidebar-footer {
      padding-top: 16px;
      border-top: 1px solid rgba(148, 163, 184, 0.14);
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .user-card {
      padding: 11px 12px;
      border-radius: 10px;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(148, 163, 184, 0.12);
    }
    .user-row {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .user-info {
      min-width: 0;
    }
    .user-name {
      font-weight: 650;
      font-size: 0.88rem;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .user-meta {
      margin-top: 3px;
    }
    .role-badge {
      font-size: 0.7rem;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 999px;
      background: #2563eb;
      color: #ffffff;
    }
    .company-tag {
      margin-top: 8px;
      padding-top: 7px;
      border-top: 1px solid rgba(148, 163, 184, 0.14);
      font-size: 0.74rem;
      color: #cbd5e1;
    }
    .logout-btn {
      width: 100%;
      padding: 9px 12px;
      border-radius: 8px;
      border: 1px solid rgba(148, 163, 184, 0.28);
      background: transparent;
      color: #e2e8f0;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
    }
    .logout-btn:hover {
      background: rgba(239, 68, 68, 0.16);
      border-color: rgba(248, 113, 113, 0.5);
      color: #fecaca;
    }
    .main-area {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .topbar {
      min-height: 56px;
      background: rgba(255, 255, 255, 0.92);
      backdrop-filter: blur(8px);
      border-bottom: 1px solid var(--border);
      padding: 8px 24px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      position: sticky;
      top: 0;
      z-index: 40;
    }
    .topbar-right {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .session-hint {
      font-size: 0.8rem;
      color: var(--text-muted);
    }
    .live-ticker {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 4px 12px;
      border-radius: 999px;
      font-size: 0.8rem;
      font-weight: 600;
      animation: ticker-pop 0.25s ease-out;
    }
    .ticker-pulse {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: currentColor;
    }
    .ticker-ok {
      background: var(--ok-bg);
      color: var(--ok);
    }
    .ticker-danger {
      background: var(--danger-bg);
      color: var(--danger);
    }
    .ticker-info {
      background: var(--info-bg);
      color: var(--info);
    }
    .operators-pill {
      font-size: 0.77rem;
      font-weight: 600;
      color: var(--text-secondary);
      background: var(--bg-subtle);
      border: 1px solid var(--border);
      padding: 4px 10px;
      border-radius: 999px;
    }
    .ws-indicator {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      font-size: 0.79rem;
      font-weight: 650;
      padding: 4px 12px;
      border-radius: 999px;
    }
    .ws-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
    }
    .ws-connected {
      background: var(--ok-bg);
      color: var(--ok);
    }
    .ws-connected .ws-dot {
      background: var(--ok);
      animation: pulse-ring 2s infinite;
    }
    .ws-connecting {
      background: var(--warn-bg);
      color: var(--warn);
    }
    .ws-connecting .ws-dot {
      background: var(--warn);
    }
    .ws-disconnected {
      background: var(--danger-bg);
      color: var(--danger);
    }
    .ws-disconnected .ws-dot {
      background: var(--danger);
    }
    .content {
      padding: 24px;
      max-width: 1380px;
      width: 100%;
    }
    .toast-stack {
      position: fixed;
      right: 20px;
      bottom: 20px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      z-index: 1200;
      max-width: 380px;
    }
    .toast {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 11px 14px;
      border-radius: 10px;
      font-size: 0.86rem;
      font-weight: 500;
      box-shadow: var(--shadow-md);
      border: 1px solid transparent;
      animation: ticker-pop 0.2s ease-out;
    }
    .toast-success {
      background: #ecfdf5;
      color: #065f46;
      border-color: #a7f3d0;
    }
    .toast-error {
      background: #fef2f2;
      color: #991b1b;
      border-color: #fecaca;
    }
    .toast-info {
      background: #eff6ff;
      color: #1e40af;
      border-color: #bfdbfe;
    }
    .toast-close {
      border: none;
      background: transparent;
      font-size: 1.15rem;
      cursor: pointer;
      line-height: 1;
      padding: 0 2px;
    }
    @media (max-width: 860px) {
      .shell {
        grid-template-columns: 1fr;
      }
      .sidebar {
        padding: 14px;
      }
      .nav-list {
        flex-direction: row;
        flex-wrap: wrap;
      }
    }
  `,
})
export class ShellComponent {
  protected readonly auth = inject(AuthService);
  protected readonly realtime = inject(RealtimeService);
  protected readonly toast = inject(ToastService);

  private readonly allLinks: NavLinkItem[] = [
    {
      label: 'Dashboard',
      route: '/dashboard',
      roles: ['superadmin', 'noc_admin', 'security', 'client'],
    },
    {
      label: 'Badgeowners',
      route: '/badgeowners',
      roles: ['superadmin', 'noc_admin', 'security', 'client'],
    },
    {
      label: 'Entry Point Scanner',
      route: '/scanner',
      roles: ['superadmin', 'security', 'noc_admin'],
      badge: 'Live',
    },
    {
      label: 'Datacenters & Lokalen',
      route: '/infrastructure',
      roles: ['superadmin', 'noc_admin', 'security', 'client'],
    },
    {
      label: 'Companies',
      route: '/companies',
      roles: ['superadmin', 'noc_admin', 'security'],
    },
    {
      label: 'Clients & Gebruikers',
      route: '/users',
      roles: ['superadmin', 'noc_admin'],
    },
    {
      label: 'Mijn Profiel & Badge',
      route: '/profile',
      roles: ['superadmin', 'noc_admin', 'security', 'client', 'badgeowner'],
    },
  ];

  protected readonly visibleLinks = computed(() => {
    const role = this.auth.role();
    if (!role) return [];
    return this.allLinks.filter((item) => item.roles.includes(role));
  });

  protected readonly roleLabel = computed(() => {
    const role = this.auth.role();
    return role ? ROLE_LABELS[role] : '';
  });

  protected readonly userInitials = computed(() => {
    const u = this.auth.user();
    if (!u) return '?';
    return `${u.first_name.charAt(0)}${u.last_name.charAt(0)}`.toUpperCase();
  });
}
