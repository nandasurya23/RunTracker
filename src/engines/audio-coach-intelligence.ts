/**
 * PACELINE Audio Coach Intelligence Engine (Co-Pilot + Full Tracking)
 *
 * Pure, deterministic coaching logic:
 * 1) Co-Pilot Time Check-In & Periodic Form/Posture Cue Rotation
 * 2) Live 1 KM Split Trend Detector (steady / negative split / drift)
 * 3) Context-Aware Pace Guardrail Tolerance (heat / fatigue / uphill)
 * 4) Race Pace Strategy Engine (Even / Negative Split / Conservative Start)
 */

import type { PaceGuardrailConfig } from './sportwatch-coach';
import type { LapRecord, RunContextTag } from './workout-types';

export type FormCueClipId =
  | 'coach_relax_shoulders'
  | 'coach_cadence_light'
  | 'coach_posture_tall'
  | 'coach_talk_test'
  | 'coach_steady_rhythm';

export const FORM_CUE_ROTATION: readonly FormCueClipId[] = Object.freeze([
  'coach_relax_shoulders',
  'coach_talk_test',
  'coach_cadence_light',
  'coach_posture_tall',
  'coach_steady_rhythm',
]);

export type LiveSplitTrend = 'negative' | 'steady' | 'drift' | null;

export type RaceStrategyMode = 'even' | 'negative_split' | 'conservative_start';

export interface RaceStrategyConfig {
  enabled: boolean;
  distanceKm: number;
  targetTimeSec: number;
  strategy: RaceStrategyMode;
}

export const DEFAULT_RACE_STRATEGY: Readonly<RaceStrategyConfig> = Object.freeze({
  enabled: false,
  distanceKm: 5,
  targetTimeSec: 1800, // 30:00 (6:00/km)
  strategy: 'negative_split',
});

export function normalizeRaceStrategyConfig(
  raw?: Partial<RaceStrategyConfig> | null,
  base: Readonly<RaceStrategyConfig> = DEFAULT_RACE_STRATEGY
): RaceStrategyConfig {
  const enabled = typeof raw?.enabled === 'boolean' ? raw.enabled : base.enabled;
  const rawDist = Number(raw?.distanceKm);
  const distanceKm =
    Number.isFinite(rawDist) && rawDist >= 1 && rawDist <= 50
      ? Math.round(rawDist * 10) / 10
      : base.distanceKm;
  const rawTime = Number(raw?.targetTimeSec);
  const minTime = Math.round(distanceKm * 165); // 2:45/km world-class floor
  const maxTime = Math.round(distanceKm * 720); // 12:00/km walk-jog ceiling
  const targetTimeSec =
    Number.isFinite(rawTime) && rawTime > 0
      ? Math.max(minTime, Math.min(maxTime, Math.round(rawTime)))
      : Math.max(minTime, Math.min(maxTime, base.targetTimeSec));
  const strategy: RaceStrategyMode =
    raw?.strategy === 'even' ||
    raw?.strategy === 'negative_split' ||
    raw?.strategy === 'conservative_start'
      ? raw.strategy
      : base.strategy;
  return { enabled, distanceKm, targetTimeSec, strategy };
}

export interface RaceKmSplitPlan {
  kmIndex: number; // 1-based
  targetPaceSecPerKm: number;
  phase: 'easy_start' | 'steady' | 'push' | 'final';
}

/**
 * Generates per-KM target pace plan whose weighted sum matches `targetTimeSec`.
 */
export function computeRaceSplitPlan(cfg: RaceStrategyConfig): RaceKmSplitPlan[] {
  const fullKms = Math.max(1, Math.ceil(cfg.distanceKm));
  const basePace = cfg.targetTimeSec / Math.max(1, cfg.distanceKm);

  if (fullKms <= 2 || cfg.strategy === 'even') {
    const rounded = Math.round(basePace);
    return Array.from({ length: fullKms }, (_, idx) => ({
      kmIndex: idx + 1,
      targetPaceSecPerKm: rounded,
      phase: idx === fullKms - 1 ? 'final' : 'steady',
    }));
  }

  // Raw pace offsets (positive = slower, negative = faster)
  const offsets: number[] = [];
  const phases: RaceKmSplitPlan['phase'][] = [];

  for (let i = 0; i < fullKms; i += 1) {
    const progress = (i + 1) / fullKms;
    if (cfg.strategy === 'negative_split') {
      if (progress <= 0.34) {
        offsets.push(6);
        phases.push('easy_start');
      } else if (progress <= 0.72) {
        offsets.push(0);
        phases.push('steady');
      } else {
        offsets.push(-6);
        phases.push(i === fullKms - 1 ? 'final' : 'push');
      }
    } else {
      // conservative_start: calm first quarter, then steady even effort
      if (progress <= 0.28) {
        offsets.push(9);
        phases.push('easy_start');
      } else {
        offsets.push(-3);
        phases.push(i === fullKms - 1 ? 'final' : 'steady');
      }
    }
  }

  // Re-center offsets so average equals exact targetTimeSec / distanceKm
  const meanOffset = offsets.reduce((a, b) => a + b, 0) / offsets.length;
  return offsets.map((off, idx) => ({
    kmIndex: idx + 1,
    targetPaceSecPerKm: Math.max(150, Math.round(basePace + (off - meanOffset))),
    phase: phases[idx],
  }));
}

export function getRaceStrategyTargetPace(
  cfg: RaceStrategyConfig,
  distanceMeters: number
): { targetPaceSecPerKm: number; phase: RaceKmSplitPlan['phase']; kmIndex: number } | null {
  if (!cfg.enabled) return null;
  const plan = computeRaceSplitPlan(cfg);
  const currentKm = Math.min(plan.length, Math.max(1, Math.floor(distanceMeters / 1000) + 1));
  const slot = plan[currentKm - 1] ?? plan[plan.length - 1];
  return {
    targetPaceSecPerKm: slot.targetPaceSecPerKm,
    phase: slot.phase,
    kmIndex: currentKm,
  };
}

export function getRaceStrategyClipForKm(
  cfg: RaceStrategyConfig,
  completedKm: number
): 'coach_start_easy' | 'coach_push_phase' | 'coach_strong_finish' | null {
  if (!cfg.enabled) return null;
  const plan = computeRaceSplitPlan(cfg);
  const nextKm = completedKm + 1;
  if (nextKm > plan.length) return null;
  const currentSlot = plan[Math.min(plan.length - 1, Math.max(0, completedKm - 1))];
  const nextSlot = plan[nextKm - 1];

  if (completedKm === 1 && currentSlot.phase === 'easy_start') {
    return 'coach_start_easy';
  }
  if (nextSlot.phase === 'final' && plan.length >= 3) {
    return 'coach_strong_finish';
  }
  if (nextSlot.phase === 'push' && currentSlot.phase !== 'push') {
    return 'coach_push_phase';
  }
  return null;
}

/**
 * Analyzes completed auto-laps (1 KM) to produce a concise live coaching trend.
 * Returns null if fewer than 2 valid auto-laps exist.
 */
export function evaluateLiveSplitTrend(laps: ReadonlyArray<LapRecord>): LiveSplitTrend {
  const autoLaps = laps.filter(
    (l) =>
      !l.isManual &&
      typeof l.splitPaceSecPerKm === 'number' &&
      Number.isFinite(l.splitPaceSecPerKm) &&
      l.splitPaceSecPerKm > 0
  );
  if (autoLaps.length < 2) return null;

  const latest = autoLaps[autoLaps.length - 1].splitPaceSecPerKm;
  const prev = autoLaps[autoLaps.length - 2].splitPaceSecPerKm;
  const priorLaps = autoLaps.slice(0, -1);
  const priorAvg = priorLaps.reduce((sum, l) => sum + l.splitPaceSecPerKm, 0) / priorLaps.length;

  // Negative split: meaningfully faster than previous KM (>= 4 s/km faster) without sprinting wildly
  if (latest <= prev - 4 && latest <= priorAvg - 2) {
    return 'negative';
  }
  // Noticeable positive drift: >= 12 s/km slower than prior average
  if (latest >= priorAvg + 12) {
    return 'drift';
  }
  // Consistent pacing across recent splits (within +-6 s/km)
  if (Math.abs(latest - prev) <= 6 && Math.abs(latest - priorAvg) <= 7) {
    return 'steady';
  }
  return null;
}

export interface GuardrailContextInput {
  runContext?: RunContextTag;
  isUphillActive?: boolean;
}

/**
 * Adjusts Pace Guardrail slow-bound tolerance honestly for heat, fatigue, or active uphill grade
 * so the coach never nags a runner working hard on a hill or hot day.
 */
export function applyContextToGuardrail(
  cfg: PaceGuardrailConfig,
  ctx: GuardrailContextInput
): PaceGuardrailConfig {
  if (!cfg.enabled) return cfg;
  let slowBufferSec = 0;
  if (ctx.runContext === 'hot') slowBufferSec += 12;
  if (ctx.runContext === 'tired') slowBufferSec += 15;
  if (ctx.isUphillActive) slowBufferSec += 20;
  if (slowBufferSec === 0) return cfg;
  return {
    ...cfg,
    maxPaceSecPerKm: Math.min(900, cfg.maxPaceSecPerKm + slowBufferSec),
  };
}

export interface TimeCheckInEvent {
  type: 'TIME_CHECKIN' | 'COACH_FORM_CUE';
  elapsedSec: number;
  formCueId: FormCueClipId;
}

/**
 * Stateful tracker for:
 * - Co-Pilot Time Check-In (every 5 / 10 / 15 min when GPS is off)
 * - Periodic Form & Posture Check-In (every 12 min during steady runs)
 */
export class AudioCoachSessionTracker {
  private lastTimeCheckInBucket = 0;
  private lastFormCueBucket = 0;
  private formCueIndex = 0;
  private lastHillCueMs = -Infinity;

  reset(): void {
    this.lastTimeCheckInBucket = 0;
    this.lastFormCueBucket = 0;
    this.formCueIndex = 0;
    this.lastHillCueMs = -Infinity;
  }

  #nextFormCue(): FormCueClipId {
    const cue = FORM_CUE_ROTATION[this.formCueIndex % FORM_CUE_ROTATION.length];
    this.formCueIndex += 1;
    return cue;
  }

  evaluateTick(params: {
    movingTimeMs: number;
    isTimerOnly: boolean;
    checkInIntervalMinutes: number;
    formCuesEnabled: boolean;
  }): TimeCheckInEvent | null {
    const { movingTimeMs, isTimerOnly, checkInIntervalMinutes, formCuesEnabled } = params;
    if (movingTimeMs < 60_000) return null;

    // 1) Co-Pilot Time Check-In (e.g. every 5 or 10 min)
    if (isTimerOnly && checkInIntervalMinutes > 0) {
      const intervalMs = checkInIntervalMinutes * 60_000;
      const bucket = Math.floor(movingTimeMs / intervalMs);
      if (bucket > this.lastTimeCheckInBucket && bucket >= 1) {
        this.lastTimeCheckInBucket = bucket;
        return {
          type: 'TIME_CHECKIN',
          elapsedSec: Math.round(movingTimeMs / 1000),
          formCueId: this.#nextFormCue(),
        };
      }
    }

    // 2) Full-tracking periodic form cue (every 12 min)
    if (!isTimerOnly && formCuesEnabled) {
      const formIntervalMs = 12 * 60_000;
      const bucket = Math.floor(movingTimeMs / formIntervalMs);
      if (bucket > this.lastFormCueBucket && bucket >= 1) {
        this.lastFormCueBucket = bucket;
        return {
          type: 'COACH_FORM_CUE',
          elapsedSec: Math.round(movingTimeMs / 1000),
          formCueId: this.#nextFormCue(),
        };
      }
    }

    return null;
  }

  canEmitHillCue(nowMs: number): boolean {
    if (nowMs - this.lastHillCueMs < 180_000) return false; // max once every 3 minutes
    this.lastHillCueMs = nowMs;
    return true;
  }
}
