import type { CustomWorkoutStep } from '@/engines/structured-guide';

export interface SavedCustomWorkout {
  id: string;
  name: string;
  steps: CustomWorkoutStep[];
  createdAtMs: number;
}

const STORAGE_KEY = 'paceline_saved_workouts_v1';
const MAX_SAVED_WORKOUTS = 20;

export function isValidWorkoutStep(s: unknown): s is CustomWorkoutStep {
  if (!s || typeof s !== 'object') return false;
  const step = s as Partial<CustomWorkoutStep>;
  const validPhase =
    step.phase === 'warmup' ||
    step.phase === 'work' ||
    step.phase === 'recovery' ||
    step.phase === 'tempo' ||
    step.phase === 'cooldown';
  const hasDur =
    typeof step.durationSec === 'number' && Number.isFinite(step.durationSec) && step.durationSec >= 0;
  const hasDist =
    step.distanceTargetMeters === undefined ||
    (typeof step.distanceTargetMeters === 'number' &&
      Number.isFinite(step.distanceTargetMeters) &&
      step.distanceTargetMeters >= 0);
  const hasPositiveTarget =
    (typeof step.durationSec === 'number' && step.durationSec > 0) ||
    (typeof step.distanceTargetMeters === 'number' && step.distanceTargetMeters > 0);
  return validPhase && hasDur && hasDist && hasPositiveTarget;
}

export function loadSavedCustomWorkouts(): SavedCustomWorkout[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (w): w is SavedCustomWorkout =>
        Boolean(
          w &&
            typeof w === 'object' &&
            typeof w.id === 'string' &&
            typeof w.name === 'string' &&
            w.name.trim().length > 0 &&
            Array.isArray(w.steps) &&
            w.steps.length > 0 &&
            w.steps.every(isValidWorkoutStep)
        )
    );
  } catch {
    return [];
  }
}

export function saveCustomWorkoutsList(list: ReadonlyArray<SavedCustomWorkout>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, MAX_SAVED_WORKOUTS)));
  } catch {
    // ignore quota errors
  }
}

export function saveCustomWorkout(
  name: string,
  steps: ReadonlyArray<CustomWorkoutStep>
): SavedCustomWorkout[] {
  const cleanName = name.trim().slice(0, 48);
  const validSteps = steps.filter(isValidWorkoutStep).map((s) => ({ ...s }));
  const existing = loadSavedCustomWorkouts();
  if (!cleanName || validSteps.length === 0) return existing;
  const item: SavedCustomWorkout = {
    id: `wk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    steps: validSteps,
    createdAtMs: Date.now(),
  };
  const next = [item, ...existing].slice(0, MAX_SAVED_WORKOUTS);
  saveCustomWorkoutsList(next);
  return next;
}

export function deleteCustomWorkout(id: string): SavedCustomWorkout[] {
  const next = loadSavedCustomWorkouts().filter((w) => w.id !== id);
  saveCustomWorkoutsList(next);
  return next;
}
