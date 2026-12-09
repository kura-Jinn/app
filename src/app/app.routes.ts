import { Routes } from '@angular/router';
import { authGuard, roleGuard } from './core/auth.guard';
import { ShellComponent } from './layout/shell.component';

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () =>
      import('./features/login/login.component').then((m) => m.LoginComponent),
  },
  {
    path: '',
    component: ShellComponent,
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        canActivate: [roleGuard('superadmin', 'noc_admin', 'security', 'client')],
        loadComponent: () =>
          import('./features/dashboard/dashboard.component').then((m) => m.DashboardComponent),
      },
      {
        path: 'badgeowners',
        canActivate: [roleGuard('superadmin', 'noc_admin', 'security', 'client')],
        loadComponent: () =>
          import('./features/badgeowners/badgeowners.component').then(
            (m) => m.BadgeownersComponent
          ),
      },
      {
        path: 'scanner',
        canActivate: [roleGuard('superadmin', 'security', 'noc_admin')],
        loadComponent: () =>
          import('./features/scanner/scanner.component').then((m) => m.ScannerComponent),
      },
      {
        path: 'visits',
        canActivate: [roleGuard('superadmin', 'security', 'noc_admin')],
        loadComponent: () =>
          import('./features/visits/visits.component').then((m) => m.VisitsComponent),
      },
      {
        path: 'infrastructure',
        canActivate: [roleGuard('superadmin', 'noc_admin', 'security', 'client')],
        loadComponent: () =>
          import('./features/infrastructure/infrastructure.component').then(
            (m) => m.InfrastructureComponent
          ),
      },
      {
        path: 'companies',
        canActivate: [roleGuard('superadmin', 'noc_admin', 'security')],
        loadComponent: () =>
          import('./features/companies/companies.component').then((m) => m.CompaniesComponent),
      },
      {
        path: 'users',
        canActivate: [roleGuard('superadmin', 'noc_admin')],
        loadComponent: () =>
          import('./features/users/users.component').then((m) => m.UsersComponent),
      },
      {
        path: 'profile',
        loadComponent: () =>
          import('./features/profile/profile.component').then((m) => m.ProfileComponent),
      },
      {
        path: 'logbook',
        canActivate: [roleGuard('badgeowner')],
        loadComponent: () =>
          import('./features/logbook/logbook.component').then((m) => m.LogbookComponent),
      },
    ],
  },
  { path: '**', redirectTo: 'dashboard' },
];
