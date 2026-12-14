import type { LapSplit } from './gps-math';
import {
  ACTIVITY_MODES,
  INTERVAL_PHASES,
  type ActivityMode,
  type IntervalPhase,
  type IntervalSplit,
} from './interval-presets';

export type IntervalUnit = 'time' | 'distance';

export type CustomStepPhase = 'warmup' | 'work' | 'recovery' | 'tempo' | 'cooldown';

export interface CustomWorkoutStep {
  phase: CustomStepPhase;
  durationSec: number;
  distanceTargetMeters?: number;
}

export interface IntervalWorkoutConfig {
  presetId: string;
  unit?: IntervalUnit;
  warmupDurationSec: number;
  workDurationSec: number;
  recoveryDurationSec: number;
  workDistanceMeters?: number;
  recoveryDistanceMeters?: number;
  targetRounds: number;
  cooldownDurationSec: number;
  customSteps?: CustomWorkoutStep[];
}

export const CUSTOM_WORKOUT_TEMPLATES: ReadonlyArray<{
  id: string;
  label: string;
  steps: readonly CustomWorkoutStep[];
}> = Object.freeze([
  {
    id: 'pyramid_400_800',
    label: 'Pyramid 400-800-400',
    steps: [
      { phase: 'warmup', durationSec: 180 },
      { phase: 'work', durationSec: 0, distanceTargetMeters: 400 },
      { phase: 'recovery', durationSec: 0, distanceTargetMeters: 200 },
      { phase: 'work', durationSec: 0, distanceTargetMeters: 800 },
      { phase: 'recovery', durationSec: 0, distanceTargetMeters: 400 },
      { phase: 'work', durationSec: 0, distanceTargetMeters: 400 },
      { phase: 'cooldown', durationSec: 180 },
    ],
  },
  {
    id: 'fartlek_3_2_1',
    label: 'Fartlek 3-2-1-2-3m',
    steps: [
      { phase: 'warmup', durationSec: 180 },
      { phase: 'work', durationSec: 180 },
      { phase: 'recovery', durationSec: 120 },
      { phase: 'work', durationSec: 120 },
      { phase: 'recovery', durationSec: 60 },
      { phase: 'work', durationSec: 60 },
      { phase: 'recovery', durationSec: 60 },
      { phase: 'work', durationSec: 120 },
      { phase: 'recovery', durationSec: 60 },
      { phase: 'work', durationSec: 180 },
      { phase: 'cooldown', durationSec: 180 },
    ],
  },
  {
    id: 'progression_30m',
    label: 'Progression 30m',
    steps: [
      { phase: 'warmup', durationSec: 300 },
      { phase: 'tempo', durationSec: 600 },
      { phase: 'work', durationSec: 600 },
      { phase: 'cooldown', durationSec: 300 },
    ],
  },
]);

const PHASE_TO_CODE: Record<CustomStepPhase, string> = {
  warmup: 'w',
  work: 'k',
  recovery: 'r',
  tempo: 't',
  cooldown: 'c',
};

const CODE_TO_PHASE: Record<string, CustomStepPhase> = {
  w: 'warmup',
  k: 'work',
  r: 'recovery',
  t: 'tempo',
  c: 'cooldown',
};

export function sanitizeCustomSteps(raw: unknown): CustomWorkoutStep[] {
  if (!Array.isArray(raw)) return [];
  const validPhases = new Set<string>(['warmup', 'work', 'recovery', 'tempo', 'cooldown']);
  const out: CustomWorkoutStep[] = [];
  for (const item of raw) {
    if (out.length >= 30) break;
    if (!item || typeof item !== 'object') continue;
    const s = item as Partial<CustomWorkoutStep>;
    if (typeof s.phase !== 'string' || !validPhases.has(s.phase)) continue;
    const dist = Number(s.distanceTargetMeters);
    if (Number.isFinite(dist) && dist >= 50) {
      out.push({
        phase: s.phase as CustomStepPhase,
        durationSec: 0,
        distanceTargetMeters: Math.max(50, Math.min(10000, Math.round(dist))),
      });
    } else {
      const dur = Number(s.durationSec);
      if (Number.isFinite(dur) && dur >= 15) {
        out.push({
          phase: s.phase as CustomStepPhase,
          durationSec: Math.max(15, Math.min(7200, Math.round(dur))),
        });
      }
    }
  }
  return out;
}

export function encodeCustomWorkoutToParam(steps: ReadonlyArray<CustomWorkoutStep>): string {
  return sanitizeCustomSteps(steps)
    .map((s) => {
      const code = PHASE_TO_CODE[s.phase];
      if (s.distanceTargetMeters && s.distanceTargetMeters > 0) {
        return `${code}:${s.distanceTargetMeters}m`;
      }
      return `${code}:${s.durationSec}s`;
    })
    .join(',');
}

export function decodeCustomWorkoutFromSearch(search: string): CustomWorkoutStep[] | null {
  if (!search) return null;
  try {
    const params = new URLSearchParams(search);
    const raw = params.get('workout');
    if (!raw || raw.length > 600) return null;
    const tokens = raw.split(',').filter(Boolean);
    const parsed: CustomWorkoutStep[] = [];
    for (const tok of tokens) {
      const m = /^([wkrtc]):(\d+)([sm])$/.exec(tok.trim());
      if (!m) continue;
      const phase = CODE_TO_PHASE[m[1]];
      const val = parseInt(m[2], 10);
      if (!phase || !Number.isFinite(val)) continue;
      if (m[3] === 'm') {
        parsed.push({ phase, durationSec: 0, distanceTargetMeters: val });
      } else {
        parsed.push({ phase, durationSec: val });
      }
    }
    const clean = sanitizeCustomSteps(parsed);
    return clean.length > 0 ? clean : null;
  } catch {
    return null;
  }
}

export interface TempoWorkoutConfig {
  presetId: string;
  warmupDurationSec: number;
  tempoDurationSec: number;
  cooldownDurationSec: number;
  targetPaceSecPerKm: number;
  toleranceSecPerKm: number;
}

export type TempoPaceZone = 'on_pace' | 'too_fast' | 'too_slow' | null;

export const INTERVAL_WORKOUT_PRESETS = Object.freeze({
  '1m_1m_8': {
    id: '1m_1m_8',
    label: '1m/1m ×8',
    warmupDurationSec: 180,
    workDurationSec: 60,
    recoveryDurationSec: 60,
    targetRounds: 8,
    cooldownDurationSec: 180,
  },
  '2m_1m_6': {
    id: '2m_1m_6',
    label: '2m/1m ×6',
    warmupDurationSec: 180,
    workDurationSec: 120,
    recoveryDurationSec: 60,
    targetRounds: 6,
    cooldownDurationSec: 180,
  },
  '3m_2m_5': {
    id: '3m_2m_5',
    label: '3m/2m ×5',
    unit: 'time' as const,
    warmupDurationSec: 300,
    workDurationSec: 180,
    recoveryDurationSec: 120,
    workDistanceMeters: 400,
    recoveryDistanceMeters: 200,
    targetRounds: 5,
    cooldownDurationSec: 300,
  },
  '400m_200m_8': {
    id: '400m_200m_8',
    label: '400m/200m ×8',
    unit: 'distance' as const,
    warmupDurationSec: 180,
    workDurationSec: 90,
    recoveryDurationSec: 60,
    workDistanceMeters: 400,
    recoveryDistanceMeters: 200,
    targetRounds: 8,
    cooldownDurationSec: 180,
  },
  '800m_400m_5': {
    id: '800m_400m_5',
    label: '800m/400m ×5',
    unit: 'distance' as const,
    warmupDurationSec: 300,
    workDurationSec: 210,
    recoveryDurationSec: 120,
    workDistanceMeters: 800,
    recoveryDistanceMeters: 400,
    targetRounds: 5,
    cooldownDurationSec: 180,
  },
  '1k_400m_4': {
    id: '1k_400m_4',
    label: '1K/400m ×4',
    unit: 'distance' as const,
    warmupDurationSec: 300,
    workDurationSec: 270,
    recoveryDurationSec: 120,
    workDistanceMeters: 1000,
    recoveryDistanceMeters: 400,
    targetRounds: 4,
    cooldownDurationSec: 180,
  },
} as const);

export const DEFAULT_INTERVAL_CONFIG: Readonly<IntervalWorkoutConfig> = Object.freeze({
  presetId: INTERVAL_WORKOUT_PRESETS['1m_1m_8'].id,
  unit: 'time',
  workDistanceMeters: 400,
  recoveryDistanceMeters: 200,
  ...INTERVAL_WORKOUT_PRESETS['1m_1m_8'],
});

export const TEMPO_WORKOUT_PRESETS = Object.freeze({
  '15m_600': {
    id: '15m_600',
    label: '15m @ 6:00',
    warmupDurationSec: 300,
    tempoDurationSec: 900,
    cooldownDurationSec: 300,
    targetPaceSecPerKm: 360,
    toleranceSecPerKm: 15,
  },
  '20m_530': {
    id: '20m_530',
    label: '20m @ 5:30',
    warmupDurationSec: 300,
    tempoDurationSec: 1200,
    cooldownDurationSec: 300,
    targetPaceSecPerKm: 330,
    toleranceSecPerKm: 15,
  },
  '25m_500': {
    id: '25m_500',
    label: '25m @ 5:00',
    warmupDurationSec: 300,
    tempoDurationSec: 1500,
    cooldownDurationSec: 300,
    targetPaceSecPerKm: 300,
    toleranceSecPerKm: 15,
  },
} as const);

export const DEFAULT_TEMPO_CONFIG: Readonly<TempoWorkoutConfig> = Object.freeze({
  presetId: TEMPO_WORKOUT_PRESETS['20m_530'].id,
  ...TEMPO_WORKOUT_PRESETS['20m_530'],
});

function clampNum(v: unknown, min: number, max: number, fb: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fb;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function normalizeIntervalConfig(
  partial: Partial<IntervalWorkoutConfig> = {},
  base: Readonly<IntervalWorkoutConfig> = DEFAULT_INTERVAL_CONFIG
): IntervalWorkoutConfig {
  const unit: IntervalUnit =
    partial.unit === 'distance' || partial.unit === 'time' ? partial.unit : base.unit ?? 'time';
  const warmupDurationSec = clampNum(partial.warmupDurationSec, 0, 1800, base.warmupDurationSec);
  const workDurationSec = clampNum(partial.workDurationSec, 15, 1800, base.workDurationSec);
  const recoveryDurationSec = clampNum(
    partial.recoveryDurationSec,
    15,
    1800,
    base.recoveryDurationSec
  );
  const workDistanceMeters = clampNum(
    partial.workDistanceMeters,
    100,
    5000,
    base.workDistanceMeters ?? 400
  );
  const recoveryDistanceMeters = clampNum(
    partial.recoveryDistanceMeters,
    50,
    2000,
    base.recoveryDistanceMeters ?? 200
  );
  const targetRounds = clampNum(partial.targetRounds, 1, 30, base.targetRounds);
  const cooldownDurationSec = clampNum(
    partial.cooldownDurationSec,
    0,
    1800,
    base.cooldownDurationSec
  );
  const customSteps =
    partial.customSteps !== undefined
      ? sanitizeCustomSteps(partial.customSteps)
      : sanitizeCustomSteps(base.customSteps);

  let presetId = customSteps.length > 0 ? 'custom_steps' : 'custom';
  if (customSteps.length === 0) {
    for (const p of Object.values(INTERVAL_WORKOUT_PRESETS)) {
      const pUnit: IntervalUnit = 'unit' in p ? p.unit : 'time';
      if (pUnit !== unit || p.targetRounds !== targetRounds) continue;
      if (
        unit === 'distance' &&
        'workDistanceMeters' in p &&
        p.workDistanceMeters === workDistanceMeters &&
        p.recoveryDistanceMeters === recoveryDistanceMeters
      ) {
        presetId = p.id;
        break;
      }
      if (
        unit === 'time' &&
        p.workDurationSec === workDurationSec &&
        p.recoveryDurationSec === recoveryDurationSec
      ) {
        presetId = p.id;
        break;
      }
    }
  }
  return {
    presetId,
    unit,
    warmupDurationSec,
    workDurationSec,
    recoveryDurationSec,
    workDistanceMeters,
    recoveryDistanceMeters,
    targetRounds,
    cooldownDurationSec,
    ...(customSteps.length > 0 ? { customSteps } : {}),
  };
}

export function normalizeTempoConfig(
  partial: Partial<TempoWorkoutConfig> = {},
  base: Readonly<TempoWorkoutConfig> = DEFAULT_TEMPO_CONFIG
): TempoWorkoutConfig {
  const warmupDurationSec = clampNum(partial.warmupDurationSec, 0, 1800, base.warmupDurationSec);
  const tempoDurationSec = clampNum(partial.tempoDurationSec, 60, 7200, base.tempoDurationSec);
  const cooldownDurationSec = clampNum(
    partial.cooldownDurationSec,
    0,
    1800,
    base.cooldownDurationSec
  );
  const targetPaceSecPerKm = clampNum(
    partial.targetPaceSecPerKm,
    180,
    720,
    base.targetPaceSecPerKm
  );
  const toleranceSecPerKm = clampNum(partial.toleranceSecPerKm, 5, 45, base.toleranceSecPerKm);
  let presetId = 'custom';
  for (const p of Object.values(TEMPO_WORKOUT_PRESETS)) {
    if (
      p.tempoDurationSec === tempoDurationSec &&
      p.targetPaceSecPerKm === targetPaceSecPerKm
    ) {
      presetId = p.id;
      break;
    }
  }
  return {
    presetId,
    warmupDurationSec,
    tempoDurationSec,
    cooldownDurationSec,
    targetPaceSecPerKm,
    toleranceSecPerKm,
  };
}

export function evaluateTempoPaceZone(
  currentPaceSecPerKm: number | null,
  targetPaceSecPerKm: number,
  toleranceSecPerKm = 15
): TempoPaceZone {
  if (
    typeof currentPaceSecPerKm !== 'number' ||
    !Number.isFinite(currentPaceSecPerKm) ||
    currentPaceSecPerKm <= 0
  ) {
    return null;
  }
  if (currentPaceSecPerKm < targetPaceSecPerKm - toleranceSecPerKm) return 'too_fast';
  if (currentPaceSecPerKm > targetPaceSecPerKm + toleranceSecPerKm) return 'too_slow';
  return 'on_pace';
}

export function findBestLap(laps: ReadonlyArray<LapSplit>): LapSplit | null {
  let best: LapSplit | null = null;
  for (const lap of laps) {
    if (lap.isManual) continue;
    if (
      typeof lap.lapDistanceMeters === 'number' &&
      Number.isFinite(lap.lapDistanceMeters) &&
      lap.lapDistanceMeters < 995
    ) {
      continue;
    }
    if (
      typeof lap.splitPaceSecPerKm === 'number' &&
      Number.isFinite(lap.splitPaceSecPerKm) &&
      lap.splitPaceSecPerKm > 0
    ) {
      if (!best || lap.splitPaceSecPerKm < best.splitPaceSecPerKm) {
        best = lap;
      }
    }
  }
  return best;
}

interface PlanStep {
  phase: IntervalPhase;
  round: number;
  durationSec: number;
  distanceTargetMeters?: number;
}

export interface StructuredGuideSnapshot {
  active: boolean;
  mode: ActivityMode;
  phase: IntervalPhase;
  round: number;
  targetRounds: number;
  nextPhase: IntervalPhase;
  nextPhaseDurationSec: number;
  nextPhaseDistanceMeters?: number | null;
  phaseDurationMs: number;
  phaseElapsedMs: number;
  remainingMs: number;
  isDistanceBased?: boolean;
  targetDistanceMeters?: number | null;
  remainingDistanceMeters?: number | null;
  progressPct: number;
  targetPaceSecPerKm: number | null;
  tempoZone: TempoPaceZone;
  splits: IntervalSplit[];
}

export type StructuredCue =
  | { type: 'COUNTDOWN_TICK'; step: 1 | 2 | 3 }
  | { type: 'DISTANCE_APPROACHING'; remainingMeters: number }
  | {
      type: 'PHASE_SWITCH';
      phase: IntervalPhase;
      round: number;
      durationSec: number;
      distanceTargetMeters?: number;
    }
  | { type: 'TEMPO_PACE_CHECK'; zone: Exclude<TempoPaceZone, null>; targetPaceSecPerKm: number }
  | { type: 'GUIDE_COMPLETE' };

export interface SerializedStructuredGuide {
  mode: ActivityMode;
  steps: PlanStep[];
  stepIndex: number;
  active: boolean;
  targetRounds: number;
  targetPaceSecPerKm: number | null;
  toleranceSecPerKm: number;
  stepStartMovingMs: number;
  stepStartDistMeters: number;
  announcedTicks: number[];
  lastTempoCheckMs: number;
  splits: IntervalSplit[];
}

export class StructuredWorkoutEngine {
  mode: ActivityMode = ACTIVITY_MODES.INTERVAL;
  steps: PlanStep[] = [];
  stepIndex = 0;
  active = false;
  targetRounds = 0;
  targetPaceSecPerKm: number | null = null;
  toleranceSecPerKm = 15;
  stepStartMovingMs = 0;
  stepStartDistMeters = 0;
  announcedTicks = new Set<number>();
  lastTempoCheckMs = 0;
  private lastTempoUpdateMs: number | null = null;
  private tempoOutOfZoneSinceMs: number | null = null;
  private tempoOutOfZoneType: 'too_fast' | 'too_slow' | null = null;
  private tempoConsecutiveSlow = 0;
  splits: IntervalSplit[] = [];

  reset(): void {
    this.active = false;
    this.stepIndex = 0;
    this.stepStartMovingMs = 0;
    this.stepStartDistMeters = 0;
    this.announcedTicks.clear();
    this.lastTempoCheckMs = 0;
    this.lastTempoUpdateMs = null;
    this.tempoOutOfZoneSinceMs = null;
    this.tempoOutOfZoneType = null;
    this.tempoConsecutiveSlow = 0;
    this.splits = [];
  }

  configureInterval(cfg: IntervalWorkoutConfig): void {
    this.mode = ACTIVITY_MODES.INTERVAL;
    this.targetPaceSecPerKm = null;
    const custom = sanitizeCustomSteps(cfg.customSteps);
    if (custom.length > 0) {
      let workRound = 0;
      const plan: PlanStep[] = custom.map((s) => {
        if (s.phase === 'work' || s.phase === 'tempo') {
          workRound += 1;
        }
        return {
          phase: s.phase as IntervalPhase,
          round: s.phase === 'warmup' ? 0 : Math.max(1, workRound),
          durationSec: s.distanceTargetMeters ? 0 : s.durationSec,
          distanceTargetMeters: s.distanceTargetMeters,
        };
      });
      this.targetRounds = Math.max(1, workRound);
      this.steps = plan;
      return;
    }

    this.targetRounds = cfg.targetRounds;
    const isDist = cfg.unit === 'distance';
    const workDist = Math.max(100, cfg.workDistanceMeters ?? 400);
    const recDist = Math.max(50, cfg.recoveryDistanceMeters ?? 200);
    const plan: PlanStep[] = [];
    if (cfg.warmupDurationSec > 0) {
      plan.push({ phase: INTERVAL_PHASES.WARMUP, round: 0, durationSec: cfg.warmupDurationSec });
    }
    for (let r = 1; r <= cfg.targetRounds; r += 1) {
      plan.push({
        phase: INTERVAL_PHASES.WORK,
        round: r,
        durationSec: isDist ? 0 : cfg.workDurationSec,
        distanceTargetMeters: isDist ? workDist : undefined,
      });
      if (r < cfg.targetRounds || cfg.cooldownDurationSec === 0) {
        plan.push({
          phase: INTERVAL_PHASES.RECOVERY,
          round: r,
          durationSec: isDist ? 0 : cfg.recoveryDurationSec,
          distanceTargetMeters: isDist ? recDist : undefined,
        });
      }
    }
    if (cfg.cooldownDurationSec > 0) {
      plan.push({
        phase: INTERVAL_PHASES.COOLDOWN,
        round: cfg.targetRounds,
        durationSec: cfg.cooldownDurationSec,
      });
    }
    this.steps = plan;
  }

  configureTempo(cfg: TempoWorkoutConfig): void {
    this.mode = ACTIVITY_MODES.TEMPO;
    this.targetRounds = 1;
    this.targetPaceSecPerKm = cfg.targetPaceSecPerKm;
    this.toleranceSecPerKm = cfg.toleranceSecPerKm;
    const plan: PlanStep[] = [];
    if (cfg.warmupDurationSec > 0) {
      plan.push({ phase: INTERVAL_PHASES.WARMUP, round: 0, durationSec: cfg.warmupDurationSec });
    }
    plan.push({ phase: INTERVAL_PHASES.TEMPO, round: 1, durationSec: cfg.tempoDurationSec });
    if (cfg.cooldownDurationSec > 0) {
      plan.push({
        phase: INTERVAL_PHASES.COOLDOWN,
        round: 1,
        durationSec: cfg.cooldownDurationSec,
      });
    }
    this.steps = plan;
  }

  start(movingTimeMs = 0, distMeters = 0): PlanStep | null {
    this.reset();
    if (this.steps.length === 0) return null;
    this.active = true;
    this.stepStartMovingMs = movingTimeMs;
    this.stepStartDistMeters = distMeters;
    this.lastTempoCheckMs = movingTimeMs;
    return this.steps[0];
  }

  getCurrentPhase(): IntervalPhase {
    if (!this.active || this.stepIndex >= this.steps.length) return INTERVAL_PHASES.COMPLETE;
    return this.steps[this.stepIndex].phase;
  }

  #recordSplit(step: PlanStep, endMovingMs: number, endDistMeters: number): void {
    const durMs = Math.max(0, endMovingMs - this.stepStartMovingMs);
    const dist = Math.max(0, endDistMeters - this.stepStartDistMeters);
    if (durMs < 2000) return;
    this.splits.push({
      index: this.splits.length + 1,
      phase: step.phase,
      round: step.round,
      durationMs: durMs,
      distanceMeters: dist,
      paceSecPerKm: dist >= 10 ? durMs / 1000 / (dist / 1000) : null,
      cumulativeMovingTimeMs: endMovingMs,
    });
  }

  update(
    movingTimeMs: number,
    distMeters: number,
    currentPaceSecPerKm: number | null
  ): { cues: StructuredCue[]; phaseChanged: boolean } {
    const cues: StructuredCue[] = [];
    let phaseChanged = false;
    if (!this.active || this.stepIndex >= this.steps.length) {
      return { cues, phaseChanged };
    }

    let safety = 0;
    while (this.active && this.stepIndex < this.steps.length && safety < 24) {
      safety += 1;
      const cur = this.steps[this.stepIndex];
      const isDistStep =
        typeof cur.distanceTargetMeters === 'number' && cur.distanceTargetMeters > 0;

      if (isDistStep) {
        const targetDist = cur.distanceTargetMeters!;
        const stepDist = Math.max(0, distMeters - this.stepStartDistMeters);
        if (stepDist < targetDist) {
          const remMeters = targetDist - stepDist;
          if (targetDist >= 150 && remMeters <= 50 && remMeters > 0 && !this.announcedTicks.has(50)) {
            this.announcedTicks.add(50);
            cues.push({ type: 'DISTANCE_APPROACHING', remainingMeters: 50 });
          }
          break;
        }
        const totalDeltaMs = Math.max(0, movingTimeMs - this.stepStartMovingMs);
        const ratio = stepDist > 0 ? Math.min(1, targetDist / stepDist) : 1;
        const boundaryMovingMs = this.stepStartMovingMs + totalDeltaMs * ratio;
        const splitEndDist = this.stepStartDistMeters + targetDist;

        this.#recordSplit(cur, boundaryMovingMs, splitEndDist);
        this.stepIndex += 1;
        this.stepStartMovingMs = boundaryMovingMs;
        this.stepStartDistMeters = splitEndDist;
        this.announcedTicks.clear();
        this.lastTempoCheckMs = boundaryMovingMs;
        phaseChanged = true;

        if (this.stepIndex < this.steps.length) {
          const next = this.steps[this.stepIndex];
          cues.push({
            type: 'PHASE_SWITCH',
            phase: next.phase,
            round: next.round,
            durationSec: next.durationSec,
            distanceTargetMeters: next.distanceTargetMeters,
          });
        } else {
          this.active = false;
          cues.push({ type: 'GUIDE_COMPLETE' });
          break;
        }
        continue;
      }

      const durMs = cur.durationSec * 1000;
      if (durMs <= 0) {
        this.stepIndex += 1;
        continue;
      }

      const elapsed = Math.max(0, movingTimeMs - this.stepStartMovingMs);
      if (elapsed < durMs) {
        const remaining = Math.max(0, durMs - elapsed);
        const remSec = Math.ceil(remaining / 1000);
        if (remSec >= 1 && remSec <= 3 && !this.announcedTicks.has(remSec)) {
          this.announcedTicks.add(remSec);
          cues.push({ type: 'COUNTDOWN_TICK', step: remSec as 1 | 2 | 3 });
        }

        if (cur.phase === INTERVAL_PHASES.TEMPO && this.targetPaceSecPerKm !== null) {
          const dtFromPrevUpdate =
            this.lastTempoUpdateMs !== null ? movingTimeMs - this.lastTempoUpdateMs : Infinity;
          this.lastTempoUpdateMs = movingTimeMs;

          const zone = evaluateTempoPaceZone(
            currentPaceSecPerKm,
            this.targetPaceSecPerKm,
            this.toleranceSecPerKm
          );

          if (zone === 'too_fast' || zone === 'too_slow') {
            if (this.tempoOutOfZoneType !== zone || this.tempoOutOfZoneSinceMs === null) {
              this.tempoOutOfZoneType = zone;
              this.tempoOutOfZoneSinceMs = movingTimeMs;
              if (zone === 'too_fast') this.tempoConsecutiveSlow = 0;
            }
          } else {
            this.tempoOutOfZoneSinceMs = null;
            this.tempoOutOfZoneType = null;
            if (zone === 'on_pace') this.tempoConsecutiveSlow = 0;
          }

          // Anti-nagging fatigue backoff: widen tempo slow checks from 2m to 4m after 2 consecutive slow alerts
          const tempoIntervalMs =
            zone === 'too_slow' && this.tempoConsecutiveSlow >= 2 ? 240000 : 120000;
          // Anti-spike sustain guard: on continuous 1 Hz ticks, require >= 10s sustained out-of-zone
          const isSustainedOrJump =
            zone === 'on_pace' ||
            dtFromPrevUpdate > 10000 ||
            (this.tempoOutOfZoneSinceMs !== null &&
              movingTimeMs - this.tempoOutOfZoneSinceMs >= 10000);

          if (
            zone &&
            elapsed >= 45000 &&
            movingTimeMs - this.lastTempoCheckMs >= tempoIntervalMs &&
            isSustainedOrJump
          ) {
            this.lastTempoCheckMs = movingTimeMs;
            if (zone === 'too_slow') {
              this.tempoConsecutiveSlow += 1;
            } else {
              this.tempoConsecutiveSlow = 0;
            }
            cues.push({
              type: 'TEMPO_PACE_CHECK',
              zone,
              targetPaceSecPerKm: this.targetPaceSecPerKm,
            });
          }
        }
        break;
      }

      // Close finished phase cleanly at exact boundary (no cumulative drift) with interpolated distance
      const boundaryMovingMs = this.stepStartMovingMs + durMs;
      const ratio = elapsed > 0 ? Math.min(1, durMs / elapsed) : 1;
      const totalDeltaDist = Math.max(0, distMeters - this.stepStartDistMeters);
      const splitEndDist = this.stepStartDistMeters + totalDeltaDist * ratio;

      this.#recordSplit(cur, boundaryMovingMs, splitEndDist);
      this.stepIndex += 1;
      this.stepStartMovingMs = boundaryMovingMs;
      this.stepStartDistMeters = splitEndDist;
      this.announcedTicks.clear();
      this.lastTempoCheckMs = boundaryMovingMs;
      phaseChanged = true;

      if (this.stepIndex < this.steps.length) {
        const next = this.steps[this.stepIndex];
        cues.push({
          type: 'PHASE_SWITCH',
          phase: next.phase,
          round: next.round,
          durationSec: next.durationSec,
          distanceTargetMeters: next.distanceTargetMeters,
        });
      } else {
        this.active = false;
        cues.push({ type: 'GUIDE_COMPLETE' });
        break;
      }
    }

    return { cues, phaseChanged };
  }

  serialize(): SerializedStructuredGuide {
    return {
      mode: this.mode,
      steps: this.steps.map((s) => ({ ...s })),
      stepIndex: this.stepIndex,
      active: this.active,
      targetRounds: this.targetRounds,
      targetPaceSecPerKm: this.targetPaceSecPerKm,
      toleranceSecPerKm: this.toleranceSecPerKm,
      stepStartMovingMs: this.stepStartMovingMs,
      stepStartDistMeters: this.stepStartDistMeters,
      announcedTicks: Array.from(this.announcedTicks),
      lastTempoCheckMs: this.lastTempoCheckMs,
      splits: [...this.splits],
    };
  }

  restore(saved: Partial<SerializedStructuredGuide> | null | undefined): void {
    this.reset();
    if (!saved || typeof saved !== 'object') return;
    if (saved.mode === ACTIVITY_MODES.TEMPO || saved.mode === ACTIVITY_MODES.INTERVAL) {
      this.mode = saved.mode;
    }
    if (Array.isArray(saved.steps) && saved.steps.length > 0) {
      this.steps = saved.steps.map((s) => ({ ...s }));
    }
    this.stepIndex = Math.max(0, Math.min(this.steps.length, saved.stepIndex ?? 0));
    this.active = Boolean(saved.active) && this.stepIndex < this.steps.length;
    this.targetRounds = Math.max(0, saved.targetRounds ?? this.targetRounds);
    this.targetPaceSecPerKm =
      typeof saved.targetPaceSecPerKm === 'number' && Number.isFinite(saved.targetPaceSecPerKm)
        ? saved.targetPaceSecPerKm
        : null;
    this.toleranceSecPerKm =
      typeof saved.toleranceSecPerKm === 'number' && Number.isFinite(saved.toleranceSecPerKm)
        ? saved.toleranceSecPerKm
        : 15;
    this.stepStartMovingMs = Math.max(0, saved.stepStartMovingMs ?? 0);
    this.stepStartDistMeters = Math.max(0, saved.stepStartDistMeters ?? 0);
    this.announcedTicks = new Set(Array.isArray(saved.announcedTicks) ? saved.announcedTicks : []);
    this.lastTempoCheckMs = Math.max(0, saved.lastTempoCheckMs ?? this.stepStartMovingMs);
    this.splits = Array.isArray(saved.splits) ? [...saved.splits] : [];
  }

  finalize(movingTimeMs: number, distMeters: number): IntervalSplit[] {
    if (this.active && this.stepIndex < this.steps.length) {
      this.#recordSplit(this.steps[this.stepIndex], movingTimeMs, distMeters);
    }
    this.active = false;
    return [...this.splits];
  }

  getSnapshot(
    movingTimeMs: number,
    currentPaceSecPerKm: number | null,
    distMeters = 0
  ): StructuredGuideSnapshot | null {
    if (this.steps.length === 0) return null;
    if (this.stepIndex >= this.steps.length) {
      return {
        active: this.active,
        mode: this.mode,
        phase: INTERVAL_PHASES.COMPLETE,
        round: this.targetRounds,
        targetRounds: this.targetRounds,
        nextPhase: INTERVAL_PHASES.COMPLETE,
        nextPhaseDurationSec: 0,
        nextPhaseDistanceMeters: null,
        phaseDurationMs: 0,
        phaseElapsedMs: 0,
        remainingMs: 0,
        isDistanceBased: false,
        targetDistanceMeters: null,
        remainingDistanceMeters: null,
        progressPct: 100,
        targetPaceSecPerKm: this.targetPaceSecPerKm,
        tempoZone: null,
        splits: [...this.splits],
      };
    }
    const cur = this.steps[this.stepIndex];
    const next = this.steps[this.stepIndex + 1];
    const isDistStep =
      typeof cur.distanceTargetMeters === 'number' && cur.distanceTargetMeters > 0;
    const durMs = cur.durationSec * 1000;
    const elapsed = this.active ? Math.max(0, movingTimeMs - this.stepStartMovingMs) : 0;
    const remaining = isDistStep ? 0 : Math.max(0, durMs - elapsed);
    const stepDist = this.active ? Math.max(0, distMeters - this.stepStartDistMeters) : 0;
    const targetDist = isDistStep ? cur.distanceTargetMeters! : null;
    const remainingDist = targetDist !== null ? Math.max(0, targetDist - stepDist) : null;
    const progressPct = isDistStep
      ? targetDist! > 0
        ? Math.min(100, (stepDist / targetDist!) * 100)
        : 0
      : durMs > 0
        ? Math.min(100, (elapsed / durMs) * 100)
        : 0;
    const tempoZone =
      cur.phase === INTERVAL_PHASES.TEMPO && this.targetPaceSecPerKm !== null
        ? evaluateTempoPaceZone(
            currentPaceSecPerKm,
            this.targetPaceSecPerKm,
            this.toleranceSecPerKm
          )
        : null;

    return {
      active: this.active,
      mode: this.mode,
      phase: cur.phase,
      round: cur.round,
      targetRounds: this.targetRounds,
      nextPhase: next ? next.phase : INTERVAL_PHASES.COMPLETE,
      nextPhaseDurationSec: next ? next.durationSec : 0,
      nextPhaseDistanceMeters: next?.distanceTargetMeters ?? null,
      phaseDurationMs: durMs,
      phaseElapsedMs: elapsed,
      remainingMs: remaining,
      isDistanceBased: isDistStep,
      targetDistanceMeters: targetDist,
      remainingDistanceMeters: remainingDist,
      progressPct,
      targetPaceSecPerKm: this.targetPaceSecPerKm,
      tempoZone,
      splits: [...this.splits],
    };
  }
}
