import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { FormField, email, form, required, submit } from '@angular/forms/signals';
import { AuthService } from '../../core/auth.service';
import { ApiError } from '../../core/api.service';
import { ThemeService } from '../../core/theme.service';

/**
 * Loginpagina gebouwd met Angular 22 Signal Forms (zonder RxJS).
 * Slaat de ontvangen JWT op in sessionStorage via AuthService.
 */
@Component({
  selector: 'app-login',
  imports: [FormField],
  template: `
    <main class="login-page">
      <button
        type="button"
        class="btn btn-sm theme-corner-btn"
        [attr.aria-pressed]="theme.isDark()"
        [title]="theme.isDark() ? 'Schakel naar licht winterthema' : 'Schakel naar donker nachtthema'"
        (click)="theme.toggle()"
      >
        @if (theme.isDark()) {
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="M12 2v20M2 12h20M4.93 4.93l14.14 14.14M19.07 4.93 4.93 19.07" />
          </svg>
          <span>Winterdag</span>
        } @else {
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
          </svg>
          <span>Winternacht</span>
        }
      </button>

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
      </section>
    </main>
  `,
  styles: `
    .login-page {
      position: relative;
      z-index: 1;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      background: transparent;
    }
    .theme-corner-btn {
      position: fixed;
      top: 18px;
      right: 20px;
      z-index: 10;
      backdrop-filter: blur(8px);
    }
    .login-card {
      position: relative;
      overflow: visible;
      width: 100%;
      max-width: 440px;
      background: var(--bg-surface);
      backdrop-filter: blur(8px);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 40px 32px 34px;
      box-shadow: var(--shadow-md);
      animation: fade-up 0.28s ease-out;
    }
    .brand-row {
      display: flex;
      align-items: center;
      gap: 14px;
      margin-bottom: 26px;
    }
    .brand-mark {
      width: 46px;
      height: 46px;
      border-radius: 11px;
      background: linear-gradient(135deg, #2563eb, #0284c7);
      color: #ffffff;
      display: grid;
      place-items: center;
      font-weight: 800;
      font-size: 1.05rem;
      letter-spacing: 0.04em;
      box-shadow: 0 4px 14px rgba(37, 99, 235, 0.35);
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
      gap: 16px;
    }
    .submit-btn {
      width: 100%;
      padding: 11px 16px;
      margin-top: 6px;
      font-size: 0.94rem;
    }
  `,
})
export class LoginComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly theme = inject(ThemeService);

  protected readonly credentials = signal({ email: '', password: '' });
  protected readonly loginForm = form(this.credentials, (path) => {
    required(path.email, { message: 'E-mailadres is verplicht.' });
    email(path.email, { message: 'Voer een geldig e-mailadres in.' });
    required(path.password, { message: 'Wachtwoord is verplicht.' });
  });

  protected readonly submitting = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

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
