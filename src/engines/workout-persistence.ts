import {
  calculateAveragePaceSecPerKm,
  calculateElapsedPaceSecPerKm,
  calculateSpeedKmh,
  getGpsConfigForMode,
} from './gps-math';
import {
  ACTIVITY_MODES,
  DEFAULT_RUN_WALK_CONFIG,
  computePhaseSummaryFromSplits,
  normalizeRunWalkConfig,
} from './interval-presets';
import { STEP_SENSOR_STATUS } from './step-counter';
import { buildSegmentsFromPoints } from './workout-helpers';
import {
  WORKOUT_STATES,
  type ActiveSessionRecord,
  type ActivityMode,
  type EffortRating,
  type GpsConfig,
  type IntervalSplit,
  type LapRecord,
  type PendingRecovery,
  type PhaseSummary,
  type RunWalkConfig,
  type SavedActivityRecord,
  type StepCounterLike,
  type TrackPoint,
  type WorkoutState,
} from './workout-types';

export interface ActiveSnapshotInputs {
  activityMode: ActivityMode;
  sessionId: string | null;
  state: WorkoutState;
  startedAtMs: number | null;
  finishedAtMs: number | null;
  lastActiveSegmentStartMs: number | null;
  lastPausedAtMs: number | null;
  accumulatedMovingTimeMs: number;
  accumulatedPausedTimeMs: number;
  movingDistanceMeters: number;
  stepCounter: StepCounterLike;
  segmentIndex: number;
  pointCount: number;
  laps: LapRecord[];
  elevationGainMeters: number | null;
  lastLapBoundaryMovingMs: number;
  lastBreathCheckIndex: number;
  effortRating: EffortRating;
  runWalkConfig: RunWalkConfig;
  intervalState: Record<string, unknown> | null;
  structuredState?: Record<string, unknown> | null;
  revision: number;
}

export function createActiveSessionRecord(
  inputs: ActiveSnapshotInputs,
  nowMs = Date.now()
): ActiveSessionRecord {
  const stepSnap = inputs.stepCounter.getSnapshot();
  return {
    id: 'current',
    schemaVersion: 2,
    activityMode: inputs.activityMode,
    sessionId: inputs.sessionId,
    status: inputs.state,
    startedAtMs: inputs.startedAtMs,
    finishedAtMs: inputs.finishedAtMs,
    updatedAtMs: nowMs,
    lastActiveSegmentStartMs: inputs.lastActiveSegmentStartMs,
    lastPausedAtMs: inputs.lastPausedAtMs,
    accumulatedMovingTimeMs: inputs.accumulatedMovingTimeMs,
    accumulatedPausedTimeMs: inputs.accumulatedPausedTimeMs,
    movingDistanceMeters: inputs.movingDistanceMeters,
    steps:
      inputs.activityMode === ACTIVITY_MODES.WALK && stepSnap.sensorConfirmed
        ? stepSnap.steps
        : null,
    stepSensorConfirmed:
      inputs.activityMode === ACTIVITY_MODES.WALK ? stepSnap.sensorConfirmed : false,
    segmentIndex: inputs.segmentIndex,
    pointCount: inputs.pointCount,
    laps: inputs.laps,
    elevationGainMeters: inputs.elevationGainMeters,
    lastCompletedLapBoundaryMs: inputs.lastLapBoundaryMovingMs,
    lastBreathCheckIndex: inputs.lastBreathCheckIndex,
    effortRating: inputs.effortRating || null,
    runWalkConfig:
      inputs.activityMode === ACTIVITY_MODES.RUN_WALK ? { ...inputs.runWalkConfig } : null,
    intervalState:
      inputs.activityMode === ACTIVITY_MODES.RUN_WALK ? inputs.intervalState : null,
    structuredState:
      inputs.activityMode === ACTIVITY_MODES.INTERVAL ||
      inputs.activityMode === ACTIVITY_MODES.TEMPO
        ? (inputs.structuredState ?? null)
        : null,
    revision: inputs.revision,
  };
}

export interface CompletedRecordInputs {
  sessionId: string;
  activityMode: ActivityMode;
  startedAtMs: number | null;
  finishedAtMs: number | null;
  movingTimeMs: number;
  elapsedTimeMs: number;
  movingDistanceMeters: number;
  maxSpeedKmh?: number | null;
  config: GpsConfig;
  stepCounter: StepCounterLike;
  laps: LapRecord[];
  elevationGainMeters: number | null;
  effortRating: EffortRating;
  runWalkConfig: RunWalkConfig;
  intervalSplits: IntervalSplit[];
  phaseSummary: PhaseSummary | null;
  trackPoints: TrackPoint[];
}

export function createCompletedActivityRecord(
  inputs: CompletedRecordInputs
): SavedActivityRecord {
  const averagePaceSecPerKm = calculateAveragePaceSecPerKm(
    inputs.movingTimeMs,
    inputs.movingDistanceMeters,
    inputs.config
  );
  const elapsedPaceSecPerKm = calculateElapsedPaceSecPerKm(
    inputs.elapsedTimeMs,
    inputs.movingDistanceMeters,
    inputs.config
  );
  const averageSpeedKmh = calculateSpeedKmh(
    inputs.movingDistanceMeters,
    inputs.movingTimeMs,
    inputs.config.minDistanceForAvgPaceMeters
  );
  const stepSnap = inputs.stepCounter.getSnapshot();

  return {
    id: inputs.sessionId,
    schemaVersion: 2,
    activityMode: inputs.activityMode,
    startedAtMs: inputs.startedAtMs,
    finishedAtMs: inputs.finishedAtMs || Date.now(),
    savedAtMs: Date.now(),
    movingTimeMs: inputs.movingTimeMs,
    elapsedTimeMs: inputs.elapsedTimeMs,
    distanceMeters: inputs.movingDistanceMeters,
    averagePaceSecPerKm,
    elapsedPaceSecPerKm,
    averageSpeedKmh,
    maxSpeedKmh: inputs.maxSpeedKmh ?? null,
    steps:
      inputs.activityMode === ACTIVITY_MODES.WALK && stepSnap.sensorConfirmed
        ? stepSnap.steps
        : null,
    stepSource:
      inputs.activityMode === ACTIVITY_MODES.WALK && stepSnap.sensorConfirmed
        ? 'device_motion'
        : 'unavailable',
    laps: [...inputs.laps],
    elevationGainMeters: inputs.elevationGainMeters,
    effortRating: inputs.effortRating || null,
    runWalkConfig:
      inputs.activityMode === ACTIVITY_MODES.RUN_WALK ? { ...inputs.runWalkConfig } : null,
    intervalSplits:
      inputs.activityMode === ACTIVITY_MODES.RUN_WALK ||
      inputs.activityMode === ACTIVITY_MODES.INTERVAL ||
      inputs.activityMode === ACTIVITY_MODES.TEMPO
        ? [...inputs.intervalSplits]
        : [],
    phaseSummary:
      inputs.activityMode === ACTIVITY_MODES.RUN_WALK ? inputs.phaseSummary : null,
    segments: buildSegmentsFromPoints(inputs.trackPoints),
  };
}

export interface HydratedRecoveryState {
  activityMode: ActivityMode | null;
  modeGpsConfig: GpsConfig | null;
  runWalkConfig: RunWalkConfig | null;
  sessionId: string | null;
  startedAtMs: number | null;
  accumulatedMovingTimeMs: number;
  accumulatedPausedTimeMs: number;
  movingDistanceMeters: number;
  segmentIndex: number;
  laps: LapRecord[];
  elevationGainMeters: number | null;
  lastLapBoundaryMovingMs: number;
  lastBreathCheckIndex: number;
  effortRating: EffortRating;
  revision: number;
  trackPoints: TrackPoint[];
  cachedSegments: ReturnType<typeof buildSegmentsFromPoints>;
  pointSeq: number;
  finishedAtMs: number;
  recoveredSteps: number;
  stepSensorConfirmed: boolean;
  intervalState: Record<string, unknown> | null;
  structuredState: Record<string, unknown> | null;
}

export function hydrateRecoveryData(
  recovery: PendingRecovery,
  nowMs: number
): HydratedRecoveryState {
  const session = recovery.session || {};
  const points = Array.isArray(recovery.points) ? recovery.points : [];
  const validModes = new Set<string>(Object.values(ACTIVITY_MODES));
  const activityMode =
    typeof session.activityMode === 'string' && validModes.has(session.activityMode)
      ? (session.activityMode as ActivityMode)
      : null;

  let recoveredMovingMs = session.accumulatedMovingTimeMs || 0;
  if (session.status === WORKOUT_STATES.RECORDING && session.lastActiveSegmentStartMs) {
    const endTs = Math.max(session.lastActiveSegmentStartMs, session.updatedAtMs || nowMs);
    recoveredMovingMs += endTs - session.lastActiveSegmentStartMs;
  }

  return {
    activityMode,
    modeGpsConfig: activityMode ? getGpsConfigForMode(activityMode) : null,
    runWalkConfig: session.runWalkConfig
      ? normalizeRunWalkConfig(session.runWalkConfig, DEFAULT_RUN_WALK_CONFIG)
      : null,
    sessionId: session.sessionId ?? null,
    startedAtMs: session.startedAtMs ?? null,
    accumulatedMovingTimeMs: Math.max(0, recoveredMovingMs),
    accumulatedPausedTimeMs: session.accumulatedPausedTimeMs || 0,
    movingDistanceMeters: session.movingDistanceMeters || 0,
    segmentIndex: session.segmentIndex || 0,
    laps: Array.isArray(session.laps) ? [...session.laps] : [],
    elevationGainMeters:
      typeof session.elevationGainMeters === 'number' &&
      Number.isFinite(session.elevationGainMeters)
        ? session.elevationGainMeters
        : null,
    lastLapBoundaryMovingMs: session.lastCompletedLapBoundaryMs || 0,
    lastBreathCheckIndex:
      typeof session.lastBreathCheckIndex === 'number' &&
      Number.isFinite(session.lastBreathCheckIndex)
        ? session.lastBreathCheckIndex
        : 0,
    effortRating:
      session.effortRating === 'easy' ||
      session.effortRating === 'moderate' ||
      session.effortRating === 'hard'
        ? session.effortRating
        : null,
    revision: session.revision || 0,
    trackPoints: [...points],
    cachedSegments: buildSegmentsFromPoints(points),
    pointSeq: points.length > 0 ? Math.max(...points.map((p) => p.seq)) + 1 : 0,
    finishedAtMs: session.finishedAtMs || session.updatedAtMs || nowMs,
    recoveredSteps:
      typeof session.steps === 'number' && Number.isFinite(session.steps) ? session.steps : 0,
    stepSensorConfirmed: Boolean(session.stepSensorConfirmed),
    intervalState: session.intervalState ?? null,
    structuredState: (session.structuredState as Record<string, unknown> | null) ?? null,
  };
}

export { STEP_SENSOR_STATUS, computePhaseSummaryFromSplits };
