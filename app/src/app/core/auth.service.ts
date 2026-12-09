import { Service, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ApiService, JWT_STORAGE_KEY } from './api.service';
import { ProfileResponse, User, UserRole } from './models';

/**
 * Beheert authenticatie en gebruikerssessie met Signals.
 * JWT-token wordt strikt in sessionStorage opgeslagen zodat sessies per tabblad gescheiden blijven.
 */
@Service()
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  private readonly _token = signal<string | null>(sessionStorage.getItem(JWT_STORAGE_KEY));
  private readonly _user = signal<User | null>(null);
  private readonly _initialized = signal(false);

  readonly token = this._token.asReadonly();
  readonly user = this._user.asReadonly();
  readonly initialized = this._initialized.asReadonly();

  readonly isAuthenticated = computed(() => Boolean(this._token() && this._user()));
  readonly role = computed<UserRole | null>(() => this._user()?.role ?? null);
  readonly fullName = computed(() => {
    const u = this._user();
    return u ? `${u.first_name} ${u.last_name}` : '';
  });

  private initPromise: Promise<void> | null = null;

  constructor() {
    this.api.registerUnauthorizedHandler(() => {
      this.clearSession();
      this.router.navigateByUrl('/login');
    });
  }

  /**
   * Herstelt de sessie vanuit sessionStorage bij het laden van de SPA (zonder harde refresh).
   */
  async ensureInitialized(): Promise<void> {
    if (this._initialized()) return;
    if (!this.initPromise) {
      this.initPromise = this.restoreSession().finally(() => {
        this._initialized.set(true);
        this.initPromise = null;
      });
    }
    await this.initPromise;
  }

  private async restoreSession(): Promise<void> {
    const storedToken = sessionStorage.getItem(JWT_STORAGE_KEY);
    if (!storedToken) {
      this._token.set(null);
      this._user.set(null);
      return;
    }

    this._token.set(storedToken);
    try {
      const profile = await this.api.get<ProfileResponse>('/auth/me');
      this._user.set(profile.user);
    } catch {
      this.clearSession();
    }
  }

  async login(email: string, password: string): Promise<User> {
    const response = await this.api.post<{ token: string; user: User }>(
      '/auth/login',
      { email, password },
      true
    );
    sessionStorage.setItem(JWT_STORAGE_KEY, response.token);
    this._token.set(response.token);
    this._user.set(response.user);
    this._initialized.set(true);
    return response.user;
  }

  async refreshCurrentUser(): Promise<ProfileResponse | null> {
    if (!this._token()) return null;
    try {
      const profile = await this.api.get<ProfileResponse>('/auth/me');
      this._user.set(profile.user);
      return profile;
    } catch {
      return null;
    }
  }

  updateLocalUser(user: User): void {
    this._user.set(user);
  }

  logout(): void {
    this.clearSession();
    this.router.navigateByUrl('/login');
  }

  hasRole(...roles: UserRole[]): boolean {
    const current = this._user()?.role;
    return current ? roles.includes(current) : false;
  }

  private clearSession(): void {
    sessionStorage.removeItem(JWT_STORAGE_KEY);
    this._token.set(null);
    this._user.set(null);
  }
}
