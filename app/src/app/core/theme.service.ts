import { Service, computed, effect, signal } from '@angular/core';

export type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'dc_theme';

/**
 * Beheert het lichte en donkere thema met Angular 22 Signals (zonder RxJS).
 * Slaat de keuze op in sessionStorage en past direct [data-theme] op <html> aan.
 */
@Service()
export class ThemeService {
  private readonly _theme = signal<ThemeMode>(this.readInitialTheme());

  readonly theme = this._theme.asReadonly();
  readonly isDark = computed(() => this._theme() === 'dark');

  constructor() {
    effect(() => {
      const mode = this._theme();
      document.documentElement.dataset['theme'] = mode;
      sessionStorage.setItem(THEME_STORAGE_KEY, mode);
    });
  }

  setTheme(mode: ThemeMode): void {
    this._theme.set(mode);
  }

  toggle(): void {
    this._theme.update((curr) => (curr === 'dark' ? 'light' : 'dark'));
  }

  private readInitialTheme(): ThemeMode {
    const saved = sessionStorage.getItem(THEME_STORAGE_KEY);
    return saved === 'dark' ? 'dark' : 'light';
  }
}
