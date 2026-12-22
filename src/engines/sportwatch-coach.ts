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
  relaxed: { id: 'relaxed', label: 'Relaxed 7:00–8:30', minPaceSecPerKm: 420, maxPaceSecPerKm: 510 },
  easy: { id: 'easy', label: 'Easy 6:30–7:45', minPaceSecPerKm: 390, maxPaceSecPerKm: 465 },
  steady: { id: 'steady', label: 'Steady 5:30–6:30', minPaceSecPerKm: 330, maxPaceSecPerKm: 390 },
  race: { id: 'race', label: 'Fast 4:45–5:30', minPaceSecPerKm: 285, maxPaceSecPerKm: 330 },
} as const);

export const DEFAULT_PACE_GUARDRAIL: Readonly<PaceGuardrailConfig> = Object.freeze({
  enabled: false,
  minPaceSecPerKm: 390,
  maxPaceSecPerKm: 480,
});

export interface CalibratedPaceZones {
  fiveKTimeSec: number;
  fiveKPaceSecPerKm: number;
  easy: { minPaceSecPerKm: number; maxPaceSecPerKm: number };
  steady: { minPaceSecPerKm: number; maxPaceSecPerKm: number };
  tempo: { minPaceSecPerKm: number; maxPaceSecPerKm: number };
}

function roundTo5Sec(sec: number): number {
  return Math.max(180, Math.min(900, Math.round(sec / 5) * 5));
}

/**
 * Computes honest training pace guidelines from a user's recent/target 5K time (seconds).
 * Uses standard aerobic pacing ratios (Easy ~120-134%, Steady ~108-116%, Tempo ~102-107% of 5K pace).
 */
export function calibratePaceZonesFrom5k(fiveKTimeSec: number): CalibratedPaceZones {
  const safe5k = Math.max(900, Math.min(3600, Math.round(fiveKTimeSec))); // 15:00 to 60:00
  const basePace = safe5k / 5;
  return {
    fiveKTimeSec: safe5k,
    fiveKPaceSecPerKm: Math.round(basePace),
    easy: {
      minPaceSecPerKm: roundTo5Sec(basePace * 1.2),
      maxPaceSecPerKm: roundTo5Sec(basePace * 1.34),
    },
    steady: {
      minPaceSecPerKm: roundTo5Sec(basePace * 1.08),
      maxPaceSecPerKm: roundTo5Sec(basePace * 1.16),
    },
    tempo: {
      minPaceSecPerKm: roundTo5Sec(basePace * 1.02),
      maxPaceSecPerKm: roundTo5Sec(basePace * 1.07),
    },
  };
}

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
export const GUARDRAIL_RECOVERY_HOLD_MS = 8_000;
export const GUARDRAIL_COOLDOWN_MS = 45_000;
export const GUARDRAIL_FATIGUE_COOLDOWN_MS = 180_000;

export class PaceGuardrailTracker {
  private outOfZoneSinceMs: number | null = null;
  private outOfZoneType: 'too_fast' | 'too_slow' | null = null;
  private onPaceSinceMs: number | null = null;
  private pendingRecoveryAck = false;
  private lastAlertMs = -Infinity;
  private consecutiveSlowAlerts = 0;
  private resumeGraceUntilMs = 0;

  reset(): void {
    this.outOfZoneSinceMs = null;
    this.outOfZoneType = null;
    this.onPaceSinceMs = null;
    this.pendingRecoveryAck = false;
    this.lastAlertMs = -Infinity;
    this.consecutiveSlowAlerts = 0;
    this.resumeGraceUntilMs = 0;
  }

  onResume(movingTimeMs: number, graceMs = 20_000): void {
    this.outOfZoneSinceMs = null;
    this.outOfZoneType = null;
    this.onPaceSinceMs = null;
    this.resumeGraceUntilMs = Math.max(this.resumeGraceUntilMs, movingTimeMs + graceMs);
  }

  evaluate(
    cfg: PaceGuardrailConfig,
    movingTimeMs: number,
    currentPaceSecPerKm: number | null,
    options?: { suppressSlow?: boolean }
  ): { zone: PaceGuardrailZone; alert: 'too_fast' | 'too_slow' | 'on_pace' | null } {
    const zone = evaluatePaceGuardrailZone(cfg, currentPaceSecPerKm);
    if (!cfg.enabled || zone === null) {
      this.outOfZoneSinceMs = null;
      this.outOfZoneType = null;
      this.onPaceSinceMs = null;
      return { zone, alert: null };
    }

    if (zone === 'on_pace') {
      this.outOfZoneSinceMs = null;
      this.outOfZoneType = null;
      this.consecutiveSlowAlerts = 0;
      if (this.pendingRecoveryAck) {
        if (this.onPaceSinceMs === null) {
          this.onPaceSinceMs = movingTimeMs;
        } else if (movingTimeMs - this.onPaceSinceMs >= GUARDRAIL_RECOVERY_HOLD_MS) {
          this.pendingRecoveryAck = false;
          this.onPaceSinceMs = null;
          return { zone, alert: 'on_pace' };
        }
      }
      return { zone, alert: null };
    }

    this.onPaceSinceMs = null;

    if (movingTimeMs < GUARDRAIL_WARMUP_MS || movingTimeMs < this.resumeGraceUntilMs) {
      return { zone, alert: null };
    }

    if (zone === 'too_slow' && options?.suppressSlow) {
      this.outOfZoneSinceMs = null;
      this.outOfZoneType = null;
      return { zone, alert: null };
    }

    if (this.outOfZoneType !== zone || this.outOfZoneSinceMs === null) {
      this.outOfZoneType = zone;
      this.outOfZoneSinceMs = movingTimeMs;
      if (zone === 'too_fast') this.consecutiveSlowAlerts = 0;
      return { zone, alert: null };
    }

    const sustainedMs = movingTimeMs - this.outOfZoneSinceMs;
    const sinceLastAlertMs = movingTimeMs - this.lastAlertMs;
    // P1-2: Anti-nagging backoff — after 2 consecutive 'too_slow' alerts without recovery,
    // widen cooldown to 3 minutes so tired runners aren't nagged every 45s.
    const effectiveCooldownMs =
      zone === 'too_slow' && this.consecutiveSlowAlerts >= 2
        ? GUARDRAIL_FATIGUE_COOLDOWN_MS
        : GUARDRAIL_COOLDOWN_MS;
    if (sustainedMs >= GUARDRAIL_SUSTAIN_MS && sinceLastAlertMs >= effectiveCooldownMs) {
      this.lastAlertMs = movingTimeMs;
      this.outOfZoneSinceMs = movingTimeMs;
      this.pendingRecoveryAck = true;
      if (zone === 'too_slow') {
        this.consecutiveSlowAlerts += 1;
      } else {
        this.consecutiveSlowAlerts = 0;
      }
      return { zone, alert: zone };
    }

    return { zone, alert: null };
  }
}

// === Goal Coach: Distance / Time Goal + Halfway Turnaround + Live Finish ETA + Final 200m Kick ===

export type WorkoutGoalType = 'none' | 'distance' | 'time';
export type RacePacingStrategy = 'none' | 'even' | 'negative_split';

export interface WorkoutGoalConfig {
  type: WorkoutGoalType;
  targetDistanceKm: number;
  targetDurationMin: number;
  halfwayAlert: boolean;
  pacingStrategy?: RacePacingStrategy;
  targetFinishMin?: number;
}

export interface WorkoutGoalSnapshot {
  type: WorkoutGoalType;
  targetDistanceMeters: number | null;
  targetDurationMs: number | null;
  progressPct: number;
  remainingMeters: number | null;
  remainingMs: number | null;
  estimatedFinishSec: number | null;
  strategyTargetPaceSecPerKm?: number | null;
  strategyKmNumber?: number | null;
  pacingStrategy?: RacePacingStrategy;
  halfwayReached: boolean;
  goalReached: boolean;
  label: string;
}

export type GoalMilestoneCue =
  | 'HALFWAY_TURNAROUND'
  | 'MILESTONE_75'
  | 'FINAL_KICK'
  | 'GOAL_COMPLETED';

export const DEFAULT_WORKOUT_GOAL: Readonly<WorkoutGoalConfig> = Object.freeze({
  type: 'none',
  targetDistanceKm: 5,
  targetDurationMin: 30,
  halfwayAlert: true,
  pacingStrategy: 'none',
  targetFinishMin: 30,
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
  const pacingStrategy: RacePacingStrategy =
    partial?.pacingStrategy === 'even' ||
    partial?.pacingStrategy === 'negative_split' ||
    partial?.pacingStrategy === 'none'
      ? partial.pacingStrategy
      : base.pacingStrategy ?? 'none';
  const finRaw = Number(partial?.targetFinishMin);
  const targetFinishMin = Number.isFinite(finRaw)
    ? Math.max(5, Math.min(360, Math.round(finRaw)))
    : base.targetFinishMin ?? 30;
  return {
    type,
    targetDistanceKm,
    targetDurationMin,
    halfwayAlert:
      typeof partial?.halfwayAlert === 'boolean' ? partial.halfwayAlert : base.halfwayAlert,
    pacingStrategy,
    targetFinishMin,
  };
}

/**
 * Computes the target pace (sec/km) for a given 1-based kilometer index under Even or Negative Split strategy.
 * Negative split starts +3% slower on KM 1 (preventing early overpacing) and linearly progresses to -3% faster on the final KM.
 */
export function computeStrategyTargetPaceForKm(
  targetDistanceKm: number,
  targetFinishMin: number,
  currentKmIndex: number,
  strategy: RacePacingStrategy
): number | null {
  if (strategy === 'none' || targetDistanceKm < 1 || targetFinishMin <= 0) return null;
  const avgPaceSec = (targetFinishMin * 60) / targetDistanceKm;
  if (strategy === 'even' || targetDistanceKm < 2) {
    return Math.round(avgPaceSec);
  }
  const totalKms = Math.max(2, Math.ceil(targetDistanceKm));
  const clampedKm = Math.max(1, Math.min(totalKms, Math.floor(currentKmIndex)));
  // Progress fraction from 0 (KM 1) to 1 (final KM); factor goes from +0.03 to -0.03
  const t = (clampedKm - 1) / (totalKms - 1);
  const factor = 1 + 0.03 * (1 - 2 * t);
  return Math.round(avgPaceSec * factor);
}

export const RACE_DISTANCE_PRESETS = [
  { id: '5k', label: '5K', km: 5 },
  { id: '10k', label: '10K', km: 10 },
  { id: 'hm', label: '21.1K', km: 21.1 },
  { id: 'fm', label: '42.2K', km: 42.2 },
] as const;

export interface RacePaceBandRow {
  kmIndex: number;
  kmLabel: string;
  segmentKm: number;
  targetPaceSecPerKm: number;
  cumulativeSec: number;
  phase: 'start' | 'steady' | 'push' | 'final';
}

export interface LiveRaceDelta {
  currentKm: number;
  totalKms: number;
  kmTargetPaceSecPerKm: number;
  expectedElapsedSec: number;
  /** Negative = ahead of target, Positive = behind target */
  deltaSec: number;
  projectedFinishSec: number | null;
}

/**
 * Estimates realistic finish minutes for any race distance from a 5K reference time (seconds)
 * using Riegel's endurance formula: T2 = T1 * (D2 / 5)^1.06.
 */
export function estimateRaceFinishMinFrom5k(fiveKTimeSec: number, distanceKm: number): number {
  const safe5k = Math.max(900, Math.min(3600, fiveKTimeSec));
  const safeDist = Math.max(1, Math.min(50, distanceKm));
  const predictedSec = safe5k * Math.pow(safeDist / 5, 1.06);
  return Math.max(10, Math.min(360, Math.round(predictedSec / 60)));
}

/**
 * Generates a full per-KM Race Day Pace Band whose final cumulative time matches targetFinishMin.
 * Handles fractional final segments cleanly (e.g. 21.1K Half Marathon and 42.2K Marathon).
 */
export function buildRacePaceBand(
  targetDistanceKm: number,
  targetFinishMin: number,
  strategy: RacePacingStrategy
): RacePaceBandRow[] {
  if (strategy === 'none' || targetDistanceKm < 1 || targetFinishMin <= 0) return [];

  const totalSec = Math.round(targetFinishMin * 60);
  const fullKms = Math.floor(targetDistanceKm);
  const remainderKm = Math.round((targetDistanceKm - fullKms) * 100) / 100;
  const totalRows = remainderKm >= 0.05 ? fullKms + 1 : Math.max(1, fullKms);

  const rawRows: Array<{ kmIndex: number; kmLabel: string; segmentKm: number; pace: number }> = [];
  let rawSumSec = 0;

  for (let i = 1; i <= totalRows; i += 1) {
    const isPartialLast = i === totalRows && remainderKm >= 0.05;
    const segmentKm = isPartialLast ? remainderKm : 1;
    const kmLabel = isPartialLast ? `${targetDistanceKm.toFixed(1)}K` : `KM ${i}`;
    const pace =
      computeStrategyTargetPaceForKm(targetDistanceKm, targetFinishMin, i, strategy) ??
      Math.round(totalSec / targetDistanceKm);
    rawRows.push({ kmIndex: i, kmLabel, segmentKm, pace });
    rawSumSec += pace * segmentKm;
  }

  // Scale slightly so cumulative finish matches targetFinishMin * 60 cleanly
  const scale = rawSumSec > 0 ? totalSec / rawSumSec : 1;
  let cumulative = 0;
  return rawRows.map((row, idx) => {
    const adjustedPace = Math.max(150, Math.round(row.pace * scale));
    const isLast = idx === rawRows.length - 1;
    cumulative = isLast ? totalSec : Math.round(cumulative + adjustedPace * row.segmentKm);
    const progress = (idx + 1) / rawRows.length;
    const phase: RacePaceBandRow['phase'] = isLast
      ? 'final'
      : strategy === 'even'
        ? 'steady'
        : progress <= 0.34
          ? 'start'
          : progress >= 0.72
            ? 'push'
            : 'steady';
    return {
      kmIndex: row.kmIndex,
      kmLabel: row.kmLabel,
      segmentKm: row.segmentKm,
      targetPaceSecPerKm: adjustedPace,
      cumulativeSec: cumulative,
      phase,
    };
  });
}

/**
 * Computes live Race Day ahead/behind delta (seconds) against the active Pace Band.
 */
export function computeLiveRaceDelta(
  movingDistanceMeters: number,
  movingTimeMs: number,
  targetDistanceKm: number,
  targetFinishMin: number,
  strategy: RacePacingStrategy,
  currentPaceSecPerKm: number | null,
  avgPaceSecPerKm: number | null
): LiveRaceDelta | null {
  if (strategy === 'none' || targetDistanceKm < 1 || targetFinishMin <= 0) return null;
  const band = buildRacePaceBand(targetDistanceKm, targetFinishMin, strategy);
  if (band.length === 0) return null;

  const distKm = Math.max(0, movingDistanceMeters / 1000);
  const clampedKm = Math.min(targetDistanceKm, distKm);

  let traversedKm = 0;
  let expectedElapsedSec = 0;
  let activeRow = band[band.length - 1];

  for (const row of band) {
    const nextKm = traversedKm + row.segmentKm;
    if (clampedKm <= nextKm || row === band[band.length - 1]) {
      const withinSeg = Math.max(0, Math.min(row.segmentKm, clampedKm - traversedKm));
      const prevCum = row.cumulativeSec - row.targetPaceSecPerKm * row.segmentKm;
      expectedElapsedSec = Math.max(0, Math.round(prevCum + withinSeg * row.targetPaceSecPerKm));
      activeRow = row;
      break;
    }
    traversedKm = nextKm;
  }

  const actualSec = Math.round(Math.max(0, movingTimeMs) / 1000);
  const deltaSec = actualSec - expectedElapsedSec;
  const projectedFinishSec = computeEstimatedFinishSec(
    targetDistanceKm * 1000,
    movingDistanceMeters,
    movingTimeMs,
    currentPaceSecPerKm,
    avgPaceSecPerKm
  );

  return {
    currentKm: activeRow.kmIndex,
    totalKms: band.length,
    kmTargetPaceSecPerKm: activeRow.targetPaceSecPerKm,
    expectedElapsedSec,
    deltaSec,
    projectedFinishSec,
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
    const currentKmNumber = Math.min(
      Math.max(1, Math.ceil(cfg.targetDistanceKm)),
      Math.floor(movingDistanceMeters / 1000) + 1
    );
    const strategy = cfg.pacingStrategy ?? 'none';
    const strategyTargetPaceSecPerKm = computeStrategyTargetPaceForKm(
      cfg.targetDistanceKm,
      cfg.targetFinishMin ?? 30,
      currentKmNumber,
      strategy
    );
    return {
      type: 'distance',
      targetDistanceMeters: targetMeters,
      targetDurationMs: null,
      progressPct,
      remainingMeters,
      remainingMs: null,
      estimatedFinishSec,
      strategyTargetPaceSecPerKm,
      strategyKmNumber: strategy !== 'none' ? currentKmNumber : null,
      pacingStrategy: strategy,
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
  milestone75Triggered = false;
  finalKickTriggered = false;
  goalTriggered = false;

  reset(): void {
    this.halfwayTriggered = false;
    this.milestone75Triggered = false;
    this.finalKickTriggered = false;
    this.goalTriggered = false;
  }

  serialize(): {
    halfwayTriggered: boolean;
    milestone75Triggered: boolean;
    finalKickTriggered: boolean;
    goalTriggered: boolean;
  } {
    return {
      halfwayTriggered: this.halfwayTriggered,
      milestone75Triggered: this.milestone75Triggered,
      finalKickTriggered: this.finalKickTriggered,
      goalTriggered: this.goalTriggered,
    };
  }

  restore(
    saved?: {
      halfwayTriggered?: boolean;
      milestone75Triggered?: boolean;
      finalKickTriggered?: boolean;
      goalTriggered?: boolean;
    } | null
  ): void {
    this.halfwayTriggered = Boolean(saved?.halfwayTriggered);
    this.milestone75Triggered = Boolean(saved?.milestone75Triggered);
    this.finalKickTriggered = Boolean(saved?.finalKickTriggered);
    this.goalTriggered = Boolean(saved?.goalTriggered);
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
      snapshot.progressPct >= 75 &&
      snapshot.progressPct < 92 &&
      !this.milestone75Triggered &&
      !snapshot.goalReached &&
      ((snapshot.type === 'distance' && (snapshot.targetDistanceMeters ?? 0) >= 2000) ||
        (snapshot.type === 'time' && (snapshot.targetDurationMs ?? 0) >= 15 * 60_000))
    ) {
      this.milestone75Triggered = true;
      cues.push('MILESTONE_75');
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
      this.milestone75Triggered = true;
      cues.push('FINAL_KICK');
    }
    if (snapshot.goalReached && !this.goalTriggered) {
      this.goalTriggered = true;
      this.halfwayTriggered = true;
      this.milestone75Triggered = true;
      this.finalKickTriggered = true;
      cues.push('GOAL_COMPLETED');
    }
    return { snapshot, cues };
  }
}
