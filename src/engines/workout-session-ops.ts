import {
  GPS_ERROR_CODES,
  calculateAveragePaceSecPerKm,
  calculateElapsedPaceSecPerKm,
  calculateSpeedKmh,
  getGpsConfigForMode,
  type GpsTrackProcessor,
} from './gps-engine';
import {
  ACTIVITY_MODES, DEFAULT_RUN_WALK_CONFIG, computePhaseSummaryFromSplits, normalizeRunWalkConfig,
  type IntervalGuideEngine,
} from './interval-guide';
import { STEP_SENSOR_STATUS } from './step-counter';
import type { WakeLockController } from './wake-lock';
import {
  createActiveSessionRecord, createCompletedActivityRecord, hydrateRecoveryData,
} from './workout-persistence';
import { saveEmergencyCheckpoint } from './emergency-checkpoint';
import { bindWorkoutPlatformListeners, type GpsSessionHost } from './workout-gps-handler';
import { AutoPauseDetector } from './workout-goals';
import { ElevationGainTracker } from './gps-elevation';
import {
  DEFAULT_INTERVAL_CONFIG, DEFAULT_TEMPO_CONFIG, StructuredWorkoutEngine, findBestLap,
  normalizeIntervalConfig, normalizeTempoConfig, type IntervalWorkoutConfig, type TempoWorkoutConfig,
} from './structured-guide';
import {
  DEFAULT_HYDRATION_ALERT, DEFAULT_VIRTUAL_PACER, computeVirtualPacerSnapshot,
  normalizeHydrationConfig, normalizeVirtualPacerConfig,
  type HydrationAlertConfig, type VirtualPacerConfig,
} from './virtual-pacer';
import {
  DEFAULT_METRONOME_CONFIG, normalizeMetronomeConfig, type CadenceMetronomeConfig,
} from './cadence-metronome';
import {
  DEFAULT_PACE_GUARDRAIL, DEFAULT_WORKOUT_GOAL,
  GoalCoachTracker, PaceGuardrailTracker,
  computeWorkoutGoalSnapshot, evaluatePaceGuardrailZone,
  normalizePaceGuardrailConfig, normalizeWorkoutGoalConfig,
  type PaceGuardrailConfig, type WorkoutGoalConfig,
} from './sportwatch-coach';
import { WORKOUT_STATES } from './workout-types';
import type {
  AccuracyLevel, ActivityMode, AudioManagerLike, BannerNotice, EffortRating,
  GpsConfig, GpsErrorInfo, GpsPermissionStatus, GpsWatcherLike, IntervalSplit,
  LapRecord, PendingRecovery, PhaseSummary, PreferencesPatch, RecoveryAction,
  RouteSegment, RunIntent, RunWalkConfig, SaveActivityResult, SavedActivityRecord,
  StepCounterLike, StorageManagerLike, TrackPoint, UiPreferences, UserPosition,
  WorkoutSnapshot, WorkoutState,
} from './workout-types';

export interface SessionOpsHost {
  state: WorkoutState;
  config: GpsConfig;
  activityMode: ActivityMode;
  runWalkConfig: RunWalkConfig;
  intervalConfig: IntervalWorkoutConfig;
  tempoConfig: TempoWorkoutConfig;
  virtualPacer: VirtualPacerConfig;
  hydrationAlert: HydrationAlertConfig;
  paceGuardrail: PaceGuardrailConfig;
  workoutGoal: WorkoutGoalConfig;
  metronome: CadenceMetronomeConfig;
  paceGuardrailTracker: PaceGuardrailTracker;
  goalCoachTracker: GoalCoachTracker;
  lastPacerCheckIndex: number;
  lastHydrationCheckIndex: number;
  lastSplitCueIndex: number;
  structuredGuide: StructuredWorkoutEngine;
  elevationTracker: ElevationGainTracker;
  autoPause: AutoPauseDetector;
  gpsSupported: boolean;
  gpsPermissionStatus: GpsPermissionStatus;
  gpsError: GpsErrorInfo | null;
  accuracyMeters: number | null;
  accuracyLevel: AccuracyLevel;
  lastGpsUpdateMs: number | null;
  userPosition: UserPosition | null;
  isOnline: boolean;
  wakeLock: WakeLockController;
  bannerNotice: BannerNotice | null;
  pendingRecovery: PendingRecovery | null;
  savedActivities: SavedActivityRecord[];
  historyVersion: number;
  isSaving: boolean;
  isDiscarding: boolean;
  isRecovering: boolean;
  flushInFlight?: boolean;
  flushPending?: boolean;
  lastFlushAtMs?: number;
  platformListenersBound: boolean;
  unbindPlatformListeners?: (() => void) | null;
  userMutatedBeforeInit: boolean;
  uiPreferences: UiPreferences;
  sessionId: string | null;
  isTimerOnly: boolean;
  startedAtMs: number | null;
  finishedAtMs: number | null;
  lastActiveSegmentStartMs: number | null;
  lastPausedAtMs: number | null;
  accumulatedMovingTimeMs: number;
  accumulatedPausedTimeMs: number;
  stationaryMs: number;
  movingDistanceMeters: number;
  segmentIndex: number;
  pointSeq: number;
  revision: number;
  laps: LapRecord[];
  intervalSplits: IntervalSplit[];
  phaseSummary: PhaseSummary | null;
  lastLapBoundaryMovingMs: number;
  lastBreathCheckIndex: number;
  effortRating: EffortRating;
  bodyFeel?: 'fresh' | 'sore' | 'pain' | null;
  runContext?: 'normal' | 'hot' | 'tired';
  runIntent?: RunIntent;
  shoeId?: string | null;
  notes?: string | null;
  dirtySnapshot: boolean;
  trackPoints: TrackPoint[];
  bufferedPoints: TrackPoint[];
  cachedSegments: RouteSegment[];
  routeVersion: number;
  positionVersion: number;
  gpsWatcher: GpsWatcherLike;
  trackProcessor: GpsTrackProcessor;
  audioManager: AudioManagerLike;
  storageManager: StorageManagerLike;
  stepCounter: StepCounterLike;
  intervalGuide: IntervalGuideEngine;
  computeMovingTimeMs(nowMs?: number): number;
  computePaceTimeMs(nowMs?: number): number;
  computeElapsedTimeMs(nowMs?: number): number;
  resetSessionFields(): void;
  stopTimers(): void;
  startTimers(): void;
  startGpsWatcher(): void;
  showBanner(notice: BannerNotice | null | undefined, durationMs?: number): void;
  emit(): void;
}

export async function runInitSession(host: SessionOpsHost): Promise<void> {
  // Start GPS permission probe in parallel with IndexedDB open to eliminate startup waterfall
  const permPromise = host.gpsSupported
    ? host.gpsWatcher.checkPermissionState()
    : Promise.resolve('unsupported');
  await host.storageManager.init();

  const shouldCheckPending =
    host.state === WORKOUT_STATES.IDLE || host.state === WORKOUT_STATES.READY;
  const [prefs, pending, perm] = await Promise.all([
    host.storageManager.loadPreferences(),
    shouldCheckPending ? host.storageManager.loadPendingSession() : Promise.resolve(null),
    permPromise,
  ]);

  if (!host.userMutatedBeforeInit) {
    host.audioManager.setPreferences(prefs as Partial<PreferencesPatch>);
    host.uiPreferences = {
      countdownEnabled: Boolean(prefs.countdownEnabled),
      daylightMode: Boolean(prefs.daylightMode),
      focusMetricsMode: Boolean(prefs.focusMetricsMode),
      talkTestEnabled: typeof prefs.talkTestEnabled === 'boolean' ? prefs.talkTestEnabled : true,
      autoLockEnabled: typeof prefs.autoLockEnabled === 'boolean' ? prefs.autoLockEnabled : true,
      autoPauseEnabled: Boolean(prefs.autoPauseEnabled),
      experienceLevel:
        prefs.experienceLevel === 'beginner' ||
        prefs.experienceLevel === 'standard' ||
        prefs.experienceLevel === 'pro'
          ? prefs.experienceLevel
          : 'standard',
      reference5kSec:
        typeof prefs.reference5kSec === 'number' &&
        Number.isFinite(prefs.reference5kSec) &&
        prefs.reference5kSec >= 900 &&
        prefs.reference5kSec <= 3600
          ? Math.round(prefs.reference5kSec)
          : null,
    };
    const validModes = new Set<string>(Object.values(ACTIVITY_MODES));
    host.activityMode =
      typeof prefs.activityMode === 'string' && validModes.has(prefs.activityMode)
        ? (prefs.activityMode as ActivityMode)
        : ACTIVITY_MODES.RUN;
    host.runWalkConfig = normalizeRunWalkConfig(
      prefs.runWalkConfig as Partial<RunWalkConfig> | undefined,
      DEFAULT_RUN_WALK_CONFIG
    );
    host.intervalConfig = normalizeIntervalConfig(
      prefs.intervalConfig as Partial<IntervalWorkoutConfig> | undefined,
      DEFAULT_INTERVAL_CONFIG
    );
    host.tempoConfig = normalizeTempoConfig(
      prefs.tempoConfig as Partial<TempoWorkoutConfig> | undefined,
      DEFAULT_TEMPO_CONFIG
    );
    host.virtualPacer = normalizeVirtualPacerConfig(prefs.virtualPacer as Partial<VirtualPacerConfig> | undefined, DEFAULT_VIRTUAL_PACER);
    host.hydrationAlert = normalizeHydrationConfig(prefs.hydrationAlert as Partial<HydrationAlertConfig> | undefined, DEFAULT_HYDRATION_ALERT);
    host.paceGuardrail = normalizePaceGuardrailConfig(
      prefs.paceGuardrail as Partial<PaceGuardrailConfig> | undefined,
      DEFAULT_PACE_GUARDRAIL
    );
    host.workoutGoal = normalizeWorkoutGoalConfig(
      prefs.workoutGoal as Partial<WorkoutGoalConfig> | undefined,
      DEFAULT_WORKOUT_GOAL
    );
    host.metronome = normalizeMetronomeConfig(
      prefs.metronome as Partial<CadenceMetronomeConfig> | undefined,
      DEFAULT_METRONOME_CONFIG
    );
    host.audioManager.setMetronomeConfig?.(host.metronome);
    host.intervalGuide.configure(host.runWalkConfig);
    host.config = getGpsConfigForMode(host.activityMode);
    host.trackProcessor.setConfig(host.config);
    if (host.activityMode === ACTIVITY_MODES.WALK) host.stepCounter.initPassiveProbe();
  }

  if (shouldCheckPending) {
    host.pendingRecovery = pending;
  }

  if (host.gpsSupported) {
    if (host.gpsPermissionStatus === 'prompt' || host.gpsPermissionStatus === 'checking') {
      if (perm === 'granted') {
        host.gpsPermissionStatus = 'granted';
        host.startGpsWatcher();
      } else if (perm === 'denied') {
        host.gpsPermissionStatus = 'denied';
      }
    }
  } else {
    host.gpsPermissionStatus = 'unsupported';
    host.gpsError = {
      code: GPS_ERROR_CODES.UNSUPPORTED,
      message: 'This browser does not support GPS recording.',
    };
  }

  if (!host.platformListenersBound) {
    host.platformListenersBound = true;
    host.unbindPlatformListeners = bindWorkoutPlatformListeners(host as unknown as GpsSessionHost);
  }
  host.emit();

  // Load saved history metadata asynchronously (lazy-loading GPS segments on detail open to save RAM)
  void host.storageManager
    .listCompletedActivities({ includeSegments: false })
    .then((list) => {
      host.savedActivities = list;
      host.historyVersion += 1;
      host.emit();
    })
    .catch(() => {
      // Non-fatal: history stays empty if IndexedDB read fails
    });
}

function buildCurrentActiveRecord(host: SessionOpsHost) {
  return createActiveSessionRecord({
    activityMode: host.activityMode,
    isTimerOnly: host.isTimerOnly,
    sessionId: host.sessionId,
    state: host.state,
    startedAtMs: host.startedAtMs,
    finishedAtMs: host.finishedAtMs,
    lastActiveSegmentStartMs: host.lastActiveSegmentStartMs,
    lastPausedAtMs: host.lastPausedAtMs,
    accumulatedMovingTimeMs: host.accumulatedMovingTimeMs,
    accumulatedPausedTimeMs: host.accumulatedPausedTimeMs,
    stationaryMs: host.stationaryMs,
    movingDistanceMeters: host.movingDistanceMeters,
    stepCounter: host.stepCounter,
    segmentIndex: host.segmentIndex,
    pointCount: host.trackPoints.length,
    laps: host.laps,
    elevationGainMeters: host.elevationTracker.getGainMeters(),
    lastLapBoundaryMovingMs: host.lastLapBoundaryMovingMs,
    lastBreathCheckIndex: host.lastBreathCheckIndex,
    lastPacerCheckIndex: host.lastPacerCheckIndex,
    lastHydrationCheckIndex: host.lastHydrationCheckIndex,
    lastSplitCueIndex: host.lastSplitCueIndex,
    goalCoachState: host.goalCoachTracker.serialize(),
    effortRating: host.effortRating,
    bodyFeel: host.bodyFeel ?? null,
    runContext: host.runContext ?? 'normal',
    runIntent: host.runIntent ?? 'general',
    shoeId: host.shoeId,
    notes: host.notes,
    runWalkConfig: host.runWalkConfig,
    intervalState: host.intervalGuide.serialize() as unknown as Record<string, unknown>,
    structuredState: host.structuredGuide.serialize() as unknown as Record<string, unknown>,
    revision: host.revision,
  });
}

export function runWriteEmergencyCheckpoint(host: SessionOpsHost): void {
  if (
    host.isSaving ||
    host.isDiscarding ||
    !host.sessionId ||
    (host.state !== WORKOUT_STATES.RECORDING &&
      host.state !== WORKOUT_STATES.PAUSED &&
      host.state !== WORKOUT_STATES.FINISHED)
  ) {
    return;
  }
  const record = buildCurrentActiveRecord(host);
  saveEmergencyCheckpoint(
    record as unknown as Parameters<typeof saveEmergencyCheckpoint>[0],
    host.bufferedPoints as unknown as Parameters<typeof saveEmergencyCheckpoint>[1]
  );
}

export async function runFlushActiveSnapshot(host: SessionOpsHost): Promise<void> {
  if (
    host.isSaving ||
    host.isDiscarding ||
    !host.sessionId ||
    (host.state !== WORKOUT_STATES.RECORDING &&
      host.state !== WORKOUT_STATES.PAUSED &&
      host.state !== WORKOUT_STATES.FINISHED)
  ) {
    return;
  }
  if (host.flushInFlight) {
    host.flushPending = true;
    return;
  }
  host.flushInFlight = true;
  try {
    const flushSessionId = host.sessionId;
    const batch = host.bufferedPoints.splice(0, host.bufferedPoints.length);
    host.dirtySnapshot = false;
    host.revision += 1;
    const record = buildCurrentActiveRecord(host);
    const res = await host.storageManager.saveActiveSnapshot(record, batch);
    if (res.ok) {
      host.lastFlushAtMs = Date.now();
    } else if (host.sessionId === flushSessionId) {
      if (batch.length > 0) {
        host.bufferedPoints.unshift(...batch);
      }
      host.dirtySnapshot = true;
    }
    host.emit();
  } finally {
    host.flushInFlight = false;
    if (host.flushPending) {
      host.flushPending = false;
      void runFlushActiveSnapshot(host);
    }
  }
}

export async function runSaveActivity(
  host: SessionOpsHost,
  opts?: { manualDistanceMeters?: number }
): Promise<SaveActivityResult> {
  if (
    host.isSaving ||
    host.isDiscarding ||
    host.state !== WORKOUT_STATES.FINISHED ||
    !host.sessionId
  ) {
    return { ok: false };
  }
  host.isSaving = true;
  try {
    const endTs = host.finishedAtMs || Date.now();
    const rawManual = opts?.manualDistanceMeters;
    const validManualMeters =
      host.isTimerOnly &&
      typeof rawManual === 'number' &&
      Number.isFinite(rawManual) &&
      rawManual > 0
        ? Math.min(100_000, Math.round(rawManual))
        : 0;
    const finalDistanceMeters = validManualMeters > 0 ? validManualMeters : host.movingDistanceMeters;
    const record = createCompletedActivityRecord({
      sessionId: host.sessionId,
      activityMode: host.activityMode,
      startedAtMs: host.startedAtMs,
      finishedAtMs: host.finishedAtMs,
      movingTimeMs: host.computeMovingTimeMs(endTs),
      paceTimeMs: host.computePaceTimeMs(endTs),
      elapsedTimeMs: host.computeElapsedTimeMs(endTs),
      movingDistanceMeters: finalDistanceMeters,
      distanceSource: validManualMeters > 0 ? 'manual' : 'gps',
      maxSpeedKmh: host.trackProcessor.getMaxSpeedKmh(),
      config: host.config,
      stepCounter: host.stepCounter,
      laps: host.laps,
      elevationGainMeters: host.elevationTracker.getGainMeters(),
      effortRating: host.effortRating,
      bodyFeel: host.bodyFeel ?? null,
      runContext: host.runContext ?? 'normal',
      runIntent: host.runIntent ?? 'general',
      shoeId: host.shoeId ?? null,
      notes: host.notes ?? null,
      runWalkConfig: host.runWalkConfig,
      intervalSplits: host.intervalSplits,
      phaseSummary: host.phaseSummary,
      trackPoints: host.trackPoints,
    });
    const res = await host.storageManager.saveCompletedActivity(record);
    if (res.ok) {
      host.savedActivities = await host.storageManager.listCompletedActivities({
        includeSegments: false,
      });
      host.historyVersion += 1;
      host.resetSessionFields();
      host.state =
        host.gpsPermissionStatus === 'granted' && host.gpsSupported
          ? WORKOUT_STATES.READY
          : WORKOUT_STATES.IDLE;
      if (host.state === WORKOUT_STATES.READY) {
        host.startGpsWatcher();
      }
      const isId = host.audioManager.resolveVoicePackLang?.() === 'id';
      host.showBanner(
        {
          eventType: 'SAVED',
          tone: 'good',
          title: isId ? 'Aktivitas Tersimpan' : 'Activity Saved',
          detail: isId ? 'Sesi latihan tersimpan di penyimpanan HP.' : 'Workout saved to local storage.',
        },
        3500
      );
      host.emit();
      return { ok: true, activity: record };
    }
    host.emit();
    return { ok: false, error: res.status?.lastError };
  } finally {
    host.isSaving = false;
  }
}

export async function runDiscardActivity(host: SessionOpsHost): Promise<void> {
  if (host.isDiscarding || host.isSaving) return;
  host.isDiscarding = true;
  try {
    const targetId = host.sessionId;
    host.stopTimers();
    host.audioManager.stopAll?.({ includeMetronome: true });
    await host.wakeLock.release();
    await host.storageManager.discardActiveSession(targetId);
    host.resetSessionFields();
    host.state =
      host.gpsPermissionStatus === 'granted' && host.gpsSupported
        ? WORKOUT_STATES.READY
        : WORKOUT_STATES.IDLE;
    if (host.state === WORKOUT_STATES.READY) {
      host.startGpsWatcher();
    }
    host.emit();
  } finally {
    host.isDiscarding = false;
  }
}

export async function runRecoverSession(
  host: SessionOpsHost,
  action: RecoveryAction
): Promise<void> {
  if (host.isRecovering) return;
  const recovery = host.pendingRecovery;
  if (!recovery) return;
  host.isRecovering = true;
  host.pendingRecovery = null;
  try {
    if (recovery.corrupted || action === 'discard' || !recovery.session) {
      await host.storageManager.discardActiveSession(recovery.session?.sessionId || null);
      host.resetSessionFields();
      host.state =
        host.gpsPermissionStatus === 'granted' && host.gpsSupported
          ? WORKOUT_STATES.READY
          : WORKOUT_STATES.IDLE;
      if (host.state === WORKOUT_STATES.READY) {
        host.startGpsWatcher();
      }
      host.emit();
      return;
    }

    const nowMs = Date.now();
    host.resetSessionFields();
    const h = hydrateRecoveryData(recovery, nowMs);
    if (h.activityMode && h.modeGpsConfig) {
      host.activityMode = h.activityMode;
      host.config = h.modeGpsConfig;
      host.trackProcessor.setConfig(h.modeGpsConfig);
    }
    if (h.runWalkConfig) {
      host.runWalkConfig = h.runWalkConfig;
      host.intervalGuide.configure(h.runWalkConfig);
    }
    if (host.activityMode === ACTIVITY_MODES.WALK) {
      host.stepCounter.initPassiveProbe();
      host.stepCounter.steps = h.recoveredSteps;
      if (h.stepSensorConfirmed) {
        if (host.stepCounter.requiresPermission) {
          // On iOS 13+, page reload drops DeviceMotion permission grant; keep recovered steps but prompt re-permission honestly
          host.stepCounter.sensorConfirmed = false;
          host.stepCounter.status = STEP_SENSOR_STATUS.PROMPT;
        } else {
          host.stepCounter.sensorConfirmed = true;
          host.stepCounter.status = STEP_SENSOR_STATUS.ACTIVE;
        }
      }
    }
    if (host.activityMode === ACTIVITY_MODES.RUN_WALK && h.intervalState) {
      host.intervalGuide.restore(h.intervalState);
      host.intervalSplits = [...host.intervalGuide.intervalSplits];
      host.phaseSummary = computePhaseSummaryFromSplits(host.intervalGuide.intervalSplits);
    }
    if (
      (host.activityMode === ACTIVITY_MODES.INTERVAL ||
        host.activityMode === ACTIVITY_MODES.TEMPO) &&
      h.structuredState
    ) {
      host.structuredGuide.restore(h.structuredState);
      host.intervalSplits = [...host.structuredGuide.splits];
    }

    host.sessionId = h.sessionId;
    host.isTimerOnly = h.isTimerOnly;
    host.startedAtMs = h.startedAtMs;
    host.accumulatedMovingTimeMs = h.accumulatedMovingTimeMs;
    host.accumulatedPausedTimeMs = h.accumulatedPausedTimeMs;
    host.stationaryMs = h.stationaryMs ?? 0;
    host.lastActiveSegmentStartMs = null;
    host.lastPausedAtMs = nowMs;
    host.movingDistanceMeters = h.movingDistanceMeters;
    host.segmentIndex = h.segmentIndex;
    host.laps = h.laps;
    host.lastLapBoundaryMovingMs = h.lastLapBoundaryMovingMs;
    host.lastBreathCheckIndex = h.lastBreathCheckIndex;
    host.lastPacerCheckIndex = h.lastPacerCheckIndex;
    host.lastHydrationCheckIndex = h.lastHydrationCheckIndex;
    host.lastSplitCueIndex = h.lastSplitCueIndex;
    host.goalCoachTracker.restore(h.goalCoachState);
    host.effortRating = h.effortRating;
    host.bodyFeel = h.bodyFeel;
    host.runContext = h.runContext;
    host.runIntent = h.runIntent;
    host.shoeId = h.shoeId;
    host.notes = h.notes;
    host.revision = h.revision;
    host.trackPoints = h.trackPoints;
    host.cachedSegments = h.cachedSegments;
    host.routeVersion += 1;
    host.positionVersion += 1;
    host.pointSeq = h.pointSeq;
    let lastRecoveredAlt: number | null = null;
    for (let i = h.trackPoints.length - 1; i >= 0; i -= 1) {
      const alt = h.trackPoints[i]?.altitudeMeters;
      if (typeof alt === 'number' && Number.isFinite(alt)) {
        lastRecoveredAlt = alt;
        break;
      }
    }
    host.elevationTracker.restore(h.elevationGainMeters, lastRecoveredAlt);
    host.trackProcessor.restoreFromPoints(h.trackPoints);

    if (action === 'save_last' || recovery.session.status === WORKOUT_STATES.FINISHED) {
      host.finishedAtMs = h.finishedAtMs;
      host.state = WORKOUT_STATES.FINISHED;
      host.emit();
      return;
    }

    host.state = WORKOUT_STATES.PAUSED;
    if (host.gpsSupported && !host.isTimerOnly) host.startGpsWatcher();
    host.startTimers();
    const isId = host.audioManager.resolveVoicePackLang?.() === 'id';
    host.showBanner(
      {
        eventType: 'RECOVERED',
        tone: 'warning',
        title: isId ? 'Sesi Dipulihkan (Dijeda)' : 'Session Recovered (Paused)',
        detail: isId
          ? 'Ketuk LANJUT untuk meneruskan lari di segmen baru.'
          : 'Tap RESUME to continue running on a new segment.',
      },
      5000
    );
    host.emit();
  } finally {
    host.isRecovering = false;
  }
}

export function buildWorkoutSnapshot(host: SessionOpsHost): WorkoutSnapshot {
  const nowMs = Date.now();
  const movingTimeMs = host.computeMovingTimeMs(nowMs);
  const elapsedTimeMs = host.computeElapsedTimeMs(nowMs);
  const isRecording = host.state === WORKOUT_STATES.RECORDING;
  const processorDebug = host.trackProcessor.getDebugStats();
  const storageStatus = host.storageManager.getStatus();
  const stepSnap = host.stepCounter.getSnapshot();
  const intervalSnap =
    host.activityMode === ACTIVITY_MODES.RUN_WALK
      ? host.intervalGuide.getSnapshot(movingTimeMs, host.movingDistanceMeters)
      : null;
  const currentPaceSecPerKm = host.trackProcessor.getCurrentPaceSecPerKm(nowMs, isRecording);
  const paceTimeMs = host.computePaceTimeMs(nowMs);
  const averagePaceSecPerKm = calculateAveragePaceSecPerKm(
    paceTimeMs,
    host.movingDistanceMeters,
    host.config
  );
  const elapsedPaceSecPerKm = calculateElapsedPaceSecPerKm(
    elapsedTimeMs,
    host.movingDistanceMeters,
    host.config
  );
  const currentSpeedKmh = host.trackProcessor.getCurrentSpeedKmh(nowMs, isRecording);
  const averageSpeedKmh = calculateSpeedKmh(
    host.movingDistanceMeters,
    paceTimeMs,
    host.config.minDistanceForAvgPaceMeters
  );
  const maxSpeedKmh = host.trackProcessor.getMaxSpeedKmh();
  const structuredSnap =
    host.activityMode === ACTIVITY_MODES.INTERVAL || host.activityMode === ACTIVITY_MODES.TEMPO
      ? host.structuredGuide.getSnapshot(
          movingTimeMs,
          currentPaceSecPerKm,
          host.movingDistanceMeters
        )
      : null;
  const hasActiveRun =
    host.state === WORKOUT_STATES.RECORDING || host.state === WORKOUT_STATES.PAUSED;
  const effectiveGuardrail =
    host.runContext === 'hot' || host.runContext === 'tired'
      ? {
          ...host.paceGuardrail,
          maxPaceSecPerKm: Math.min(900, host.paceGuardrail.maxPaceSecPerKm + 15),
        }
      : host.paceGuardrail;
  const paceGuardrailStatus =
    hasActiveRun && host.paceGuardrail.enabled && host.activityMode === ACTIVITY_MODES.RUN
      ? {
          ...effectiveGuardrail,
          zone: evaluatePaceGuardrailZone(effectiveGuardrail, currentPaceSecPerKm),
        }
      : null;
  const workoutGoalStatus =
    host.workoutGoal.type !== 'none'
      ? computeWorkoutGoalSnapshot(
          host.workoutGoal,
          movingTimeMs,
          host.movingDistanceMeters,
          currentPaceSecPerKm,
          averagePaceSecPerKm
        )
      : null;

  return {
    state: host.state,
    isAutoPaused: host.autoPause.isAutoPaused,
    isTimerOnly: host.isTimerOnly,
    activityMode: host.activityMode,
    runWalkConfig: host.runWalkConfig,
    intervalConfig: host.intervalConfig,
    tempoConfig: host.tempoConfig,
    virtualPacer: host.virtualPacer,
    hydrationAlert: host.hydrationAlert,
    paceGuardrail: host.paceGuardrail,
    paceGuardrailStatus,
    workoutGoal: host.workoutGoal,
    workoutGoalStatus,
    metronome: host.metronome,
    virtualPacerStatus:
      hasActiveRun && host.activityMode === ACTIVITY_MODES.RUN
        ? computeVirtualPacerSnapshot(host.virtualPacer, movingTimeMs, host.movingDistanceMeters)
        : null,
    structuredGuide: structuredSnap,
    elevationGainMeters: host.elevationTracker.getGainMeters(),
    bestLap: findBestLap(host.laps),
    gpsSupported: host.gpsSupported,
    gpsPermissionStatus: host.gpsPermissionStatus,
    gpsError: host.gpsError,
    gpsStale:
      !host.isTimerOnly &&
      host.gpsSupported &&
      host.gpsPermissionStatus !== 'denied' &&
      host.lastGpsUpdateMs !== null &&
      nowMs - host.lastGpsUpdateMs > 15000,
    gpsSignalState: host.trackProcessor.signalState,
    motionState: host.trackProcessor.motionState,
    locomotionState: host.trackProcessor.locomotionState,
    preciseLocationSuspectedOff: host.trackProcessor.preciseLocationSuspectedOff,
    accuracyMeters: host.accuracyMeters,
    accuracyLevel: host.accuracyLevel,
    lastGpsUpdateMs: host.lastGpsUpdateMs,
    userPosition: host.userPosition,
    isOnline: host.isOnline,
    wakeLockSupported: host.wakeLock.supported,
    wakeLockActive: host.wakeLock.active,
    wakeLockNotice: host.wakeLock.notice,
    bannerNotice: host.bannerNotice,
    pendingRecovery: host.pendingRecovery,
    sessionId: host.sessionId,
    startedAtMs: host.startedAtMs,
    finishedAtMs: host.finishedAtMs,
    movingDistanceMeters: host.movingDistanceMeters,
    movingTimeMs,
    elapsedTimeMs,
    currentPaceSecPerKm,
    averagePaceSecPerKm,
    elapsedPaceSecPerKm,
    currentSpeedKmh,
    averageSpeedKmh,
    maxSpeedKmh,
    laps: host.laps,
    intervalGuide: intervalSnap,
    intervalSplits: host.state === WORKOUT_STATES.FINISHED ? host.intervalSplits : intervalSnap?.intervalSplits || structuredSnap?.splits || [],
    phaseSummary: host.state === WORKOUT_STATES.FINISHED ? host.phaseSummary : intervalSnap?.phaseSummary || null,
    effortRating: host.effortRating,
    bodyFeel: host.bodyFeel ?? null,
    runContext: host.runContext ?? 'normal',
    runIntent: host.runIntent ?? 'general',
    shoeId: host.shoeId ?? null,
    notes: host.notes ?? null,
    steps: stepSnap.steps,
    stepSensor: stepSnap,
    segments: host.cachedSegments,
    routeVersion: host.routeVersion,
    positionVersion: host.positionVersion,
    historyVersion: host.historyVersion,
    pointCount: host.trackPoints.length,
    feedbackPreferences: host.audioManager.getPreferences(),
    uiPreferences: host.uiPreferences,
    feedbackCapabilities: host.audioManager.getCapabilities(),
    storageStatus,
    savedActivities: host.savedActivities,
    debugStats: {
      ...processorDebug,
      gpsAccuracyMeters: host.accuracyMeters,
      lastGpsUpdateMs: host.lastGpsUpdateMs,
      recordingState: host.state,
      totalDistanceMeters: host.movingDistanceMeters,
      storageStatus: storageStatus.status,
      lastSavedAtMs: storageStatus.lastSavedAtMs,
    },
  };
}
