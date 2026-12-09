import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { FormField, email, form, required, submit } from '@angular/forms/signals';
import { AuthService } from '../../core/auth.service';
import { ApiError } from '../../core/api.service';

interface DemoAccount {
  label: string;
  roleDesc: string;
  email: string;
  password: string;
}

/**
 * Loginpagina gebouwd met Angular 22 Signal Forms (zonder RxJS).
 * Slaat de ontvangen JWT op in sessionStorage via AuthService.
 */
@Component({
  selector: 'app-login',
  imports: [FormField],
  template: `
    <main class="login-page">
      <section class="login-card" aria-labelledby="login-heading">
        <div class="brand-row">
          <div class="brand-mark" aria-hidden="true">DC</div>
          <div>
            <h1 id="login-heading">DC-Gate Access Control</h1>
            <p class="subtitle">Toegangsbadgemanagement voor datacenters</p>
          </div>
        </div>

        @if (errorMessage()) {
          <div class="alert alert-error" role="alert">{{ errorMessage() }}</div>
        }

        <form (submit)="onSubmit($event)" novalidate class="login-form">
          <div class="field">
            <label for="login-email">E-mailadres</label>
            <input
              id="login-email"
              type="email"
              autocomplete="username"
              placeholder="naam@bedrijf.be"
              [formField]="loginForm.email"
            />
            @if (loginForm.email().touched() && loginForm.email().invalid()) {
              @for (err of loginForm.email().errors(); track err.kind) {
                <span class="field-error">{{ err.message }}</span>
              }
            }
          </div>

          <div class="field">
            <label for="login-password">Wachtwoord</label>
            <input
              id="login-password"
              type="password"
              autocomplete="current-password"
              placeholder="••••••••"
              [formField]="loginForm.password"
            />
            @if (loginForm.password().touched() && loginForm.password().invalid()) {
              @for (err of loginForm.password().errors(); track err.kind) {
                <span class="field-error">{{ err.message }}</span>
              }
            }
          </div>

          <button type="submit" class="btn btn-primary submit-btn" [disabled]="submitting()">
            {{ submitting() ? 'Aanmelden...' : 'Aanmelden' }}
          </button>
        </form>

        <div class="demo-box">
          <p class="demo-title">Demo-accounts (klik om in te vullen)</p>
          <div class="demo-list">
            @for (acc of demoAccounts; track acc.email) {
              <button type="button" class="demo-btn" (click)="fillDemo(acc)">
                <span class="demo-role">{{ acc.label }}</span>
                <span class="demo-email mono">{{ acc.email }}</span>
                <span class="demo-desc">{{ acc.roleDesc }}</span>
              </button>
            }
          </div>
        </div>
      </section>
    </main>
  `,
  styles: `
    .login-page {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      background-color: #070d19;
      background-image:
        radial-gradient(circle at 18% 20%, rgba(37, 99, 235, 0.28) 0%, transparent 45%),
        radial-gradient(circle at 82% 80%, rgba(2, 132, 199, 0.22) 0%, transparent 45%),
        linear-gradient(rgba(148, 163, 184, 0.06) 1px, transparent 1px),
        linear-gradient(90deg, rgba(148, 163, 184, 0.06) 1px, transparent 1px);
      background-size: 100% 100%, 100% 100%, 36px 36px, 36px 36px;
    }
    .login-card {
      width: 100%;
      max-width: 490px;
      background: var(--bg-surface);
      border-radius: 18px;
      padding: 32px;
      box-shadow: 0 28px 70px rgba(0, 0, 0, 0.45);
      animation: fade-up 0.28s ease-out;
    }
    .brand-row {
      display: flex;
      align-items: center;
      gap: 14px;
      margin-bottom: 24px;
    }
    .brand-mark {
      width: 46px;
      height: 46px;
      border-radius: 11px;
      background: var(--accent);
      color: #ffffff;
      display: grid;
      place-items: center;
      font-weight: 800;
      font-size: 1.05rem;
      letter-spacing: 0.04em;
    }
    h1 {
      margin: 0;
      font-size: 1.35rem;
      color: var(--text-primary);
    }
    .subtitle {
      margin: 2px 0 0;
      font-size: 0.86rem;
      color: var(--text-secondary);
    }
    .login-form {
      display: flex;
      flex-direction: column;
      gap: 15px;
    }
    .submit-btn {
      width: 100%;
      padding: 10px 16px;
      margin-top: 4px;
      font-size: 0.94rem;
    }
    .demo-box {
      margin-top: 24px;
      padding-top: 18px;
      border-top: 1px solid var(--border);
    }
    .demo-title {
      margin: 0 0 10px;
      font-size: 0.78rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted);
    }
    .demo-list {
      display: grid;
      gap: 8px;
    }
    .demo-btn {
      display: grid;
      grid-template-columns: 95px 1fr;
      grid-template-rows: auto auto;
      column-gap: 10px;
      text-align: left;
      padding: 8px 10px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--bg-subtle);
      cursor: pointer;
      transition: border-color 0.15s ease, background 0.15s ease;
    }
    .demo-btn:hover {
      border-color: var(--accent);
      background: #eff6ff;
    }
    .demo-role {
      font-weight: 700;
      font-size: 0.82rem;
      color: var(--accent);
      grid-row: span 2;
      align-self: center;
    }
    .demo-email {
      font-size: 0.8rem;
      color: var(--text-primary);
    }
    .demo-desc {
      font-size: 0.75rem;
      color: var(--text-secondary);
    }
  `,
})
export class LoginComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly credentials = signal({ email: '', password: '' });
  protected readonly loginForm = form(this.credentials, (path) => {
    required(path.email, { message: 'E-mailadres is verplicht.' });
    email(path.email, { message: 'Voer een geldig e-mailadres in.' });
    required(path.password, { message: 'Wachtwoord is verplicht.' });
  });

  protected readonly submitting = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly demoAccounts: DemoAccount[] = [
    {
      label: 'Superadmin',
      roleDesc: 'God mode: volledige toegang tot alles',
      email: 'superadmin@datacenter.be',
      password: 'SuperAdmin123!',
    },
    {
      label: 'NOC Admin',
      roleDesc: 'Beheert clients en badgeowners',
      email: 'noc@datacenter.be',
      password: 'NocAdmin123!',
    },
    {
      label: 'Security',
      roleDesc: 'Raadpleegt badgeowners, status en scannerlogs',
      email: 'security@datacenter.be',
      password: 'Security123!',
    },
    {
      label: 'Client',
      roleDesc: 'NordCloud NV: maakt langdurige/tijdelijke badgeowners aan',
      email: 'client@nordcloud.be',
      password: 'Client123!',
    },
    {
      label: 'Badgeowner',
      roleDesc: 'Past eigen persoonsgegevens aan & bekijkt eigen lokalen',
      email: 'jan.peeters@nordcloud.be',
      password: 'Badge123!',
    },
  ];

  fillDemo(account: DemoAccount): void {
    this.credentials.set({ email: account.email, password: account.password });
    this.errorMessage.set(null);
  }

  async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    this.errorMessage.set(null);

    await submit(this.loginForm, async () => {
      this.submitting.set(true);
      try {
        const { email: emailVal, password } = this.credentials();
        const user = await this.auth.login(emailVal.trim(), password);
        const target = user.role === 'badgeowner' ? '/profile' : '/dashboard';
        await this.router.navigateByUrl(target);
      } catch (err) {
        this.errorMessage.set(
          err instanceof ApiError ? err.message : 'Kan geen verbinding maken met de API.'
        );
      } finally {
        this.submitting.set(false);
      }
    });
  }
}
