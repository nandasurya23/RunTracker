import type { PreferencesPatch, SavedActivityRecord } from '@/engines/workout-manager';
import type { ShoeRecord } from '@/lib/shoe-tracker';
import type { SavedCustomRoute } from '@/lib/route-builder-codec';
import { isValidWorkoutStep, type SavedCustomWorkout } from '@/lib/custom-workouts';
import type { UserTrainingPlanConfig } from '@/lib/training-plan';

export interface PacelineBackupPayload {
  app: 'PACELINE';
  schemaVersion: number;
  exportedAtIso: string;
  activities: SavedActivityRecord[];
  shoes?: ShoeRecord[];
  customRoutes?: SavedCustomRoute[];
  savedWorkouts?: SavedCustomWorkout[];
  trainingPlan?: UserTrainingPlanConfig;
  preferences?: Partial<PreferencesPatch>;
}

export interface BackupParseResult {
  ok: boolean;
  activities?: SavedActivityRecord[];
  shoes?: ShoeRecord[];
  customRoutes?: SavedCustomRoute[];
  savedWorkouts?: SavedCustomWorkout[];
  trainingPlan?: UserTrainingPlanConfig;
  preferences?: Partial<PreferencesPatch>;
  skippedCount?: number;
  error?: string;
}

export const MAX_BACKUP_BYTES = 15 * 1024 * 1024;

export function buildBackupJson(
  activities: ReadonlyArray<SavedActivityRecord>,
  extras?: {
    shoes?: ReadonlyArray<ShoeRecord>;
    customRoutes?: ReadonlyArray<SavedCustomRoute>;
    savedWorkouts?: ReadonlyArray<SavedCustomWorkout>;
    trainingPlan?: UserTrainingPlanConfig | null;
    preferences?: Partial<PreferencesPatch> | null;
  }
): string {
  const payload: PacelineBackupPayload = {
    app: 'PACELINE',
    schemaVersion: 2,
    exportedAtIso: new Date().toISOString(),
    activities: [...activities],
    ...(extras?.shoes && extras.shoes.length > 0 ? { shoes: [...extras.shoes] } : {}),
    ...(extras?.customRoutes && extras.customRoutes.length > 0
      ? { customRoutes: [...extras.customRoutes] }
      : {}),
    ...(extras?.savedWorkouts && extras.savedWorkouts.length > 0
      ? { savedWorkouts: [...extras.savedWorkouts] }
      : {}),
    ...(extras?.trainingPlan && extras.trainingPlan.planId !== 'none'
      ? { trainingPlan: extras.trainingPlan }
      : {}),
    ...(extras?.preferences ? { preferences: extras.preferences } : {}),
  };
  return JSON.stringify(payload, null, 2);
}

export function downloadBackupJson(
  activities: ReadonlyArray<SavedActivityRecord>,
  extras?: {
    shoes?: ReadonlyArray<ShoeRecord>;
    customRoutes?: ReadonlyArray<SavedCustomRoute>;
    savedWorkouts?: ReadonlyArray<SavedCustomWorkout>;
    trainingPlan?: UserTrainingPlanConfig | null;
    preferences?: Partial<PreferencesPatch> | null;
  }
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const json = buildBackupJson(activities, extras);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const dateStr = new Date().toISOString().slice(0, 10);
  const a = document.createElement('a');
  a.href = url;
  a.download = `paceline-backup-${dateStr}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 60000);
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
    const skippedCount = parsed.activities.length - valid.length;
    const shoes = Array.isArray(parsed.shoes)
      ? parsed.shoes.filter(
          (s): s is ShoeRecord =>
            Boolean(s && typeof s === 'object' && typeof s.id === 'string' && typeof s.name === 'string')
        )
      : undefined;
    const customRoutes = Array.isArray(parsed.customRoutes)
      ? parsed.customRoutes.filter(
          (r): r is SavedCustomRoute =>
            Boolean(
              r &&
                typeof r === 'object' &&
                typeof r.id === 'string' &&
                typeof r.name === 'string' &&
                Array.isArray(r.points) &&
                r.points.length >= 2
            )
        )
      : undefined;
    const rawPlan = parsed.trainingPlan;
    const trainingPlan: UserTrainingPlanConfig | undefined =
      rawPlan &&
      typeof rawPlan === 'object' &&
      (rawPlan.planId === 'beginner_5k' ||
        rawPlan.planId === 'build_5k' ||
        rawPlan.planId === 'build_10k')
        ? {
            planId: rawPlan.planId,
            daysPerWeek: rawPlan.daysPerWeek === 4 ? 4 : 3,
            startedAtMs:
              typeof rawPlan.startedAtMs === 'number' && Number.isFinite(rawPlan.startedAtMs)
                ? rawPlan.startedAtMs
                : Date.now(),
          }
        : undefined;
    const savedWorkouts = Array.isArray(parsed.savedWorkouts)
      ? parsed.savedWorkouts.filter(
          (w): w is SavedCustomWorkout =>
            Boolean(
              w &&
                typeof w === 'object' &&
                typeof w.id === 'string' &&
                typeof w.name === 'string' &&
                Array.isArray(w.steps) &&
                w.steps.length > 0 &&
                w.steps.every(isValidWorkoutStep)
            )
        )
      : undefined;
    const preferences =
      parsed.preferences && typeof parsed.preferences === 'object' && !Array.isArray(parsed.preferences)
        ? (parsed.preferences as Partial<PreferencesPatch>)
        : undefined;
    return {
      ok: true,
      activities: valid,
      skippedCount,
      ...(shoes && shoes.length > 0 ? { shoes } : {}),
      ...(customRoutes && customRoutes.length > 0 ? { customRoutes } : {}),
      ...(savedWorkouts && savedWorkouts.length > 0 ? { savedWorkouts } : {}),
      ...(trainingPlan ? { trainingPlan } : {}),
      ...(preferences ? { preferences } : {}),
    };
  } catch {
    return { ok: false, error: 'Could not parse JSON backup file.' };
  }
}
