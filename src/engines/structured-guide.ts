import type { LapSplit } from './gps-math';
import {
  ACTIVITY_MODES,
  INTERVAL_PHASES,
  type ActivityMode,
  type IntervalPhase,
  type IntervalSplit,
} from './interval-presets';

export interface IntervalWorkoutConfig {
  presetId: string;
  warmupDurationSec: number;
  workDurationSec: number;
  recoveryDurationSec: number;
  targetRounds: number;
  cooldownDurationSec: number;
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
    warmupDurationSec: 300,
    workDurationSec: 180,
    recoveryDurationSec: 120,
    targetRounds: 5,
    cooldownDurationSec: 300,
  },
} as const);

export const DEFAULT_INTERVAL_CONFIG: Readonly<IntervalWorkoutConfig> = Object.freeze({
  presetId: INTERVAL_WORKOUT_PRESETS['1m_1m_8'].id,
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
  const warmupDurationSec = clampNum(partial.warmupDurationSec, 0, 1800, base.warmupDurationSec);
  const workDurationSec = clampNum(partial.workDurationSec, 15, 1800, base.workDurationSec);
  const recoveryDurationSec = clampNum(
    partial.recoveryDurationSec,
    15,
    1800,
    base.recoveryDurationSec
  );
  const targetRounds = clampNum(partial.targetRounds, 1, 30, base.targetRounds);
  const cooldownDurationSec = clampNum(
    partial.cooldownDurationSec,
    0,
    1800,
    base.cooldownDurationSec
  );
  let presetId = 'custom';
  for (const p of Object.values(INTERVAL_WORKOUT_PRESETS)) {
    if (
      p.workDurationSec === workDurationSec &&
      p.recoveryDurationSec === recoveryDurationSec &&
      p.targetRounds === targetRounds
    ) {
      presetId = p.id;
      break;
    }
  }
  return {
    presetId,
    warmupDurationSec,
    workDurationSec,
    recoveryDurationSec,
    targetRounds,
    cooldownDurationSec,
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
}

export interface StructuredGuideSnapshot {
  active: boolean;
  mode: ActivityMode;
  phase: IntervalPhase;
  round: number;
  targetRounds: number;
  nextPhase: IntervalPhase;
  nextPhaseDurationSec: number;
  phaseDurationMs: number;
  phaseElapsedMs: number;
  remainingMs: number;
  progressPct: number;
  targetPaceSecPerKm: number | null;
  tempoZone: TempoPaceZone;
  splits: IntervalSplit[];
}

export type StructuredCue =
  | { type: 'COUNTDOWN_TICK'; step: 1 | 2 | 3 }
  | { type: 'PHASE_SWITCH'; phase: IntervalPhase; round: number; durationSec: number }
  | { type: 'TEMPO_PACE_CHECK'; zone: Exclude<TempoPaceZone, null>; targetPaceSecPerKm: number }
  | { type: 'GUIDE_COMPLETE' };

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
  splits: IntervalSplit[] = [];

  reset(): void {
    this.active = false;
    this.stepIndex = 0;
    this.stepStartMovingMs = 0;
    this.stepStartDistMeters = 0;
    this.announcedTicks.clear();
    this.lastTempoCheckMs = 0;
    this.splits = [];
  }

  configureInterval(cfg: IntervalWorkoutConfig): void {
    this.mode = ACTIVITY_MODES.INTERVAL;
    this.targetRounds = cfg.targetRounds;
    this.targetPaceSecPerKm = null;
    const plan: PlanStep[] = [];
    if (cfg.warmupDurationSec > 0) {
      plan.push({ phase: INTERVAL_PHASES.WARMUP, round: 0, durationSec: cfg.warmupDurationSec });
    }
    for (let r = 1; r <= cfg.targetRounds; r += 1) {
      plan.push({ phase: INTERVAL_PHASES.WORK, round: r, durationSec: cfg.workDurationSec });
      if (r < cfg.targetRounds || cfg.cooldownDurationSec === 0) {
        plan.push({
          phase: INTERVAL_PHASES.RECOVERY,
          round: r,
          durationSec: cfg.recoveryDurationSec,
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

    const cur = this.steps[this.stepIndex];
    const durMs = cur.durationSec * 1000;
    const elapsed = Math.max(0, movingTimeMs - this.stepStartMovingMs);
    const remaining = Math.max(0, durMs - elapsed);

    const remSec = Math.ceil(remaining / 1000);
    if (remSec >= 1 && remSec <= 3 && !this.announcedTicks.has(remSec)) {
      this.announcedTicks.add(remSec);
      cues.push({ type: 'COUNTDOWN_TICK', step: remSec as 1 | 2 | 3 });
    }

    if (
      cur.phase === INTERVAL_PHASES.TEMPO &&
      this.targetPaceSecPerKm !== null &&
      elapsed >= 45000 &&
      movingTimeMs - this.lastTempoCheckMs >= 120000
    ) {
      const zone = evaluateTempoPaceZone(
        currentPaceSecPerKm,
        this.targetPaceSecPerKm,
        this.toleranceSecPerKm
      );
      if (zone) {
        this.lastTempoCheckMs = movingTimeMs;
        cues.push({
          type: 'TEMPO_PACE_CHECK',
          zone,
          targetPaceSecPerKm: this.targetPaceSecPerKm,
        });
      }
    }

    if (elapsed >= durMs) {
      this.#recordSplit(cur, movingTimeMs, distMeters);
      this.stepIndex += 1;
      this.stepStartMovingMs = movingTimeMs;
      this.stepStartDistMeters = distMeters;
      this.announcedTicks.clear();
      this.lastTempoCheckMs = movingTimeMs;
      phaseChanged = true;

      if (this.stepIndex < this.steps.length) {
        const next = this.steps[this.stepIndex];
        cues.push({
          type: 'PHASE_SWITCH',
          phase: next.phase,
          round: next.round,
          durationSec: next.durationSec,
        });
      } else {
        cues.push({ type: 'GUIDE_COMPLETE' });
      }
    }

    return { cues, phaseChanged };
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
    currentPaceSecPerKm: number | null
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
        phaseDurationMs: 0,
        phaseElapsedMs: 0,
        remainingMs: 0,
        progressPct: 100,
        targetPaceSecPerKm: this.targetPaceSecPerKm,
        tempoZone: null,
        splits: [...this.splits],
      };
    }
    const cur = this.steps[this.stepIndex];
    const next = this.steps[this.stepIndex + 1];
    const durMs = cur.durationSec * 1000;
    const elapsed = this.active ? Math.max(0, movingTimeMs - this.stepStartMovingMs) : 0;
    const remaining = Math.max(0, durMs - elapsed);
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
      phaseDurationMs: durMs,
      phaseElapsedMs: elapsed,
      remainingMs: remaining,
      progressPct: durMs > 0 ? Math.min(100, (elapsed / durMs) * 100) : 0,
      targetPaceSecPerKm: this.targetPaceSecPerKm,
      tempoZone,
      splits: [...this.splits],
    };
  }
}
