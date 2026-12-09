import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ThemeService } from './core/theme.service';
import { SeasonalBackdropComponent } from './layout/seasonal-backdrop.component';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, SeasonalBackdropComponent],
  template: `
    <app-seasonal-backdrop />
    <router-outlet />
  `,
})
export class App {
  // Initialiseert het gekozen thema (licht/donker) direct bij opstart
  protected readonly theme = inject(ThemeService);
}
