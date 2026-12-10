/**
 * Interval Guide Engine (Run-Walk + Cool Down)
 * Pure moving-time state machine for beginner-friendly Run/Walk guidance and separated phase splits.
 * Pause-safe: countdowns & splits advance strictly on movingTimeMs, never wall clock during Pause.
 */

export const ACTIVITY_MODES = Object.freeze({
  RUN: 'run',
  WALK: 'walk',
  RUN_WALK: 'run_walk',
  INTERVAL: 'interval',
  TEMPO: 'tempo',
} as const);

export type ActivityMode = (typeof ACTIVITY_MODES)[keyof typeof ACTIVITY_MODES];

export const INTERVAL_PHASES = Object.freeze({
  WARMUP: 'warmup',
  RUN: 'run',
  WALK: 'walk',
  WORK: 'work',
  RECOVERY: 'recovery',
  TEMPO: 'tempo',
  COOLDOWN: 'cooldown',
  COMPLETE: 'complete',
} as const);

export type IntervalPhase = (typeof INTERVAL_PHASES)[keyof typeof INTERVAL_PHASES];

export interface RunWalkPreset {
  id: string;
  label: string;
  runDurationSec: number;
  walkDurationSec: number;
}

export const RUN_WALK_PRESETS = Object.freeze({
  '1_1': { id: '1_1', label: '1m / 1m', runDurationSec: 60, walkDurationSec: 60 },
  '2_1': { id: '2_1', label: '2m / 1m', runDurationSec: 120, walkDurationSec: 60 },
  '3_1': { id: '3_1', label: '3m / 1m', runDurationSec: 180, walkDurationSec: 60 },
  '5_1': { id: '5_1', label: '5m / 1m', runDurationSec: 300, walkDurationSec: 60 },
} as const);

export interface BeginnerLadderStage {
  stage: number;
  label: string;
  runDurationSec: number;
  walkDurationSec: number;
  targetRounds: number;
  cooldownDurationSec: number;
}

export const BEGINNER_5K_LADDER: readonly BeginnerLadderStage[] = Object.freeze([
  { stage: 1, label: 'Wk 1 · 1m/1m ×10', runDurationSec: 60, walkDurationSec: 60, targetRounds: 10, cooldownDurationSec: 180 },
  { stage: 2, label: 'Wk 2 · 2m/1m ×8', runDurationSec: 120, walkDurationSec: 60, targetRounds: 8, cooldownDurationSec: 180 },
  { stage: 3, label: 'Wk 3 · 3m/1m ×7', runDurationSec: 180, walkDurationSec: 60, targetRounds: 7, cooldownDurationSec: 180 },
  { stage: 4, label: 'Wk 4 · 5m/1m ×5', runDurationSec: 300, walkDurationSec: 60, targetRounds: 5, cooldownDurationSec: 180 },
  { stage: 5, label: 'Wk 5 · 8m/1m ×4', runDurationSec: 480, walkDurationSec: 60, targetRounds: 4, cooldownDurationSec: 180 },
  { stage: 6, label: 'Wk 6 · 10m/1m ×3', runDurationSec: 600, walkDurationSec: 60, targetRounds: 3, cooldownDurationSec: 180 },
]);

/**
 * Recommends the beginner's current 0-to-5K Run-Walk ladder stage based on
 * completed comfortable (non-hard, >= 10 min) Run-Walk sessions (3 sessions per stage).
 */
export function computeRunWalkProgression(
  activities: ReadonlyArray<{
    activityMode?: string;
    movingTimeMs?: number;
    effortRating?: string | null;
  }>
): {
  completedSessions: number;
  recommendedStage: BeginnerLadderStage;
  sessionsInCurrentStage: number;
} {
  let completed = 0;
  for (const act of activities) {
    if (
      act.activityMode === ACTIVITY_MODES.RUN_WALK &&
      (act.movingTimeMs || 0) >= 600_000 &&
      act.effortRating !== 'hard'
    ) {
      completed += 1;
    }
  }
  const stageIdx = Math.min(BEGINNER_5K_LADDER.length - 1, Math.floor(completed / 3));
  return {
    completedSessions: completed,
    recommendedStage: BEGINNER_5K_LADDER[stageIdx],
    sessionsInCurrentStage: completed % 3,
  };
}

export interface RunWalkConfig {
  presetId: string;
  runDurationSec: number;
  walkDurationSec: number;
  cooldownDurationSec: number;
  targetRounds: number;
  startWith: 'run' | 'walk';
}

export interface IntervalSplit {
  index: number;
  phase: IntervalPhase;
  round: number;
  durationMs: number;
  distanceMeters: number;
  paceSecPerKm: number | null;
  cumulativeMovingTimeMs: number;
}

export interface PhaseSummaryBucket {
  durationMs: number;
  distanceMeters: number;
  paceSecPerKm: number | null;
  count: number;
}

export interface PhaseSummary {
  run: PhaseSummaryBucket;
  walk: PhaseSummaryBucket;
  cooldown: PhaseSummaryBucket;
}

export type IntervalCue =
  | { type: 'COUNTDOWN_TICK'; step: 1 | 2 | 3 }
  | { type: 'COOLDOWN_HALFWAY'; remainingSec: number }
  | { type: 'PHASE_SWITCH'; phase: IntervalPhase; round: number; durationSec: number }
  | { type: 'COOLDOWN_COMPLETE' }
  | { type: 'GUIDE_COMPLETE' };

export interface IntervalGuideSnapshot {
  active: boolean;
  phase: IntervalPhase;
  round: number;
  targetRounds: number;
  nextPhase: IntervalPhase;
  nextPhaseDurationSec: number;
  phaseDurationMs: number;
  phaseElapsedMs: number;
  remainingMs: number;
  progressPct: number;
  canTriggerCooldown: boolean;
  intervalSplits: IntervalSplit[];
  phaseSummary: PhaseSummary;
  config: RunWalkConfig;
}

export interface SerializedIntervalGuide {
  config: RunWalkConfig;
  active: boolean;
  phase: IntervalPhase;
  currentRound: number;
  phaseInRound: 1 | 2;
  phaseStartMovingMs: number;
  phaseStartDistanceMeters: number;
  announcedTicks: number[];
  halfwayAnnounced: boolean;
  intervalSplits: IntervalSplit[];
}

export const DEFAULT_RUN_WALK_CONFIG: Readonly<RunWalkConfig> = Object.freeze({
  presetId: '1_1',
  runDurationSec: 60,
  walkDurationSec: 60,
  cooldownDurationSec: 120,
  targetRounds: 0, // 0 = Open rounds until manual Cool Down or Finish
  startWith: 'run',
});

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function normalizeRunWalkConfig(
  partial: Partial<RunWalkConfig> = {},
  base: Readonly<RunWalkConfig> = DEFAULT_RUN_WALK_CONFIG
): RunWalkConfig {
  const runDurationSec = clampInt(partial.runDurationSec, 15, 3600, base.runDurationSec);
  const walkDurationSec = clampInt(partial.walkDurationSec, 15, 3600, base.walkDurationSec);
  const cooldownDurationSec = clampInt(
    partial.cooldownDurationSec,
    0,
    1800,
    base.cooldownDurationSec
  );
  const targetRounds = clampInt(partial.targetRounds, 0, 50, base.targetRounds);
  const startWith: 'run' | 'walk' =
    partial.startWith === 'walk' || partial.startWith === 'run'
      ? partial.startWith
      : base.startWith;

  let presetId = 'custom';
  for (const preset of Object.values(RUN_WALK_PRESETS)) {
    if (
      preset.runDurationSec === runDurationSec &&
      preset.walkDurationSec === walkDurationSec
    ) {
      presetId = preset.id;
      break;
    }
  }

  return {
    presetId,
    runDurationSec,
    walkDurationSec,
    cooldownDurationSec,
    targetRounds,
    startWith,
  };
}

export function formatDurationSpeech(totalSec: number): string {
  const safe = Math.max(0, Math.round(totalSec || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) {
    return `${secs} ${secs === 1 ? 'second' : 'seconds'}`;
  }
  const minText = `${mins} ${mins === 1 ? 'minute' : 'minutes'}`;
  if (secs === 0) return minText;
  return `${minText} and ${secs} ${secs === 1 ? 'second' : 'seconds'}`;
}

export function formatDurationCompact(totalSec: number): string {
  const safe = Math.max(0, Math.round(totalSec || 0));
  if (safe === 0) return 'Off';
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${secs}s`;
  if (secs === 0) return `${mins}m`;
  return `${mins}m ${secs}s`;
}

export function computePhaseSummaryFromSplits(
  splits: ReadonlyArray<IntervalSplit> = []
): PhaseSummary {
  const summary: PhaseSummary = {
    run: { durationMs: 0, distanceMeters: 0, paceSecPerKm: null, count: 0 },
    walk: { durationMs: 0, distanceMeters: 0, paceSecPerKm: null, count: 0 },
    cooldown: { durationMs: 0, distanceMeters: 0, paceSecPerKm: null, count: 0 },
  };

  for (const s of Array.isArray(splits) ? splits : []) {
    const phase: unknown = s?.phase;
    if (phase !== 'run' && phase !== 'walk' && phase !== 'cooldown') continue;
    const bucket = summary[phase];
    bucket.durationMs += Math.max(0, s.durationMs || 0);
    bucket.distanceMeters += Math.max(0, s.distanceMeters || 0);
    bucket.count += 1;
  }

  for (const key of ['run', 'walk', 'cooldown'] as const) {
    const b = summary[key];
    if (b.durationMs > 0 && b.distanceMeters >= 10) {
      b.paceSecPerKm = b.durationMs / 1000 / (b.distanceMeters / 1000);
    }
  }
  return summary;
}
