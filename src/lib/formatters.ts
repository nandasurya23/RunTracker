import { ACTIVITY_MODES, formatDurationCompact } from '@/engines/interval-guide';
import { buildGpxXml, type CompletedActivity } from '@/engines/storage-manager';
import {
  formatPaceShort,
  type EffortRating,
  type RunWalkConfig,
} from '@/engines/workout-manager';

export { formatPaceShort };

export function formatDuration(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '00:00';
  const totalSec = Math.floor(ms / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDistanceKm(meters: number | null | undefined): string {
  if (typeof meters !== 'number' || !Number.isFinite(meters) || meters < 0) return '0.00';
  return (meters / 1000).toFixed(2);
}

export function formatSpeedKmh(speedKmh: number | null | undefined): string {
  if (typeof speedKmh !== 'number' || !Number.isFinite(speedKmh) || speedKmh <= 0) return '--';
  return speedKmh.toFixed(1);
}

export function formatPaceStabilized(
  secPerKm: number | null | undefined,
  stepSec = 5
): string {
  if (typeof secPerKm !== 'number' || !Number.isFinite(secPerKm) || secPerKm <= 0) {
    return formatPaceShort(null);
  }
  const rounded = stepSec > 1 ? Math.round(secPerKm / stepSec) * stepSec : Math.round(secPerKm);
  return formatPaceShort(rounded);
}

export function formatDateTime(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '-';
  try {
    return new Intl.DateTimeFormat('en-US', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

export function formatTimeOnly(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '-';
  try {
    return new Intl.DateTimeFormat('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleTimeString();
  }
}

export function getModeLabel(mode: string | null | undefined): string {
  if (mode === ACTIVITY_MODES.WALK) return 'WALK';
  if (mode === ACTIVITY_MODES.RUN_WALK) return 'RUN-WALK';
  if (mode === ACTIVITY_MODES.INTERVAL) return 'INTERVAL';
  if (mode === ACTIVITY_MODES.TEMPO) return 'TEMPO';
  return 'RUN';
}

export function getEffortLabel(rating: EffortRating | string | null | undefined): string {
  if (rating === 'easy') return 'Easy';
  if (rating === 'moderate') return 'Moderate';
  if (rating === 'hard') return 'Hard';
  return '';
}

export function buildRunWalkSummaryText(rwCfg: RunWalkConfig): string {
  const roundsText = rwCfg.targetRounds > 0 ? `${rwCfg.targetRounds} Rounds` : 'Open Rounds';
  const startTag = rwCfg.startWith === 'walk' ? 'Walk first • ' : '';
  return `${startTag}Run ${formatDurationCompact(rwCfg.runDurationSec)} • Walk ${formatDurationCompact(rwCfg.walkDurationSec)} • Cool Down ${formatDurationCompact(rwCfg.cooldownDurationSec)} • ${roundsText}`;
}

export function downloadGpxFile(activity: CompletedActivity): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const xml = buildGpxXml(activity);
  const blob = new Blob([xml], { type: 'application/gpx+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const stamp = new Date(activity.startedAtMs || Date.now())
    .toISOString()
    .replace(/[:.]/g, '-')
    .slice(0, 19);
  const a = document.createElement('a');
  a.href = url;
  a.download = `paceline-${stamp}.gpx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
