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
  '15m_630': {
    id: '15m_630',
    label: '15min @ 6:30',
    warmupDurationSec: 300,
    tempoDurationSec: 900,
    cooldownDurationSec: 300,
    targetPaceSecPerKm: 390,
    toleranceSecPerKm: 15,
  },
  '15m_600': {
    id: '15m_600',
    label: '15min @ 6:00',
    warmupDurationSec: 300,
    tempoDurationSec: 900,
    cooldownDurationSec: 300,
    targetPaceSecPerKm: 360,
    toleranceSecPerKm: 15,
  },
  '20m_530': {
    id: '20m_530',
    label: '20min @ 5:30',
    warmupDurationSec: 300,
    tempoDurationSec: 1200,
    cooldownDurationSec: 300,
    targetPaceSecPerKm: 330,
    toleranceSecPerKm: 15,
  },
  '25m_500': {
    id: '25m_500',
    label: '25min @ 5:00',
    warmupDurationSec: 300,
    tempoDurationSec: 1500,
    cooldownDurationSec: 300,
    targetPaceSecPerKm: 300,
    toleranceSecPerKm: 15,
  },
} as const);

export const DEFAULT_TEMPO_CONFIG: Readonly<TempoWorkoutConfig> = Object.freeze({
  presetId: TEMPO_WORKOUT_PRESETS['15m_600'].id,
  ...TEMPO_WORKOUT_PRESETS['15m_600'],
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

