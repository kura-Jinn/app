import { Service } from '@angular/core';

const isLocalAngularDev =
  typeof window !== 'undefined' && window.location.port === '4200';

export const API_BASE_URL = isLocalAngularDev
  ? 'http://localhost:3000/api'
  : `${typeof window !== 'undefined' ? window.location.origin : ''}/api`;

export const WS_BASE_URL = isLocalAngularDev
  ? 'ws://localhost:3000/ws'
  : typeof window !== 'undefined'
    ? `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws`
    : 'ws://localhost:3000/ws';

export const JWT_STORAGE_KEY = 'dc_badge_jwt';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * Pure fetch-gebaseerde HTTP-client zonder RxJS.
 * Leest het JWT-token rechtstreeks uit sessionStorage.
 */
@Service()
export class ApiService {
  private unauthorizedHandler: (() => void) | null = null;

  registerUnauthorizedHandler(handler: () => void): void {
    this.unauthorizedHandler = handler;
  }

  async request<T>(
    path: string,
    options: {
      method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
      body?: unknown;
      skipAuth?: boolean;
    } = {}
  ): Promise<T> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };

    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    if (!options.skipAuth) {
      // JWT wordt bewust opgeslagen in sessionStorage (niet localStorage)
      const token = sessionStorage.getItem(JWT_STORAGE_KEY);
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
    }

    const response = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    if (response.status === 401 && !options.skipAuth) {
      this.unauthorizedHandler?.();
    }

    if (response.status === 204) {
      return undefined as T;
    }

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message =
        typeof data?.error === 'string'
          ? data.error
          : `Aanvraag mislukt (HTTP ${response.status}).`;
      throw new ApiError(response.status, message);
    }

    return data as T;
  }

  get<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: 'GET' });
  }

  post<T>(path: string, body: unknown, skipAuth = false): Promise<T> {
    return this.request<T>(path, { method: 'POST', body, skipAuth });
  }

  put<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>(path, { method: 'PUT', body });
  }

  patch<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>(path, { method: 'PATCH', body });
  }

  delete(path: string): Promise<void> {
    return this.request<void>(path, { method: 'DELETE' });
  }
}
