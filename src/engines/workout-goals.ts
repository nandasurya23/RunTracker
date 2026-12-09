import { calculateHaversineMeters } from './gps-math';

export type GoalType = 'none' | 'distance' | 'time';

export interface WorkoutGoalConfig {
  type: GoalType;
  targetDistanceMeters: number;
  targetDurationSec: number;
}

export interface GoalMilestoneFlags {
  halfwayAnnounced: boolean;
  goalReachedAnnounced: boolean;
}

export interface WorkoutGoalProgress {
  active: boolean;
  type: GoalType;
  targetValue: number;
  currentValue: number;
  remainingValue: number;
  progressPct: number;
  halfwayReached: boolean;
  goalReached: boolean;
  label: string;
  remainingLabel: string;
}

export const DEFAULT_WORKOUT_GOAL: Readonly<WorkoutGoalConfig> = Object.freeze({
  type: 'none',
  targetDistanceMeters: 5000,
  targetDurationSec: 1800,
});

export const DISTANCE_GOAL_PRESETS_METERS = [3000, 5000, 10000] as const;
export const TIME_GOAL_PRESETS_SEC = [1200, 1800, 2700, 3600] as const;

export function normalizeWorkoutGoal(
  raw?: Partial<WorkoutGoalConfig> | null
): WorkoutGoalConfig {
  const type: GoalType =
    raw?.type === 'distance' || raw?.type === 'time' ? raw.type : 'none';
  const rawDist = Number(raw?.targetDistanceMeters);
  const targetDistanceMeters =
    Number.isFinite(rawDist) && rawDist > 0
      ? Math.round(Math.min(100000, Math.max(500, rawDist)))
      : DEFAULT_WORKOUT_GOAL.targetDistanceMeters;
  const rawDur = Number(raw?.targetDurationSec);
  const targetDurationSec =
    Number.isFinite(rawDur) && rawDur > 0
      ? Math.round(Math.min(43200, Math.max(60, rawDur)))
      : DEFAULT_WORKOUT_GOAL.targetDurationSec;

  return { type, targetDistanceMeters, targetDurationSec };
}

function formatGoalDurationCompact(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatGoalSummary(goal: WorkoutGoalConfig): string {
  if (goal.type === 'distance') {
    const km = goal.targetDistanceMeters / 1000;
    const kmText = Number.isInteger(km) ? `${km}` : km.toFixed(1);
    return `${kmText} km Goal`;
  }
  if (goal.type === 'time') {
    const mins = Math.round(goal.targetDurationSec / 60);
    return `${mins} min Goal`;
  }
  return 'No Goal';
}

export function computeGoalProgress(
  goal: WorkoutGoalConfig,
  distanceMeters: number,
  movingTimeMs: number
): WorkoutGoalProgress | null {
  if (goal.type === 'none') return null;

  const isDist = goal.type === 'distance';
  const targetValue = isDist ? goal.targetDistanceMeters : goal.targetDurationSec * 1000;
  const currentValue = Math.max(0, isDist ? distanceMeters : movingTimeMs);
  const remainingValue = Math.max(0, targetValue - currentValue);
  const progressPct = targetValue > 0 ? Math.min(100, (currentValue / targetValue) * 100) : 0;
  const halfwayReached = currentValue >= targetValue * 0.5;
  const goalReached = currentValue >= targetValue;

  let remainingLabel = 'Goal reached!';
  if (!goalReached) {
    remainingLabel = isDist
      ? `${(remainingValue / 1000).toFixed(2)} km left`
      : `${formatGoalDurationCompact(remainingValue)} left`;
  }

  return {
    active: true,
    type: goal.type,
    targetValue,
    currentValue,
    remainingValue,
    progressPct,
    halfwayReached,
    goalReached,
    label: formatGoalSummary(goal),
    remainingLabel,
  };
}

export function evaluateGoalMilestones(
  goal: WorkoutGoalConfig,
  distanceMeters: number,
  movingTimeMs: number,
  flags: GoalMilestoneFlags
): { halfwayTriggered: boolean; reachedTriggered: boolean } {
  const progress = computeGoalProgress(goal, distanceMeters, movingTimeMs);
  if (!progress) return { halfwayTriggered: false, reachedTriggered: false };

  let halfwayTriggered = false;
  let reachedTriggered = false;

  if (progress.goalReached && !flags.goalReachedAnnounced) {
    flags.goalReachedAnnounced = true;
    flags.halfwayAnnounced = true;
    reachedTriggered = true;
  } else if (progress.halfwayReached && !flags.halfwayAnnounced) {
    flags.halfwayAnnounced = true;
    halfwayTriggered = true;
  }

  return { halfwayTriggered, reachedTriggered };
}

// === Auto-Pause Detector ===

export const AUTO_PAUSE_STOP_SPEED_MPS = 0.55;
export const AUTO_PAUSE_RESUME_SPEED_MPS = 1.05;
export const AUTO_PAUSE_RESUME_DISTANCE_METERS = 10;
export const AUTO_PAUSE_HOLD_MS = 7000;
export const AUTO_PAUSE_MIN_ACTIVE_MS = 10000;

export type AutoPauseAction = 'auto_pause' | 'auto_resume' | null;

export interface AutoPausePositionInput {
  enabled: boolean;
  isRecording: boolean;
  isPaused: boolean;
  movingTimeMs: number;
  nowMs: number;
  lat: number;
  lng: number;
  accuracy: number;
  speedMps?: number | null;
}

export class AutoPauseDetector {
  isAutoPaused = false;
  stillSinceMs: number | null = null;
  pauseAnchor: { lat: number; lng: number } | null = null;
  lastSample: { lat: number; lng: number; timestampMs: number } | null = null;

  reset(): void {
    this.isAutoPaused = false;
    this.stillSinceMs = null;
    this.pauseAnchor = null;
    this.lastSample = null;
  }

  onManualPause(): void {
    this.isAutoPaused = false;
    this.stillSinceMs = null;
    this.pauseAnchor = null;
  }

  onManualResume(): void {
    this.isAutoPaused = false;
    this.stillSinceMs = null;
    this.pauseAnchor = null;
  }

  evaluatePosition(input: AutoPausePositionInput): AutoPauseAction {
    if (!input.enabled) {
      this.stillSinceMs = null;
      return null;
    }

    let derivedSpeedMps: number | null = null;
    if (
      typeof input.speedMps === 'number' &&
      Number.isFinite(input.speedMps) &&
      input.speedMps >= 0
    ) {
      derivedSpeedMps = input.speedMps;
    } else if (this.lastSample) {
      const dtSec = (input.nowMs - this.lastSample.timestampMs) / 1000;
      if (dtSec >= 1) {
        const dist = calculateHaversineMeters(
          this.lastSample.lat,
          this.lastSample.lng,
          input.lat,
          input.lng
        );
        derivedSpeedMps = dist / dtSec;
      }
    }

    if (input.accuracy <= 35) {
      this.lastSample = { lat: input.lat, lng: input.lng, timestampMs: input.nowMs };
    }

    if (input.isRecording) {
      if (input.movingTimeMs < AUTO_PAUSE_MIN_ACTIVE_MS) {
        this.stillSinceMs = null;
        return null;
      }
      if (derivedSpeedMps !== null && derivedSpeedMps < AUTO_PAUSE_STOP_SPEED_MPS) {
        if (this.stillSinceMs === null) {
          this.stillSinceMs = input.nowMs;
        } else if (input.nowMs - this.stillSinceMs >= AUTO_PAUSE_HOLD_MS) {
          this.isAutoPaused = true;
          this.stillSinceMs = null;
          this.pauseAnchor = { lat: input.lat, lng: input.lng };
          return 'auto_pause';
        }
      } else if (derivedSpeedMps !== null && derivedSpeedMps >= AUTO_PAUSE_STOP_SPEED_MPS) {
        this.stillSinceMs = null;
      }
      return null;
    }

    if (input.isPaused && this.isAutoPaused && input.accuracy <= 35) {
      const movedFromAnchor = this.pauseAnchor
        ? calculateHaversineMeters(
            this.pauseAnchor.lat,
            this.pauseAnchor.lng,
            input.lat,
            input.lng
          )
        : 0;
      const fastEnough =
        derivedSpeedMps !== null && derivedSpeedMps >= AUTO_PAUSE_RESUME_SPEED_MPS;
      if (fastEnough || movedFromAnchor >= AUTO_PAUSE_RESUME_DISTANCE_METERS) {
        this.isAutoPaused = false;
        this.pauseAnchor = null;
        this.stillSinceMs = null;
        return 'auto_resume';
      }
    }

    return null;
  }
}
