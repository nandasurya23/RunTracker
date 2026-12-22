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
  type BodyFeelRating,
  type EffortRating,
  type GpsConfig,
  type IntervalSplit,
  type LapRecord,
  type PendingRecovery,
  type PhaseSummary,
  type RunContextTag,
  type RunIntent,
  type RunWalkConfig,
  type SavedActivityRecord,
  type StepCounterLike,
  type TrackPoint,
  type WorkoutState,
} from './workout-types';

export interface ActiveSnapshotInputs {
  activityMode: ActivityMode;
  isTimerOnly?: boolean;
  sessionId: string | null;
  state: WorkoutState;
  startedAtMs: number | null;
  finishedAtMs: number | null;
  lastActiveSegmentStartMs: number | null;
  lastPausedAtMs: number | null;
  accumulatedMovingTimeMs: number;
  accumulatedPausedTimeMs: number;
  stationaryMs?: number;
  movingDistanceMeters: number;
  stepCounter: StepCounterLike;
  segmentIndex: number;
  pointCount: number;
  laps: LapRecord[];
  elevationGainMeters: number | null;
  lastLapBoundaryMovingMs: number;
  lastBreathCheckIndex: number;
  lastPacerCheckIndex?: number;
  lastHydrationCheckIndex?: number;
  lastSplitCueIndex?: number;
  goalCoachState?: {
    halfwayTriggered: boolean;
    finalKickTriggered: boolean;
    goalTriggered: boolean;
  } | null;
  effortRating: EffortRating;
  bodyFeel?: BodyFeelRating;
  runContext?: RunContextTag;
  runIntent?: RunIntent;
  shoeId?: string | null;
  notes?: string | null;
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
    isTimerOnly: Boolean(inputs.isTimerOnly),
    sessionId: inputs.sessionId,
    status: inputs.state,
    startedAtMs: inputs.startedAtMs,
    finishedAtMs: inputs.finishedAtMs,
    updatedAtMs: nowMs,
    lastActiveSegmentStartMs: inputs.lastActiveSegmentStartMs,
    lastPausedAtMs: inputs.lastPausedAtMs,
    accumulatedMovingTimeMs: inputs.accumulatedMovingTimeMs,
    accumulatedPausedTimeMs: inputs.accumulatedPausedTimeMs,
    stationaryMs: Math.max(0, inputs.stationaryMs ?? 0),
    movingDistanceMeters: inputs.movingDistanceMeters,
    steps:
      inputs.activityMode === ACTIVITY_MODES.WALK && stepSnap.steps !== null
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
    lastPacerCheckIndex: inputs.lastPacerCheckIndex ?? 0,
    lastHydrationCheckIndex: inputs.lastHydrationCheckIndex ?? 0,
    lastSplitCueIndex: inputs.lastSplitCueIndex ?? 0,
    goalCoachState: inputs.goalCoachState ?? null,
    effortRating: inputs.effortRating || null,
    bodyFeel: inputs.bodyFeel || null,
    runContext: inputs.runContext || 'normal',
    runIntent: inputs.runIntent || 'general',
    shoeId: inputs.shoeId || null,
    notes: inputs.notes || null,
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
  paceTimeMs?: number;
  elapsedTimeMs: number;
  movingDistanceMeters: number;
  maxSpeedKmh?: number | null;
  config: GpsConfig;
  stepCounter: StepCounterLike;
  laps: LapRecord[];
  elevationGainMeters: number | null;
  distanceSource?: 'gps' | 'manual';
  effortRating: EffortRating;
  bodyFeel?: BodyFeelRating;
  runContext?: RunContextTag;
  runIntent?: RunIntent;
  shoeId?: string | null;
  notes?: string | null;
  runWalkConfig: RunWalkConfig;
  intervalSplits: IntervalSplit[];
  phaseSummary: PhaseSummary | null;
  trackPoints: TrackPoint[];
}

export function createCompletedActivityRecord(
  inputs: CompletedRecordInputs
): SavedActivityRecord {
  const paceTimeMs = inputs.paceTimeMs ?? inputs.movingTimeMs;
  const averagePaceSecPerKm = calculateAveragePaceSecPerKm(
    paceTimeMs,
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
    paceTimeMs,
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
    ...(inputs.distanceSource ? { distanceSource: inputs.distanceSource } : {}),
    averagePaceSecPerKm,
    elapsedPaceSecPerKm,
    averageSpeedKmh,
    maxSpeedKmh: inputs.maxSpeedKmh ?? null,
    steps:
      inputs.activityMode === ACTIVITY_MODES.WALK && stepSnap.steps !== null
        ? stepSnap.steps
        : null,
    stepSource:
      inputs.activityMode === ACTIVITY_MODES.WALK && stepSnap.steps !== null
        ? 'device_motion'
        : 'unavailable',
    laps: [...inputs.laps],
    elevationGainMeters: inputs.elevationGainMeters,
    effortRating: inputs.effortRating || null,
    bodyFeel: inputs.bodyFeel || null,
    runContext: inputs.runContext || 'normal',
    ...(inputs.runIntent && inputs.runIntent !== 'general' ? { runIntent: inputs.runIntent } : {}),
    shoeId: inputs.shoeId || null,
    notes: inputs.notes ? inputs.notes.trim().slice(0, 140) || null : null,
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
  isTimerOnly: boolean;
  modeGpsConfig: GpsConfig | null;
  runWalkConfig: RunWalkConfig | null;
  sessionId: string | null;
  startedAtMs: number | null;
  accumulatedMovingTimeMs: number;
  accumulatedPausedTimeMs: number;
  stationaryMs?: number;
  movingDistanceMeters: number;
  segmentIndex: number;
  laps: LapRecord[];
  elevationGainMeters: number | null;
  lastLapBoundaryMovingMs: number;
  lastBreathCheckIndex: number;
  lastPacerCheckIndex: number;
  lastHydrationCheckIndex: number;
  lastSplitCueIndex: number;
  goalCoachState: {
    halfwayTriggered: boolean;
    finalKickTriggered: boolean;
    goalTriggered: boolean;
  } | null;
  effortRating: EffortRating;
  bodyFeel: BodyFeelRating;
  runContext: RunContextTag;
  runIntent: RunIntent;
  shoeId: string | null;
  notes: string | null;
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

  let maxSeq = -1;
  for (let i = 0; i < points.length; i += 1) {
    if (points[i].seq > maxSeq) maxSeq = points[i].seq;
  }

  return {
    activityMode,
    isTimerOnly: Boolean(session.isTimerOnly),
    modeGpsConfig: activityMode ? getGpsConfigForMode(activityMode) : null,
    runWalkConfig: session.runWalkConfig
      ? normalizeRunWalkConfig(session.runWalkConfig, DEFAULT_RUN_WALK_CONFIG)
      : null,
    sessionId: session.sessionId ?? null,
    startedAtMs: session.startedAtMs ?? null,
    accumulatedMovingTimeMs: Math.max(0, recoveredMovingMs),
    accumulatedPausedTimeMs: session.accumulatedPausedTimeMs || 0,
    stationaryMs:
      typeof session.stationaryMs === 'number' && Number.isFinite(session.stationaryMs)
        ? Math.max(0, session.stationaryMs)
        : 0,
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
    lastPacerCheckIndex:
      typeof session.lastPacerCheckIndex === 'number' &&
      Number.isFinite(session.lastPacerCheckIndex)
        ? session.lastPacerCheckIndex
        : 0,
    lastHydrationCheckIndex:
      typeof session.lastHydrationCheckIndex === 'number' &&
      Number.isFinite(session.lastHydrationCheckIndex)
        ? session.lastHydrationCheckIndex
        : 0,
    lastSplitCueIndex:
      typeof session.lastSplitCueIndex === 'number' &&
      Number.isFinite(session.lastSplitCueIndex)
        ? session.lastSplitCueIndex
        : 0,
    goalCoachState:
      session.goalCoachState && typeof session.goalCoachState === 'object'
        ? {
            halfwayTriggered: Boolean(session.goalCoachState.halfwayTriggered),
            finalKickTriggered: Boolean(session.goalCoachState.finalKickTriggered),
            goalTriggered: Boolean(session.goalCoachState.goalTriggered),
          }
        : null,
    effortRating:
      session.effortRating === 'easy' ||
      session.effortRating === 'moderate' ||
      session.effortRating === 'hard'
        ? session.effortRating
        : null,
    bodyFeel:
      session.bodyFeel === 'fresh' ||
      session.bodyFeel === 'sore' ||
      session.bodyFeel === 'pain'
        ? session.bodyFeel
        : null,
    runContext:
      session.runContext === 'hot' || session.runContext === 'tired'
        ? session.runContext
        : 'normal',
    runIntent:
      session.runIntent === 'easy' ||
      session.runIntent === 'long' ||
      session.runIntent === 'race'
        ? session.runIntent
        : 'general',
    shoeId: typeof session.shoeId === 'string' && session.shoeId.length > 0 ? session.shoeId : null,
    notes: typeof session.notes === 'string' && session.notes.trim().length > 0 ? session.notes : null,
    revision: session.revision || 0,
    trackPoints: [...points],
    cachedSegments: buildSegmentsFromPoints(points),
    pointSeq: maxSeq >= 0 ? maxSeq + 1 : 0,
    finishedAtMs: session.finishedAtMs || session.updatedAtMs || nowMs,
    recoveredSteps:
      typeof session.steps === 'number' && Number.isFinite(session.steps) ? session.steps : 0,
    stepSensorConfirmed: Boolean(session.stepSensorConfirmed),
    intervalState: session.intervalState ?? null,
    structuredState: (session.structuredState as Record<string, unknown> | null) ?? null,
  };
}

export { STEP_SENSOR_STATUS, computePhaseSummaryFromSplits };
