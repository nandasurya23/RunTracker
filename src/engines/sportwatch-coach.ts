/**
 * PACELINE Sportwatch Coach Engines (Phone-Only, Zero Fake Sensors):
 * 1) Pace Guardrail (Easy / Steady / Race Pace Band with sustained-deviation & cooldown anti-spam)
 * 2) Workout Goal Coach (Distance / Time Goal + Halfway Turnaround + Live Finish ETA + Final 200m Kick)
 */

export type PaceGuardrailZone = 'on_pace' | 'too_fast' | 'too_slow' | null;

export interface PaceGuardrailConfig {
  enabled: boolean;
  /** Fastest allowed pace in sec/km (smaller number, e.g. 360 = 06:00/km) */
  minPaceSecPerKm: number;
  /** Slowest allowed pace in sec/km (larger number, e.g. 420 = 07:00/km) */
  maxPaceSecPerKm: number;
}

export interface PaceGuardrailSnapshot {
  enabled: boolean;
  minPaceSecPerKm: number;
  maxPaceSecPerKm: number;
  zone: PaceGuardrailZone;
}

export const PACE_GUARDRAIL_PRESETS = Object.freeze({
  easy: { id: 'easy', label: 'Easy 6:15–7:15', minPaceSecPerKm: 375, maxPaceSecPerKm: 435 },
  steady: { id: 'steady', label: 'Steady 5:30–6:15', minPaceSecPerKm: 330, maxPaceSecPerKm: 375 },
  race: { id: 'race', label: 'Fast 4:45–5:15', minPaceSecPerKm: 285, maxPaceSecPerKm: 315 },
} as const);

export const DEFAULT_PACE_GUARDRAIL: Readonly<PaceGuardrailConfig> = Object.freeze({
  enabled: false,
  minPaceSecPerKm: 375,
  maxPaceSecPerKm: 435,
});

export function normalizePaceGuardrailConfig(
  partial: Partial<PaceGuardrailConfig> | null | undefined,
  base: Readonly<PaceGuardrailConfig> = DEFAULT_PACE_GUARDRAIL
): PaceGuardrailConfig {
  const rawMin = Number(partial?.minPaceSecPerKm);
  const rawMax = Number(partial?.maxPaceSecPerKm);
  let minP = Number.isFinite(rawMin)
    ? Math.max(180, Math.min(840, Math.round(rawMin)))
    : base.minPaceSecPerKm;
  let maxP = Number.isFinite(rawMax)
    ? Math.max(195, Math.min(900, Math.round(rawMax)))
    : base.maxPaceSecPerKm;
  if (minP > maxP) {
    const tmp = minP;
    minP = maxP;
    maxP = tmp;
  }
  if (maxP - minP < 15) {
    maxP = Math.min(900, minP + 15);
  }
  return {
    enabled: typeof partial?.enabled === 'boolean' ? partial.enabled : base.enabled,
    minPaceSecPerKm: minP,
    maxPaceSecPerKm: maxP,
  };
}

export function evaluatePaceGuardrailZone(
  cfg: PaceGuardrailConfig,
  currentPaceSecPerKm: number | null
): PaceGuardrailZone {
  if (
    !cfg.enabled ||
    typeof currentPaceSecPerKm !== 'number' ||
    !Number.isFinite(currentPaceSecPerKm) ||
    currentPaceSecPerKm <= 0
  ) {
    return null;
  }
  if (currentPaceSecPerKm < cfg.minPaceSecPerKm) return 'too_fast';
  if (currentPaceSecPerKm > cfg.maxPaceSecPerKm) return 'too_slow';
  return 'on_pace';
}

export const GUARDRAIL_WARMUP_MS = 30_000;
export const GUARDRAIL_SUSTAIN_MS = 12_000;
export const GUARDRAIL_COOLDOWN_MS = 45_000;

export class PaceGuardrailTracker {
  private outOfZoneSinceMs: number | null = null;
  private outOfZoneType: 'too_fast' | 'too_slow' | null = null;
  private lastAlertMs = -Infinity;

  reset(): void {
    this.outOfZoneSinceMs = null;
    this.outOfZoneType = null;
    this.lastAlertMs = -Infinity;
  }

  evaluate(
    cfg: PaceGuardrailConfig,
    movingTimeMs: number,
    currentPaceSecPerKm: number | null
  ): { zone: PaceGuardrailZone; alert: 'too_fast' | 'too_slow' | null } {
    const zone = evaluatePaceGuardrailZone(cfg, currentPaceSecPerKm);
    if (!cfg.enabled || zone === null || zone === 'on_pace') {
      this.outOfZoneSinceMs = null;
      this.outOfZoneType = null;
      return { zone, alert: null };
    }

    if (movingTimeMs < GUARDRAIL_WARMUP_MS) {
      return { zone, alert: null };
    }

    if (this.outOfZoneType !== zone || this.outOfZoneSinceMs === null) {
      this.outOfZoneType = zone;
      this.outOfZoneSinceMs = movingTimeMs;
      return { zone, alert: null };
    }

    const sustainedMs = movingTimeMs - this.outOfZoneSinceMs;
    const sinceLastAlertMs = movingTimeMs - this.lastAlertMs;
    if (sustainedMs >= GUARDRAIL_SUSTAIN_MS && sinceLastAlertMs >= GUARDRAIL_COOLDOWN_MS) {
      this.lastAlertMs = movingTimeMs;
      this.outOfZoneSinceMs = movingTimeMs;
      return { zone, alert: zone };
    }

    return { zone, alert: null };
  }
}

// === Goal Coach: Distance / Time Goal + Halfway Turnaround + Live Finish ETA + Final 200m Kick ===

export type WorkoutGoalType = 'none' | 'distance' | 'time';

export interface WorkoutGoalConfig {
  type: WorkoutGoalType;
  targetDistanceKm: number;
  targetDurationMin: number;
  halfwayAlert: boolean;
}

export interface WorkoutGoalSnapshot {
  type: WorkoutGoalType;
  targetDistanceMeters: number | null;
  targetDurationMs: number | null;
  progressPct: number;
  remainingMeters: number | null;
  remainingMs: number | null;
  estimatedFinishSec: number | null;
  halfwayReached: boolean;
  goalReached: boolean;
  label: string;
}

export type GoalMilestoneCue = 'HALFWAY_TURNAROUND' | 'FINAL_KICK' | 'GOAL_COMPLETED';

export const DEFAULT_WORKOUT_GOAL: Readonly<WorkoutGoalConfig> = Object.freeze({
  type: 'none',
  targetDistanceKm: 5,
  targetDurationMin: 30,
  halfwayAlert: true,
});

export function normalizeWorkoutGoalConfig(
  partial: Partial<WorkoutGoalConfig> | null | undefined,
  base: Readonly<WorkoutGoalConfig> = DEFAULT_WORKOUT_GOAL
): WorkoutGoalConfig {
  const type: WorkoutGoalType =
    partial?.type === 'distance' || partial?.type === 'time' || partial?.type === 'none'
      ? partial.type
      : base.type;
  const distRaw = Number(partial?.targetDistanceKm);
  const targetDistanceKm = Number.isFinite(distRaw)
    ? Math.max(0.5, Math.min(100, Math.round(distRaw * 10) / 10))
    : base.targetDistanceKm;
  const durRaw = Number(partial?.targetDurationMin);
  const targetDurationMin = Number.isFinite(durRaw)
    ? Math.max(5, Math.min(360, Math.round(durRaw)))
    : base.targetDurationMin;
  return {
    type,
    targetDistanceKm,
    targetDurationMin,
    halfwayAlert:
      typeof partial?.halfwayAlert === 'boolean' ? partial.halfwayAlert : base.halfwayAlert,
  };
}

/**
 * Estimates total finish time (seconds) for a distance goal using a smooth blend
 * of cumulative average pace (65%) and recent current pace (35%) once >= 250m is recorded.
 */
export function computeEstimatedFinishSec(
  targetDistanceMeters: number,
  movingDistanceMeters: number,
  movingTimeMs: number,
  currentPaceSecPerKm: number | null,
  avgPaceSecPerKm: number | null
): number | null {
  if (targetDistanceMeters <= 0 || movingDistanceMeters < 250 || movingTimeMs < 30_000) {
    return null;
  }
  const remainingMeters = Math.max(0, targetDistanceMeters - movingDistanceMeters);
  const elapsedSec = movingTimeMs / 1000;
  if (remainingMeters <= 0) return Math.round(elapsedSec);

  const hasAvg = typeof avgPaceSecPerKm === 'number' && Number.isFinite(avgPaceSecPerKm) && avgPaceSecPerKm > 0;
  const hasCur =
    typeof currentPaceSecPerKm === 'number' &&
    Number.isFinite(currentPaceSecPerKm) &&
    currentPaceSecPerKm > 0;
  if (!hasAvg && !hasCur) return null;

  const projectedPace =
    hasAvg && hasCur
      ? avgPaceSecPerKm * 0.65 + currentPaceSecPerKm * 0.35
      : hasAvg
        ? avgPaceSecPerKm!
        : currentPaceSecPerKm!;

  return Math.round(elapsedSec + (remainingMeters / 1000) * projectedPace);
}

export function computeWorkoutGoalSnapshot(
  cfg: WorkoutGoalConfig,
  movingTimeMs: number,
  movingDistanceMeters: number,
  currentPaceSecPerKm: number | null,
  avgPaceSecPerKm: number | null
): WorkoutGoalSnapshot | null {
  if (cfg.type === 'none') return null;

  if (cfg.type === 'distance') {
    const targetMeters = cfg.targetDistanceKm * 1000;
    const progressPct = Math.min(100, Math.max(0, (movingDistanceMeters / targetMeters) * 100));
    const remainingMeters = Math.max(0, targetMeters - movingDistanceMeters);
    const estimatedFinishSec = computeEstimatedFinishSec(
      targetMeters,
      movingDistanceMeters,
      movingTimeMs,
      currentPaceSecPerKm,
      avgPaceSecPerKm
    );
    return {
      type: 'distance',
      targetDistanceMeters: targetMeters,
      targetDurationMs: null,
      progressPct,
      remainingMeters,
      remainingMs: null,
      estimatedFinishSec,
      halfwayReached: movingDistanceMeters >= targetMeters * 0.5,
      goalReached: movingDistanceMeters >= targetMeters,
      label: `${cfg.targetDistanceKm} km`,
    };
  }

  const targetMs = cfg.targetDurationMin * 60_000;
  const progressPct = Math.min(100, Math.max(0, (movingTimeMs / targetMs) * 100));
  const remainingMs = Math.max(0, targetMs - movingTimeMs);
  return {
    type: 'time',
    targetDistanceMeters: null,
    targetDurationMs: targetMs,
    progressPct,
    remainingMeters: null,
    remainingMs,
    estimatedFinishSec: null,
    halfwayReached: movingTimeMs >= targetMs * 0.5,
    goalReached: movingTimeMs >= targetMs,
    label: `${cfg.targetDurationMin} min`,
  };
}

export class GoalCoachTracker {
  halfwayTriggered = false;
  finalKickTriggered = false;
  goalTriggered = false;

  reset(): void {
    this.halfwayTriggered = false;
    this.finalKickTriggered = false;
    this.goalTriggered = false;
  }

  evaluate(
    cfg: WorkoutGoalConfig,
    movingTimeMs: number,
    movingDistanceMeters: number,
    currentPaceSecPerKm: number | null,
    avgPaceSecPerKm: number | null
  ): { snapshot: WorkoutGoalSnapshot | null; cues: GoalMilestoneCue[] } {
    const snapshot = computeWorkoutGoalSnapshot(
      cfg,
      movingTimeMs,
      movingDistanceMeters,
      currentPaceSecPerKm,
      avgPaceSecPerKm
    );
    if (!snapshot) return { snapshot: null, cues: [] };

    const cues: GoalMilestoneCue[] = [];
    if (cfg.halfwayAlert && snapshot.halfwayReached && !this.halfwayTriggered && !snapshot.goalReached) {
      this.halfwayTriggered = true;
      cues.push('HALFWAY_TURNAROUND');
    }
    if (
      snapshot.type === 'distance' &&
      snapshot.targetDistanceMeters !== null &&
      snapshot.targetDistanceMeters >= 1000 &&
      snapshot.remainingMeters !== null &&
      snapshot.remainingMeters <= 200 &&
      snapshot.remainingMeters > 0 &&
      !this.finalKickTriggered
    ) {
      this.finalKickTriggered = true;
      cues.push('FINAL_KICK');
    }
    if (snapshot.goalReached && !this.goalTriggered) {
      this.goalTriggered = true;
      this.halfwayTriggered = true;
      this.finalKickTriggered = true;
      cues.push('GOAL_COMPLETED');
    }
    return { snapshot, cues };
  }
}
