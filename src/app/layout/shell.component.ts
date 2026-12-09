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
 * Hoofdshell met rolgebaseerde navigatie en live WebSocket-verbindingsindicator.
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
            <div class="brand-sub">Access Control</div>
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
                <span class="nav-tag">{{ item.badge }}</span>
              }
            </a>
          }
        </nav>

        <div class="sidebar-footer">
          <div class="user-card">
            <div class="user-name">{{ auth.fullName() }}</div>
            <div class="user-meta">
              <span class="role-badge">{{ roleLabel() }}</span>
              @if (auth.user()?.company_name) {
                <span class="company-tag">{{ auth.user()?.company_name }}</span>
              }
            </div>
          </div>
          <button type="button" class="logout-btn" (click)="auth.logout()">
            Afmelden
          </button>
        </div>
      </aside>

      <div class="main-area">
        <header class="topbar">
          <div class="topbar-left">
            <span class="session-hint">Sessie: JWT in <code class="mono">sessionStorage</code></span>
          </div>
          <div class="topbar-right">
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
                  Live WebSocket actief
                }
                @case ('connecting') {
                  Verbinden met server...
                }
                @default {
                  Offline (fallback polling)
                }
              }
            </span>
          </div>
        </header>

        <main class="content">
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
      grid-template-columns: 256px 1fr;
      min-height: 100vh;
    }
    .sidebar {
      background: var(--bg-sidebar);
      color: var(--text-on-dark);
      display: flex;
      flex-direction: column;
      padding: 20px 14px;
      border-right: 1px solid #1e293b;
    }
    .sidebar-brand {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 4px 10px 22px;
      border-bottom: 1px solid rgba(148, 163, 184, 0.16);
      margin-bottom: 16px;
    }
    .brand-badge {
      width: 38px;
      height: 38px;
      border-radius: 9px;
      background: var(--accent);
      display: grid;
      place-items: center;
      font-weight: 800;
      letter-spacing: 0.04em;
    }
    .brand-name {
      font-weight: 700;
      font-size: 1.05rem;
    }
    .brand-sub {
      font-size: 0.74rem;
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
      border-radius: 8px;
      color: #cbd5e1;
      text-decoration: none;
      font-weight: 500;
      transition: background 0.15s ease, color 0.15s ease;
    }
    .nav-link:hover {
      background: var(--bg-sidebar-hover);
      color: #ffffff;
    }
    .nav-link-active {
      background: var(--bg-sidebar-active);
      color: #ffffff;
      font-weight: 600;
    }
    .nav-tag {
      font-size: 0.68rem;
      text-transform: uppercase;
      padding: 2px 6px;
      border-radius: 4px;
      background: rgba(148, 163, 184, 0.2);
      color: #e2e8f0;
    }
    .sidebar-footer {
      padding-top: 16px;
      border-top: 1px solid rgba(148, 163, 184, 0.16);
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .user-card {
      padding: 10px 12px;
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.05);
    }
    .user-name {
      font-weight: 600;
      font-size: 0.9rem;
    }
    .user-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 6px;
    }
    .role-badge {
      font-size: 0.72rem;
      font-weight: 600;
      padding: 2px 7px;
      border-radius: 999px;
      background: #1d4ed8;
      color: #ffffff;
    }
    .company-tag {
      font-size: 0.72rem;
      color: var(--text-on-dark-muted);
      align-self: center;
    }
    .logout-btn {
      width: 100%;
      padding: 9px 12px;
      border-radius: 8px;
      border: 1px solid rgba(148, 163, 184, 0.3);
      background: transparent;
      color: #e2e8f0;
      font-weight: 600;
      cursor: pointer;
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
      height: 54px;
      background: var(--bg-surface);
      border-bottom: 1px solid var(--border);
      padding: 0 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .session-hint {
      font-size: 0.8rem;
      color: var(--text-muted);
    }
    .ws-indicator {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      font-size: 0.8rem;
      font-weight: 600;
      padding: 4px 11px;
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
      border-radius: 9px;
      font-size: 0.86rem;
      font-weight: 500;
      box-shadow: var(--shadow-md);
      border: 1px solid transparent;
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
}
