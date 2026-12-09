import { EffectiveBadgeStatus } from './models';

/**
 * Zet een aantal seconden om naar leesbare tekst, bv. 4325 -> "1u 12m 5s".
 */
export function formatDuration(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const seconds = sec % 60;
  if (hours > 0) return `${hours}u ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

/**
 * Nederlandse benaming voor een berekende badge-status.
 */
export function badgeStatusLabel(status: EffectiveBadgeStatus): string {
  const labels: Record<EffectiveBadgeStatus, string> = {
    active: 'Actief',
    suspended: 'Geschorst',
    revoked: 'Ingetrokken',
    expired: 'Verlopen',
    scheduled: 'Gepland',
    unknown: 'Onbekend',
  };
  return labels[status];
}

/**
 * Geeft de juiste CSS-kleurklasse terug voor een badge-statuspill.
 */
export function badgeStatusPill(status: EffectiveBadgeStatus): string {
  switch (status) {
    case 'active':
      return 'pill-ok';
    case 'scheduled':
      return 'pill-info';
    case 'suspended':
      return 'pill-warn';
    default:
      return 'pill-danger';
  }
}

/**
 * Haalt tot 2 initialen uit een volledige naam, bv. "Jan Peeters" -> "JP".
 */
export function getInitials(fullName: string): string {
  return fullName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}
