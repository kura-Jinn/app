import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';
import { UserRole } from './models';

/**
 * Beveiligt routes tegen niet-aangemelde bezoekers (Promise-based, geen RxJS).
 */
export const authGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  await auth.ensureInitialized();
  if (auth.isAuthenticated()) {
    return true;
  }
  return router.createUrlTree(['/login']);
};

/**
 * Beperkt routes tot specifieke rollen.
 */
export function roleGuard(...allowedRoles: UserRole[]): CanActivateFn {
  return async () => {
    const auth = inject(AuthService);
    const router = inject(Router);

    await auth.ensureInitialized();
    if (!auth.isAuthenticated()) {
      return router.createUrlTree(['/login']);
    }
    if (auth.hasRole(...allowedRoles)) {
      return true;
    }
    return router.createUrlTree([auth.role() === 'badgeowner' ? '/profile' : '/dashboard']);
  };
}
