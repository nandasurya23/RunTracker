import type { SavedActivityRecord } from '@/engines/workout-manager';

export interface PacelineBackupPayload {
  app: 'PACELINE';
  schemaVersion: number;
  exportedAtIso: string;
  activities: SavedActivityRecord[];
}

export interface BackupParseResult {
  ok: boolean;
  activities?: SavedActivityRecord[];
  error?: string;
}

const MAX_BACKUP_BYTES = 15 * 1024 * 1024;

export function buildBackupJson(activities: ReadonlyArray<SavedActivityRecord>): string {
  const payload: PacelineBackupPayload = {
    app: 'PACELINE',
    schemaVersion: 2,
    exportedAtIso: new Date().toISOString(),
    activities: [...activities],
  };
  return JSON.stringify(payload, null, 2);
}

export function downloadBackupJson(activities: ReadonlyArray<SavedActivityRecord>): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const json = buildBackupJson(activities);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const dateStr = new Date().toISOString().slice(0, 10);
  const a = document.createElement('a');
  a.href = url;
  a.download = `paceline-backup-${dateStr}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function isValidSegment(seg: unknown): boolean {
  if (!seg || typeof seg !== 'object') return false;
  const s = seg as { points?: unknown };
  if (!Array.isArray(s.points)) return false;
  for (const pt of s.points) {
    if (!pt || typeof pt !== 'object') return false;
    const p = pt as { lat?: unknown; lng?: unknown };
    if (
      typeof p.lat !== 'number' ||
      !Number.isFinite(p.lat) ||
      p.lat < -90 ||
      p.lat > 90 ||
      typeof p.lng !== 'number' ||
      !Number.isFinite(p.lng) ||
      p.lng < -180 ||
      p.lng > 180
    ) {
      return false;
    }
  }
  return true;
}

function isValidActivityRecord(item: unknown): item is SavedActivityRecord {
  if (!item || typeof item !== 'object') return false;
  const a = item as Partial<SavedActivityRecord>;
  if (
    typeof a.id !== 'string' ||
    a.id.trim().length === 0 ||
    a.id.length > 128 ||
    typeof a.distanceMeters !== 'number' ||
    !Number.isFinite(a.distanceMeters) ||
    a.distanceMeters < 0 ||
    typeof a.movingTimeMs !== 'number' ||
    !Number.isFinite(a.movingTimeMs) ||
    a.movingTimeMs < 0 ||
    !Array.isArray(a.segments)
  ) {
    return false;
  }
  if (a.elapsedTimeMs !== undefined && (!Number.isFinite(a.elapsedTimeMs) || a.elapsedTimeMs < 0)) {
    return false;
  }
  if (a.startedAtMs !== undefined && a.startedAtMs !== null && !Number.isFinite(a.startedAtMs)) {
    return false;
  }
  if (a.laps !== undefined && !Array.isArray(a.laps)) {
    return false;
  }
  if (!a.segments.every(isValidSegment)) {
    return false;
  }
  return true;
}

export function parseAndValidateBackupJson(rawText: string): BackupParseResult {
  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    return { ok: false, error: 'Backup file is empty.' };
  }
  if (rawText.length > MAX_BACKUP_BYTES) {
    return { ok: false, error: 'Backup file is too large (max 15 MB).' };
  }
  try {
    const parsed = JSON.parse(rawText) as Partial<PacelineBackupPayload>;
    if (!parsed || typeof parsed !== 'object' || parsed.app !== 'PACELINE') {
      return { ok: false, error: 'Invalid backup file: not a PACELINE backup.' };
    }
    if (!Array.isArray(parsed.activities)) {
      return { ok: false, error: 'Invalid backup file: missing activities list.' };
    }
    const valid = parsed.activities.filter(isValidActivityRecord);
    return { ok: true, activities: valid };
  } catch {
    return { ok: false, error: 'Could not parse JSON backup file.' };
  }
}
