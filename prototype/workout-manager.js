/**
 * Workout State Manager & Session Coordinator
 * States: IDLE -> READY -> RECORDING <-> PAUSED -> FINISHED
 * Guarantees:
 *   - No duplicate GPS watchers or timers
 *   - Strict separation of Moving Time and Elapsed Time (timestamp-based)
 *   - Screen Wake Lock with visibilitychange re-acquisition & honest fallback
 *   - Periodic auto-save (5000ms) + immediate flush on critical transitions
 *   - Non-destructive crash/refresh recovery
 */

import {
  ACCURACY_LEVELS,
  DEFAULT_GPS_CONFIG,
  GPS_ERROR_CODES,
  GpsTrackProcessor,
  GpsWatcher,
  calculateAveragePaceSecPerKm,
  getGpsConfigForMode,
} from './gps-engine.js';
import { AudioHapticManager, WORKOUT_EVENTS } from './audio-manager.js';
import { StorageManager } from './storage-manager.js';
import { STEP_SENSOR_STATUS, StepCounterEngine } from './step-counter.js';
import {
  ACTIVITY_MODES,
  DEFAULT_RUN_WALK_CONFIG,
  INTERVAL_PHASES,
  IntervalGuideEngine,
  computePhaseSummaryFromSplits,
  normalizeRunWalkConfig,
} from './interval-guide.js';

export const WORKOUT_STATES = Object.freeze({
  IDLE: 'IDLE',
  READY: 'READY',
  RECORDING: 'RECORDING',
  PAUSED: 'PAUSED',
  FINISHED: 'FINISHED',
});

const VALID_TRANSITIONS = Object.freeze({
  [WORKOUT_STATES.IDLE]: [WORKOUT_STATES.READY],
  [WORKOUT_STATES.READY]: [WORKOUT_STATES.IDLE, WORKOUT_STATES.RECORDING],
  [WORKOUT_STATES.RECORDING]: [WORKOUT_STATES.PAUSED, WORKOUT_STATES.FINISHED],
  [WORKOUT_STATES.PAUSED]: [WORKOUT_STATES.RECORDING, WORKOUT_STATES.FINISHED],
  [WORKOUT_STATES.FINISHED]: [WORKOUT_STATES.IDLE, WORKOUT_STATES.READY],
});

export function canTransition(fromState, toState) {
  const allowed = VALID_TRANSITIONS[fromState];
  return Array.isArray(allowed) && allowed.includes(toState);
}

function generateSessionId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `run_${Date.now()}_${Math.random().toString(16).slice(2, 10)}`;
}

export function formatPaceShort(secPerKm) {
  if (!Number.isFinite(secPerKm) || secPerKm <= 0 || secPerKm > 3600) {
    return '--:--';
  }
  const totalSec = Math.round(secPerKm);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export class WorkoutManager {
  constructor(options = {}) {
    this.config = { ...DEFAULT_GPS_CONFIG, ...(options.config || {}) };
    this.autoSaveIntervalMs = options.autoSaveIntervalMs || 5000;
    this.uiTickIntervalMs = options.uiTickIntervalMs || 500;

    this.gpsWatcher = options.gpsWatcher || new GpsWatcher(this.config);
    this.trackProcessor = new GpsTrackProcessor(this.config);
    this.audioManager = options.audioManager || new AudioHapticManager();
    this.storageManager = options.storageManager || new StorageManager();
    this.stepCounter =
      options.stepCounter ||
      new StepCounterEngine({
        onStep: () => {
          this.dirtySnapshot = true;
          this.#emit();
        },
        onStatusChange: () => {
          this.#emit();
        },
      });
    this.intervalGuide = new IntervalGuideEngine(DEFAULT_RUN_WALK_CONFIG);

    this.activityMode = ACTIVITY_MODES.RUN;
    this.runWalkConfig = { ...DEFAULT_RUN_WALK_CONFIG };

    this.listeners = new Set();
    this.uiTickTimerId = null;
    this.autoSaveTimerId = null;
    this.gpsWatchdogTimerId = null;
    this.lastGpsNudgeMs = 0;
    this.lastGpsRestartMs = 0;
    this.wakeLockSentinel = null;
    this.bannerTimerId = null;

    this.state = WORKOUT_STATES.IDLE;
    this.gpsSupported = this.gpsWatcher.isSupported();
    this.gpsPermissionStatus = this.gpsSupported ? 'prompt' : 'unsupported';
    this.gpsError = null;
    this.accuracyMeters = null;
    this.accuracyLevel = ACCURACY_LEVELS.UNAVAILABLE;
    this.lastGpsUpdateMs = null;
    this.userPosition = null; // { lat, lng, accuracy, timestampMs }

    this.isOnline =
      typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
        ? navigator.onLine
        : true;

    this.wakeLockSupported =
      typeof navigator !== 'undefined' &&
      'wakeLock' in navigator &&
      typeof navigator.wakeLock?.request === 'function';
    this.wakeLockActive = false;
    this.wakeLockNotice = null;

    this.bannerNotice = null;
    this.pendingRecovery = null;
    this.savedActivities = [];
    this.historyVersion = 0;
    this.isSaving = false;
    this.isDiscarding = false;
    this.uiPreferences = {
      countdownEnabled: false,
      daylightMode: false,
      focusMetricsMode: false,
      talkTestEnabled: true,
    };

    this.#resetSessionFields();
  }

  #resetSessionFields() {
    this.sessionId = null;
    this.startedAtMs = null;
    this.finishedAtMs = null;
    this.lastActiveSegmentStartMs = null;
    this.lastPausedAtMs = null;
    this.accumulatedMovingTimeMs = 0;
    this.accumulatedPausedTimeMs = 0;
    this.movingDistanceMeters = 0;
    this.segmentIndex = 0;
    this.pointSeq = 0;
    this.laps = [];
    this.lastLapBoundaryMovingMs = 0;
    this.intervalSplits = [];
    this.phaseSummary = null;
    this.effortRating = null;
    this.lastBreathCheckIndex = 0;
    this.revision = 0;
    this.dirtySnapshot = false;

    this.trackPoints = [];       // All accepted points in memory for UI & Summary
    this.bufferedPoints = [];    // Delta points waiting to be flushed to IndexedDB
    this.cachedSegments = [];
    this.routeVersion = (this.routeVersion || 0) + 1;
    this.positionVersion = (this.positionVersion || 0) + 1;
    this.trackProcessor.reset();
    this.intervalGuide?.reset();
    this.stepCounter?.stopAndReset();
  }

  #getCurrentPhaseType() {
    if (this.activityMode === ACTIVITY_MODES.WALK) {
      return INTERVAL_PHASES.WALK;
    }
    if (this.activityMode === ACTIVITY_MODES.RUN_WALK) {
      const p = this.intervalGuide.phase;
      if (p === INTERVAL_PHASES.WALK || p === INTERVAL_PHASES.COOLDOWN) {
        return p;
      }
      return INTERVAL_PHASES.RUN;
    }
    return INTERVAL_PHASES.RUN;
  }

  #appendPointToCachedSegments(pt) {
    const lastSeg = this.cachedSegments[this.cachedSegments.length - 1];
    const pointSummary = {
      lat: pt.lat,
      lng: pt.lng,
      accuracy: pt.accuracy,
      timestampMs: pt.timestampMs,
      cumulativeDistanceMeters: pt.cumulativeDistanceMeters,
      phaseType: pt.phaseType || INTERVAL_PHASES.RUN,
    };
    if (lastSeg && lastSeg.segmentIndex === pt.segmentIndex) {
      lastSeg.points.push(pointSummary);
    } else {
      this.cachedSegments.push({
        segmentIndex: pt.segmentIndex,
        points: [pointSummary],
      });
    }
    this.routeVersion += 1;
  }

  subscribe(listener) {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  #emit() {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  #showBanner(notice, durationMs = 4500) {
    if (!notice) return;
    if (this.bannerTimerId !== null) {
      clearTimeout(this.bannerTimerId);
      this.bannerTimerId = null;
    }
    this.bannerNotice = notice;
    this.#emit();
    if (durationMs > 0) {
      this.bannerTimerId = setTimeout(() => {
        this.bannerNotice = null;
        this.bannerTimerId = null;
        this.#emit();
      }, durationMs);
    }
  }

  #computeMovingTimeMs(nowMs = Date.now()) {
    if (this.state === WORKOUT_STATES.RECORDING && this.lastActiveSegmentStartMs !== null) {
      return Math.max(
        0,
        this.accumulatedMovingTimeMs + (nowMs - this.lastActiveSegmentStartMs)
      );
    }
    return Math.max(0, this.accumulatedMovingTimeMs);
  }

  #computeElapsedTimeMs(nowMs = Date.now()) {
    if (this.startedAtMs === null) return 0;
    if (this.state === WORKOUT_STATES.FINISHED && this.finishedAtMs !== null) {
      return Math.max(this.#computeMovingTimeMs(nowMs), this.finishedAtMs - this.startedAtMs);
    }
    return Math.max(this.#computeMovingTimeMs(nowMs), nowMs - this.startedAtMs);
  }

  async init() {
    await this.storageManager.init();
    const prefs = await this.storageManager.loadPreferences();
    this.audioManager.setPreferences(prefs);
    this.uiPreferences = {
      countdownEnabled: Boolean(prefs.countdownEnabled),
      daylightMode: Boolean(prefs.daylightMode),
      focusMetricsMode: Boolean(prefs.focusMetricsMode),
      talkTestEnabled:
        typeof prefs.talkTestEnabled === 'boolean' ? prefs.talkTestEnabled : true,
    };
    const validModes = new Set(Object.values(ACTIVITY_MODES));
    this.activityMode = validModes.has(prefs.activityMode)
      ? prefs.activityMode
      : ACTIVITY_MODES.RUN;
    this.runWalkConfig = normalizeRunWalkConfig(
      prefs.runWalkConfig,
      DEFAULT_RUN_WALK_CONFIG
    );
    this.intervalGuide.configure(this.runWalkConfig);
    const modeGpsConfig = getGpsConfigForMode(this.activityMode);
    this.config = modeGpsConfig;
    this.trackProcessor.setConfig(modeGpsConfig);
    if (this.activityMode === ACTIVITY_MODES.WALK) {
      this.stepCounter.initPassiveProbe();
    }
    this.savedActivities = await this.storageManager.listCompletedActivities();
    this.historyVersion += 1;

    const pending = await this.storageManager.loadPendingSession();
    if (pending && pending.corrupted) {
      this.pendingRecovery = { corrupted: true, error: pending.error };
    } else if (pending && pending.session) {
      this.pendingRecovery = pending;
    }

    this.#bindPlatformListeners();

    if (!this.gpsSupported) {
      this.gpsPermissionStatus = 'unsupported';
      this.gpsError = {
        code: GPS_ERROR_CODES.UNSUPPORTED,
        message: 'This browser does not support the Geolocation API.',
      };
      this.#emit();
      return;
    }

    const permState = await this.gpsWatcher.checkPermissionState();
    if (permState === 'granted') {
      this.gpsPermissionStatus = 'granted';
      this.#startGpsWatcher();
    } else if (permState === 'denied') {
      this.gpsPermissionStatus = 'denied';
      this.gpsError = {
        code: GPS_ERROR_CODES.PERMISSION_DENIED,
        message:
          'Location permission is denied in browser settings. Enable location access to use the tracker.',
      };
    }

    this.#emit();
  }

  #bindPlatformListeners() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    window.addEventListener('online', () => {
      this.isOnline = true;
      this.#emit();
    });

    window.addEventListener('offline', () => {
      this.isOnline = false;
      this.#emit();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        if (
          this.state === WORKOUT_STATES.RECORDING ||
          this.state === WORKOUT_STATES.PAUSED
        ) {
          this.#flushActiveSnapshot('visibility_hidden');
        }
      } else if (document.visibilityState === 'visible') {
        if (this.state === WORKOUT_STATES.RECORDING) {
          this.#acquireWakeLock();
        }
        if (
          this.gpsSupported &&
          this.gpsPermissionStatus !== 'denied' &&
          this.gpsPermissionStatus !== 'prompt'
        ) {
          this.gpsWatcher.restart?.();
          this.gpsWatcher.nudge?.();
        }
      }
    });

    window.addEventListener('pagehide', () => {
      if (
        this.state === WORKOUT_STATES.RECORDING ||
        this.state === WORKOUT_STATES.PAUSED
      ) {
        this.#flushActiveSnapshot('pagehide');
      }
    });

    window.addEventListener('beforeunload', (e) => {
      if (
        this.state === WORKOUT_STATES.RECORDING ||
        this.state === WORKOUT_STATES.PAUSED
      ) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
  }

  requestGpsAccess() {
    if (!this.gpsSupported) {
      this.gpsError = {
        code: GPS_ERROR_CODES.UNSUPPORTED,
        message: 'This browser or device does not support GPS tracking.',
      };
      this.#emit();
      return;
    }

    this.gpsError = null;
    this.gpsPermissionStatus = 'checking';
    this.#startGpsWatcher();
    this.#emit();
  }

  #startGpsWatchdog() {
    if (this.gpsWatchdogTimerId !== null) {
      clearInterval(this.gpsWatchdogTimerId);
      this.gpsWatchdogTimerId = null;
    }
    this.gpsWatchdogTimerId = setInterval(() => {
      this.#checkGpsWatchdog(Date.now());
    }, 3000);
  }

  #stopGpsWatchdog() {
    if (this.gpsWatchdogTimerId !== null) {
      clearInterval(this.gpsWatchdogTimerId);
      this.gpsWatchdogTimerId = null;
    }
  }

  #checkGpsWatchdog(nowMs = Date.now()) {
    if (
      !this.gpsSupported ||
      this.gpsPermissionStatus === 'denied' ||
      this.gpsPermissionStatus === 'prompt' ||
      this.state === WORKOUT_STATES.FINISHED
    ) {
      return;
    }

    const silentMs = this.lastGpsUpdateMs !== null ? nowMs - this.lastGpsUpdateMs : 0;
    if (silentMs >= 12000 && nowMs - this.lastGpsRestartMs >= 12000) {
      this.lastGpsRestartMs = nowMs;
      this.gpsWatcher.restart?.();
      this.lastGpsNudgeMs = nowMs;
      this.gpsWatcher.nudge?.();
    } else if (silentMs >= 6000 && nowMs - this.lastGpsNudgeMs >= 5000) {
      this.lastGpsNudgeMs = nowMs;
      this.gpsWatcher.nudge?.();
    }
  }

  #startGpsWatcher() {
    this.gpsWatcher.start(
      (rawPos) => this.#handleGpsPosition(rawPos),
      (err) => this.#handleGpsError(err)
    );
    this.#startGpsWatchdog();
  }

  #handleGpsError(err) {
    this.gpsError = err;
    if (err.code === GPS_ERROR_CODES.PERMISSION_DENIED) {
      this.gpsPermissionStatus = 'denied';
      this.#stopGpsWatchdog();
      if (this.state === WORKOUT_STATES.RECORDING) {
        // Safely pause workout if user revokes permission mid-run so recorded points are preserved
        this.pauseWorkout();
      } else if (this.state === WORKOUT_STATES.READY) {
        this.state = WORKOUT_STATES.IDLE;
      }
    } else if (
      err.code === GPS_ERROR_CODES.POSITION_UNAVAILABLE ||
      err.code === GPS_ERROR_CODES.TIMEOUT
    ) {
      // Do NOT stop an active workout when GPS drops temporarily (tunnel / cloud cover)
      this.accuracyLevel = ACCURACY_LEVELS.UNAVAILABLE;
    }
    this.#emit();
  }

  #handleGpsPosition(rawPos) {
    const nowMs = Date.now();
    this.gpsError = null;

    const isGoodEnoughToStart =
      Number.isFinite(rawPos.accuracy) &&
      rawPos.accuracy <= this.config.maxAcceptedAccuracyMeters;

    if (this.state === WORKOUT_STATES.IDLE) {
      if (isGoodEnoughToStart && canTransition(this.state, WORKOUT_STATES.READY)) {
        this.gpsPermissionStatus = 'granted';
        this.state = WORKOUT_STATES.READY;
      } else {
        this.gpsPermissionStatus = 'acquiring';
      }
    } else {
      this.gpsPermissionStatus = 'granted';
    }

    const isRecording = this.state === WORKOUT_STATES.RECORDING;
    const movingTimeMs = this.#computeMovingTimeMs(nowMs);

    const result = this.trackProcessor.processPosition(rawPos, {
      isRecording,
      segmentIndex: this.segmentIndex,
      movingTimeMs,
      receivedAtMs: nowMs,
      existingLaps: this.laps,
      lastLapBoundaryMovingMs: this.lastLapBoundaryMovingMs,
    });

    if (result.reason !== 'invalid' && result.reason !== 'duplicate') {
      this.accuracyMeters = rawPos.accuracy;
      this.accuracyLevel = result.accuracyLevel;
      this.lastGpsUpdateMs = nowMs;

      if (
        isGoodEnoughToStart ||
        rawPos.accuracy <= 65 ||
        (this.state === WORKOUT_STATES.IDLE && !this.userPosition)
      ) {
        this.userPosition = {
          lat: rawPos.lat,
          lng: rawPos.lng,
          accuracy: rawPos.accuracy,
          timestampMs: rawPos.timestampMs,
        };
        this.positionVersion += 1;
      }
    }

    if (result.accepted && isRecording) {
      const pointWithSeq = {
        sessionId: this.sessionId,
        seq: this.pointSeq,
        segmentIndex: result.point.segmentIndex,
        phaseType: this.#getCurrentPhaseType(),
        lat: result.point.lat,
        lng: result.point.lng,
        accuracy: result.point.accuracy,
        timestampMs: result.point.timestampMs,
        cumulativeDistanceMeters: result.point.cumulativeDistanceMeters,
        movingTimeMs: result.point.movingTimeMs,
      };
      this.pointSeq += 1;
      this.trackPoints.push(pointWithSeq);
      this.bufferedPoints.push(pointWithSeq);
      this.#appendPointToCachedSegments(pointWithSeq);
      this.movingDistanceMeters = result.point.cumulativeDistanceMeters;
      this.dirtySnapshot = true;

      if (result.newLaps && result.newLaps.length > 0) {
        this.lastLapBoundaryMovingMs = result.updatedBoundaryMovingMs;
        for (const lap of result.newLaps) {
          this.laps.push(lap);
          const feedback = this.audioManager.dispatch(WORKOUT_EVENTS.KILOMETER_COMPLETED, {
            lapNumber: lap.lapNumber,
            splitPaceSecPerKm: lap.splitPaceSecPerKm,
            splitPaceLabel: formatPaceShort(lap.splitPaceSecPerKm),
          });
          if (feedback.visualNotice) {
            this.#showBanner(feedback.visualNotice, 5000);
          }
        }
        this.#flushActiveSnapshot('auto_lap');
      }
    }

    this.#emit();
  }

  async #acquireWakeLock() {
    if (!this.wakeLockSupported) {
      this.wakeLockActive = false;
      this.wakeLockNotice =
        'Screen Wake Lock is not supported by this browser. Keep your screen on while running.';
      return;
    }
    if (this.wakeLockSentinel) return;
    try {
      this.wakeLockSentinel = await navigator.wakeLock.request('screen');
      this.wakeLockActive = true;
      this.wakeLockNotice = null;
      this.wakeLockSentinel.addEventListener('release', () => {
        this.wakeLockSentinel = null;
        this.wakeLockActive = false;
        this.#emit();
      });
    } catch {
      this.wakeLockActive = false;
      this.wakeLockNotice =
        'System prevented keeping the screen awake. Keep your screen on while running.';
    }
    this.#emit();
  }

  async #releaseWakeLock() {
    if (this.wakeLockSentinel) {
      try {
        await this.wakeLockSentinel.release();
      } catch {
        // Ignore release error
      }
      this.wakeLockSentinel = null;
    }
    this.wakeLockActive = false;
  }

  #checkTalkTestReminder(nowMs) {
    if (
      this.state !== WORKOUT_STATES.RECORDING ||
      !this.uiPreferences.talkTestEnabled ||
      this.activityMode === ACTIVITY_MODES.RUN_WALK
    ) {
      return;
    }
    const movingMs = this.#computeMovingTimeMs(nowMs);
    const checkIndex = Math.floor(movingMs / 600000); // Every 10 minutes
    if (checkIndex > this.lastBreathCheckIndex) {
      this.lastBreathCheckIndex = checkIndex;
      const feedback = this.audioManager.dispatch(WORKOUT_EVENTS.BREATH_CHECK);
      if (feedback.visualNotice) {
        this.#showBanner(feedback.visualNotice, 4500);
      }
      this.dirtySnapshot = true;
    }
  }

  #startTimers() {
    this.#stopTimers();
    this.uiTickTimerId = setInterval(() => {
      const nowMs = Date.now();
      if (this.state === WORKOUT_STATES.RECORDING) {
        if (this.activityMode === ACTIVITY_MODES.RUN_WALK) {
          this.#tickIntervalGuide(nowMs);
        } else {
          this.#checkTalkTestReminder(nowMs);
        }
      }
      this.#emit();
    }, this.uiTickIntervalMs);

    this.autoSaveTimerId = setInterval(() => {
      if (this.dirtySnapshot || this.bufferedPoints.length > 0) {
        this.#flushActiveSnapshot('periodic');
      }
    }, this.autoSaveIntervalMs);
  }

  #handleIntervalCues(cues = [], phaseChanged = false) {
    if (!Array.isArray(cues) || cues.length === 0) return;

    for (const cue of cues) {
      if (cue.type === 'COUNTDOWN_TICK') {
        this.audioManager.playCountdownTick(cue.step);
      } else if (cue.type === 'PHASE_SWITCH') {
        const eventType =
          cue.phase === INTERVAL_PHASES.COOLDOWN
            ? WORKOUT_EVENTS.PHASE_COOLDOWN
            : cue.phase === INTERVAL_PHASES.WALK
              ? WORKOUT_EVENTS.PHASE_WALK
              : WORKOUT_EVENTS.PHASE_RUN;
        const feedback = this.audioManager.dispatch(eventType, {
          round: cue.round,
          durationSec: cue.durationSec,
        });
        if (feedback.visualNotice) {
          this.#showBanner(feedback.visualNotice, 4000);
        }
        // Periodic Talk Test cue in Run-Walk every 3 rounds (queued cleanly after PHASE_RUN)
        if (
          this.uiPreferences.talkTestEnabled &&
          cue.phase === INTERVAL_PHASES.RUN &&
          cue.round > 1 &&
          (cue.round - 1) % 3 === 0
        ) {
          this.audioManager.dispatch(WORKOUT_EVENTS.BREATH_CHECK);
        }
      } else if (cue.type === 'COOLDOWN_HALFWAY') {
        const feedback = this.audioManager.dispatch(WORKOUT_EVENTS.COOLDOWN_HALFWAY, {
          remainingSec: cue.remainingSec,
        });
        if (feedback.visualNotice) {
          this.#showBanner(feedback.visualNotice, 3500);
        }
      } else if (cue.type === 'COOLDOWN_COMPLETE') {
        const feedback = this.audioManager.dispatch(WORKOUT_EVENTS.COOLDOWN_COMPLETE);
        if (feedback.visualNotice) {
          this.#showBanner(feedback.visualNotice, 5000);
        }
      } else if (cue.type === 'GUIDE_COMPLETE') {
        const feedback = this.audioManager.dispatch(WORKOUT_EVENTS.GUIDE_COMPLETE);
        if (feedback.visualNotice) {
          this.#showBanner(feedback.visualNotice, 5000);
        }
      }
    }

    if (phaseChanged) {
      this.intervalSplits = [...this.intervalGuide.intervalSplits];
      this.phaseSummary = computePhaseSummaryFromSplits(this.intervalSplits);
      this.dirtySnapshot = true;
      this.#flushActiveSnapshot('phase_switch');
    }
  }

  #tickIntervalGuide(nowMs) {
    const movingMs = this.#computeMovingTimeMs(nowMs);
    const { cues, phaseChanged } = this.intervalGuide.update(
      movingMs,
      this.movingDistanceMeters
    );
    if (cues.length > 0 || phaseChanged) {
      this.#handleIntervalCues(cues, phaseChanged);
    }
  }

  #stopTimers() {
    if (this.uiTickTimerId !== null) {
      clearInterval(this.uiTickTimerId);
      this.uiTickTimerId = null;
    }
    if (this.autoSaveTimerId !== null) {
      clearInterval(this.autoSaveTimerId);
      this.autoSaveTimerId = null;
    }
  }

  #buildActiveSessionRecord(nowMs = Date.now()) {
    const stepSnap = this.stepCounter.getSnapshot();
    return {
      id: 'current',
      schemaVersion: 2,
      activityMode: this.activityMode,
      sessionId: this.sessionId,
      status: this.state,
      startedAtMs: this.startedAtMs,
      finishedAtMs: this.finishedAtMs,
      updatedAtMs: nowMs,
      lastActiveSegmentStartMs: this.lastActiveSegmentStartMs,
      lastPausedAtMs: this.lastPausedAtMs,
      accumulatedMovingTimeMs: this.accumulatedMovingTimeMs,
      accumulatedPausedTimeMs: this.accumulatedPausedTimeMs,
      movingDistanceMeters: this.movingDistanceMeters,
      steps: stepSnap.sensorConfirmed ? stepSnap.steps : 0,
      stepSensorConfirmed: stepSnap.sensorConfirmed,
      segmentIndex: this.segmentIndex,
      pointCount: this.trackPoints.length,
      laps: [...this.laps],
      lastCompletedLapBoundaryMs: this.lastLapBoundaryMovingMs,
      lastBreathCheckIndex: this.lastBreathCheckIndex,
      effortRating: this.effortRating,
      runWalkConfig: { ...this.runWalkConfig },
      intervalState:
        this.activityMode === ACTIVITY_MODES.RUN_WALK
          ? this.intervalGuide.serialize()
          : null,
      revision: (this.revision += 1),
    };
  }

  async #flushActiveSnapshot(_reason = 'manual') {
    if (!this.sessionId) return;
    if (
      this.state !== WORKOUT_STATES.RECORDING &&
      this.state !== WORKOUT_STATES.PAUSED &&
      this.state !== WORKOUT_STATES.FINISHED
    ) {
      return;
    }

    const batch = this.bufferedPoints.splice(0, this.bufferedPoints.length);
    this.dirtySnapshot = false;
    const record = this.#buildActiveSessionRecord();
    const res = await this.storageManager.saveActiveSnapshot(record, batch);
    if (!res.ok && batch.length > 0) {
      // Restore points to front of buffer if write failed so memory keeps everything intact
      this.bufferedPoints.unshift(...batch);
      this.dirtySnapshot = true;
    }
    this.#emit();
  }

  #seedSegmentAnchor(movingTimeMs, nowMs) {
    if (
      !this.userPosition ||
      this.lastGpsUpdateMs === null ||
      nowMs - this.lastGpsUpdateMs > 5000 ||
      this.userPosition.accuracy > this.config.maxAcceptedAccuracyMeters
    ) {
      return;
    }

    const res = this.trackProcessor.seedAnchor(this.userPosition, {
      segmentIndex: this.segmentIndex,
      movingTimeMs,
      receivedAtMs: nowMs,
    });
    if (!res.accepted || !res.point) return;

    const pointWithSeq = {
      sessionId: this.sessionId,
      seq: this.pointSeq,
      segmentIndex: res.point.segmentIndex,
      phaseType: this.#getCurrentPhaseType(),
      lat: res.point.lat,
      lng: res.point.lng,
      accuracy: res.point.accuracy,
      timestampMs: res.point.timestampMs,
      cumulativeDistanceMeters: res.point.cumulativeDistanceMeters,
      movingTimeMs: res.point.movingTimeMs,
    };
    this.pointSeq += 1;
    this.trackPoints.push(pointWithSeq);
    this.bufferedPoints.push(pointWithSeq);
    this.#appendPointToCachedSegments(pointWithSeq);
    this.dirtySnapshot = true;
  }

  startWorkout() {
    if (!canTransition(this.state, WORKOUT_STATES.RECORDING)) return false;

    // Unlock audio directly inside Start user gesture
    this.audioManager.unlockAudio();

    const nowMs = Date.now();
    this.#resetSessionFields();
    this.sessionId = generateSessionId();
    this.startedAtMs = nowMs;
    this.lastActiveSegmentStartMs = nowMs;
    this.state = WORKOUT_STATES.RECORDING;
    this.dirtySnapshot = true;

    if (this.activityMode === ACTIVITY_MODES.WALK) {
      this.stepCounter.startCounting(0);
    }

    let initialInterval = null;
    if (this.activityMode === ACTIVITY_MODES.RUN_WALK) {
      this.intervalGuide.configure(this.runWalkConfig);
      initialInterval = this.intervalGuide.start(0, 0);
    }

    this.#seedSegmentAnchor(0, nowMs);
    this.#startGpsWatcher();
    this.#startTimers();
    this.#acquireWakeLock();

    const feedback = this.audioManager.dispatch(WORKOUT_EVENTS.WORKOUT_STARTED, {
      activityMode: this.activityMode,
      initialPhase: initialInterval?.phase,
      durationSec: initialInterval?.durationSec,
    });
    if (feedback.visualNotice) {
      this.#showBanner(feedback.visualNotice, 3500);
    }

    this.#flushActiveSnapshot('start');
    this.#emit();
    return true;
  }

  pauseWorkout() {
    if (!canTransition(this.state, WORKOUT_STATES.PAUSED)) return false;

    const nowMs = Date.now();
    if (this.lastActiveSegmentStartMs !== null) {
      this.accumulatedMovingTimeMs += Math.max(0, nowMs - this.lastActiveSegmentStartMs);
      this.lastActiveSegmentStartMs = null;
    }
    this.lastPausedAtMs = nowMs;
    this.state = WORKOUT_STATES.PAUSED;
    this.dirtySnapshot = true;

    if (this.activityMode === ACTIVITY_MODES.WALK) {
      this.stepCounter.pauseCounting();
    }

    // Keep gpsWatcher warm so user dot & accuracy stay ready without cold-start delay on resume
    const feedback = this.audioManager.dispatch(WORKOUT_EVENTS.WORKOUT_PAUSED);
    if (feedback.visualNotice) {
      this.#showBanner(feedback.visualNotice, 3000);
    }

    this.#flushActiveSnapshot('pause');
    this.#emit();
    return true;
  }

  resumeWorkout() {
    if (!canTransition(this.state, WORKOUT_STATES.RECORDING)) return false;

    this.audioManager.unlockAudio();
    const nowMs = Date.now();
    if (this.lastPausedAtMs !== null) {
      this.accumulatedPausedTimeMs += Math.max(0, nowMs - this.lastPausedAtMs);
      this.lastPausedAtMs = null;
    }
    this.lastActiveSegmentStartMs = nowMs;
    this.segmentIndex += 1;
    this.trackProcessor.startNewSegment();
    this.state = WORKOUT_STATES.RECORDING;
    this.dirtySnapshot = true;

    if (this.activityMode === ACTIVITY_MODES.WALK) {
      this.stepCounter.resumeCounting();
    }

    this.#seedSegmentAnchor(this.#computeMovingTimeMs(nowMs), nowMs);
    if (this.gpsSupported) {
      this.#startGpsWatcher();
    }
    this.#acquireWakeLock();

    const feedback = this.audioManager.dispatch(WORKOUT_EVENTS.WORKOUT_RESUMED);
    if (feedback.visualNotice) {
      this.#showBanner(feedback.visualNotice, 3000);
    }

    this.#flushActiveSnapshot('resume');
    this.#emit();
    return true;
  }

  finishWorkout() {
    if (!canTransition(this.state, WORKOUT_STATES.FINISHED)) return false;

    const nowMs = Date.now();
    if (
      this.state === WORKOUT_STATES.RECORDING &&
      this.lastActiveSegmentStartMs !== null
    ) {
      this.accumulatedMovingTimeMs += Math.max(0, nowMs - this.lastActiveSegmentStartMs);
      this.lastActiveSegmentStartMs = null;
    } else if (this.state === WORKOUT_STATES.PAUSED && this.lastPausedAtMs !== null) {
      this.accumulatedPausedTimeMs += Math.max(0, nowMs - this.lastPausedAtMs);
      this.lastPausedAtMs = null;
    }

    if (this.activityMode === ACTIVITY_MODES.WALK) {
      this.stepCounter.pauseCounting();
    }

    this.finishedAtMs = nowMs;
    this.state = WORKOUT_STATES.FINISHED;
    this.dirtySnapshot = true;

    this.#stopTimers();
    this.#releaseWakeLock();

    const finalMovingMs = this.#computeMovingTimeMs(nowMs);
    if (this.activityMode === ACTIVITY_MODES.RUN_WALK) {
      const finalized = this.intervalGuide.finalize(
        finalMovingMs,
        this.movingDistanceMeters
      );
      this.intervalSplits = finalized.intervalSplits;
      this.phaseSummary = finalized.phaseSummary;
    }

    const averagePaceSecPerKm = calculateAveragePaceSecPerKm(
      finalMovingMs,
      this.movingDistanceMeters,
      this.config
    );

    const feedback = this.audioManager.dispatch(WORKOUT_EVENTS.WORKOUT_FINISHED, {
      distanceMeters: this.movingDistanceMeters,
      averagePaceSecPerKm,
    });
    if (feedback.visualNotice) {
      this.#showBanner(feedback.visualNotice, 4500);
    }

    this.#flushActiveSnapshot('finish');
    this.#emit();
    return true;
  }

  #buildSegmentsFromPoints(points) {
    const segMap = new Map();
    for (const pt of points) {
      if (!segMap.has(pt.segmentIndex)) {
        segMap.set(pt.segmentIndex, []);
      }
      segMap.get(pt.segmentIndex).push({
        lat: pt.lat,
        lng: pt.lng,
        accuracy: pt.accuracy,
        timestampMs: pt.timestampMs,
        cumulativeDistanceMeters: pt.cumulativeDistanceMeters,
        phaseType: pt.phaseType || INTERVAL_PHASES.RUN,
      });
    }
    return Array.from(segMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([segmentIndex, segPoints]) => ({ segmentIndex, points: segPoints }));
  }

  async saveActivity() {
    if (this.isSaving || this.state !== WORKOUT_STATES.FINISHED || !this.sessionId) {
      return { ok: false };
    }

    this.isSaving = true;
    try {
      const movingTimeMs = this.#computeMovingTimeMs(this.finishedAtMs || Date.now());
      const elapsedTimeMs = this.#computeElapsedTimeMs(this.finishedAtMs || Date.now());
      const averagePaceSecPerKm = calculateAveragePaceSecPerKm(
        movingTimeMs,
        this.movingDistanceMeters,
        this.config
      );
      const stepSnap = this.stepCounter.getSnapshot();

      const record = {
        id: this.sessionId,
        schemaVersion: 2,
        activityMode: this.activityMode,
        startedAtMs: this.startedAtMs,
        finishedAtMs: this.finishedAtMs || Date.now(),
        savedAtMs: Date.now(),
        movingTimeMs,
        elapsedTimeMs,
        distanceMeters: this.movingDistanceMeters,
        averagePaceSecPerKm,
        steps:
          this.activityMode === ACTIVITY_MODES.WALK && stepSnap.sensorConfirmed
            ? stepSnap.steps
            : null,
        stepSource:
          this.activityMode === ACTIVITY_MODES.WALK && stepSnap.sensorConfirmed
            ? 'device_motion'
            : 'unavailable',
        laps: [...this.laps],
        effortRating: this.effortRating || null,
        runWalkConfig:
          this.activityMode === ACTIVITY_MODES.RUN_WALK
            ? { ...this.runWalkConfig }
            : null,
        intervalSplits:
          this.activityMode === ACTIVITY_MODES.RUN_WALK
            ? [...this.intervalSplits]
            : [],
        phaseSummary:
          this.activityMode === ACTIVITY_MODES.RUN_WALK ? this.phaseSummary : null,
        segments: this.#buildSegmentsFromPoints(this.trackPoints),
      };

      const res = await this.storageManager.saveCompletedActivity(record);
      if (res.ok) {
        this.savedActivities = await this.storageManager.listCompletedActivities();
        this.historyVersion += 1;
        this.#resetSessionFields();
        this.state =
          this.gpsPermissionStatus === 'granted' && this.gpsSupported
            ? WORKOUT_STATES.READY
            : WORKOUT_STATES.IDLE;
        this.#showBanner(
          {
            eventType: 'SAVED',
            tone: 'good',
            title: 'Activity Saved',
            detail: 'Workout saved to local storage.',
          },
          3500
        );
        this.#emit();
        return { ok: true, activity: record };
      }

      this.#emit();
      return { ok: false, error: res.status?.lastError };
    } finally {
      this.isSaving = false;
    }
  }

  async discardActivity() {
    if (this.isDiscarding) return;
    this.isDiscarding = true;
    try {
      const targetSessionId = this.sessionId;
      this.#stopTimers();
      await this.#releaseWakeLock();
      await this.storageManager.discardActiveSession(targetSessionId);
      this.#resetSessionFields();
      this.state =
        this.gpsPermissionStatus === 'granted' && this.gpsSupported
          ? WORKOUT_STATES.READY
          : WORKOUT_STATES.IDLE;
      this.#emit();
    } finally {
      this.isDiscarding = false;
    }
  }

  async recoverSession(action) {
    const recovery = this.pendingRecovery;
    this.pendingRecovery = null;

    if (!recovery || recovery.corrupted || action === 'discard') {
      await this.storageManager.discardActiveSession(recovery?.session?.sessionId || null);
      this.#resetSessionFields();
      this.state =
        this.gpsPermissionStatus === 'granted' && this.gpsSupported
          ? WORKOUT_STATES.READY
          : WORKOUT_STATES.IDLE;
      this.#emit();
      return;
    }

    const { session, points } = recovery;
    const nowMs = Date.now();

    this.#resetSessionFields();
    const validModes = new Set(Object.values(ACTIVITY_MODES));
    if (validModes.has(session.activityMode)) {
      this.activityMode = session.activityMode;
      const modeGpsConfig = getGpsConfigForMode(this.activityMode);
      this.config = modeGpsConfig;
      this.trackProcessor.setConfig(modeGpsConfig);
    }
    if (session.runWalkConfig) {
      this.runWalkConfig = normalizeRunWalkConfig(
        session.runWalkConfig,
        DEFAULT_RUN_WALK_CONFIG
      );
      this.intervalGuide.configure(this.runWalkConfig);
    }
    if (this.activityMode === ACTIVITY_MODES.WALK) {
      this.stepCounter.initPassiveProbe();
      this.stepCounter.steps = Number.isFinite(session.steps) ? session.steps : 0;
      if (session.stepSensorConfirmed) {
        this.stepCounter.sensorConfirmed = true;
        this.stepCounter.status = STEP_SENSOR_STATUS.ACTIVE;
      }
    }
    if (this.activityMode === ACTIVITY_MODES.RUN_WALK && session.intervalState) {
      this.intervalGuide.restore(session.intervalState);
      this.intervalSplits = [...this.intervalGuide.intervalSplits];
      this.phaseSummary = computePhaseSummaryFromSplits(this.intervalSplits);
    }

    this.sessionId = session.sessionId;
    this.startedAtMs = session.startedAtMs;

    // Close active moving segment safely up to updatedAtMs so crash downtime is NEVER fabricated as running
    let recoveredMovingMs = session.accumulatedMovingTimeMs || 0;
    if (session.status === WORKOUT_STATES.RECORDING && session.lastActiveSegmentStartMs) {
      const endTs = Math.max(session.lastActiveSegmentStartMs, session.updatedAtMs || nowMs);
      recoveredMovingMs += endTs - session.lastActiveSegmentStartMs;
    }
    this.accumulatedMovingTimeMs = Math.max(0, recoveredMovingMs);
    this.accumulatedPausedTimeMs = session.accumulatedPausedTimeMs || 0;
    this.lastActiveSegmentStartMs = null;
    this.lastPausedAtMs = nowMs;
    this.movingDistanceMeters = session.movingDistanceMeters || 0;
    this.segmentIndex = session.segmentIndex || 0;
    this.laps = Array.isArray(session.laps) ? [...session.laps] : [];
    this.lastLapBoundaryMovingMs = session.lastCompletedLapBoundaryMs || 0;
    this.lastBreathCheckIndex = Number.isFinite(session.lastBreathCheckIndex)
      ? session.lastBreathCheckIndex
      : 0;
    this.effortRating =
      session.effortRating === 'easy' ||
      session.effortRating === 'moderate' ||
      session.effortRating === 'hard'
        ? session.effortRating
        : null;
    this.revision = session.revision || 0;
    this.trackPoints = [...points];
    this.cachedSegments = this.#buildSegmentsFromPoints(points);
    this.routeVersion += 1;
    this.positionVersion += 1;
    this.pointSeq =
      points.length > 0 ? Math.max(...points.map((p) => p.seq)) + 1 : 0;
    this.trackProcessor.restoreFromPoints(points);

    if (action === 'save_last' || session.status === WORKOUT_STATES.FINISHED) {
      this.finishedAtMs = session.finishedAtMs || session.updatedAtMs || nowMs;
      this.state = WORKOUT_STATES.FINISHED;
      this.#emit();
      return;
    }

    // Recover into safe PAUSED state, ensure GPS watcher & single timers are active
    this.state = WORKOUT_STATES.PAUSED;
    if (this.gpsSupported) {
      this.#startGpsWatcher();
    }
    this.#startTimers();

    this.#showBanner(
      {
        eventType: 'RECOVERED',
        tone: 'warning',
        title: 'Session Recovered (Paused)',
        detail: 'Tap RESUME to continue running on a new segment.',
      },
      5000
    );
    this.#emit();
  }

  async deleteSavedActivity(activityId) {
    const ok = await this.storageManager.deleteCompletedActivity(activityId);
    if (ok) {
      this.savedActivities = await this.storageManager.listCompletedActivities();
      this.historyVersion += 1;
      this.#emit();
    }
    return ok;
  }

  testFeedback() {
    const res = this.audioManager.testFeedback();
    if (res?.visualNotice) {
      this.#showBanner(res.visualNotice, 3500);
    }
    return res;
  }

  playCountdownTick(step) {
    this.audioManager.unlockAudio();
    this.audioManager.playCountdownTick(step);
  }

  triggerMicroHaptic(durationMs = 30) {
    return this.audioManager.triggerHapticPulse(durationMs);
  }

  showNotice(title, detail, tone = 'good', durationMs = 2800) {
    this.#showBanner(
      {
        eventType: 'INFO',
        tone,
        title,
        detail,
      },
      durationMs
    );
  }

  announceLiveStatus() {
    const nowMs = Date.now();
    const movingTimeMs = this.#computeMovingTimeMs(nowMs);
    const isRecording = this.state === WORKOUT_STATES.RECORDING;
    const isPaused = this.state === WORKOUT_STATES.PAUSED;
    const currentPaceSecPerKm = this.trackProcessor.getCurrentPaceSecPerKm(
      nowMs,
      isRecording
    );
    const averagePaceSecPerKm = calculateAveragePaceSecPerKm(
      movingTimeMs,
      this.movingDistanceMeters,
      this.config
    );
    const intervalSnap =
      this.activityMode === ACTIVITY_MODES.RUN_WALK
        ? this.intervalGuide.getSnapshot(movingTimeMs, this.movingDistanceMeters)
        : null;
    const stepSnap = this.stepCounter.getSnapshot();

    const res = this.audioManager.announceLiveStatus({
      distanceMeters: this.movingDistanceMeters,
      currentPaceSecPerKm,
      averagePaceSecPerKm,
      isPaused,
      activityMode: this.activityMode,
      intervalPhase: intervalSnap?.phase || null,
      phaseRemainingSec: intervalSnap ? Math.ceil(intervalSnap.remainingMs / 1000) : null,
      steps:
        this.activityMode === ACTIVITY_MODES.WALK && stepSnap.sensorConfirmed
          ? stepSnap.steps
          : null,
    });
    if (res?.visualNotice) {
      this.#showBanner(res.visualNotice, 3000);
    }
    return res;
  }

  async setActivityMode(mode) {
    if (this.state !== WORKOUT_STATES.IDLE && this.state !== WORKOUT_STATES.READY) {
      return false;
    }
    const validModes = new Set(Object.values(ACTIVITY_MODES));
    if (!validModes.has(mode)) return false;

    this.activityMode = mode;
    const modeGpsConfig = getGpsConfigForMode(mode);
    this.config = modeGpsConfig;
    this.trackProcessor.setConfig(modeGpsConfig);

    if (mode === ACTIVITY_MODES.WALK) {
      this.stepCounter.initPassiveProbe();
    }
    if (mode === ACTIVITY_MODES.RUN_WALK) {
      this.intervalGuide.configure(this.runWalkConfig);
    }

    await this.updatePreferences({ activityMode: mode });
    return true;
  }

  async updateRunWalkConfig(partial) {
    if (this.state !== WORKOUT_STATES.IDLE && this.state !== WORKOUT_STATES.READY) {
      return false;
    }
    this.runWalkConfig = this.intervalGuide.configure(partial);
    await this.updatePreferences({ runWalkConfig: this.runWalkConfig });
    return true;
  }

  async requestMotionPermission() {
    const granted = await this.stepCounter.requestPermission();
    this.#emit();
    return granted;
  }

  triggerCooldownNow() {
    if (
      this.state !== WORKOUT_STATES.RECORDING ||
      this.activityMode !== ACTIVITY_MODES.RUN_WALK
    ) {
      return false;
    }
    const nowMs = Date.now();
    const movingMs = this.#computeMovingTimeMs(nowMs);
    const { ok, cue } = this.intervalGuide.triggerCooldownNow(
      movingMs,
      this.movingDistanceMeters
    );
    if (!ok || !cue) return false;
    this.#handleIntervalCues([cue], true);
    this.#emit();
    return true;
  }

  setEffortRating(rating) {
    if (this.state !== WORKOUT_STATES.FINISHED) return;
    if (rating !== 'easy' && rating !== 'moderate' && rating !== 'hard' && rating !== null) {
      return;
    }
    this.effortRating = this.effortRating === rating ? null : rating;
    this.dirtySnapshot = true;
    this.#flushActiveSnapshot('effort_rating');
    this.#emit();
  }

  async updatePreferences(partial) {
    this.audioManager.unlockAudio();
    this.audioManager.setPreferences(partial);
    this.uiPreferences = {
      countdownEnabled:
        typeof partial.countdownEnabled === 'boolean'
          ? partial.countdownEnabled
          : this.uiPreferences.countdownEnabled,
      daylightMode:
        typeof partial.daylightMode === 'boolean'
          ? partial.daylightMode
          : this.uiPreferences.daylightMode,
      focusMetricsMode:
        typeof partial.focusMetricsMode === 'boolean'
          ? partial.focusMetricsMode
          : this.uiPreferences.focusMetricsMode,
      talkTestEnabled:
        typeof partial.talkTestEnabled === 'boolean'
          ? partial.talkTestEnabled
          : this.uiPreferences.talkTestEnabled,
    };
    const merged = {
      ...this.audioManager.getPreferences(),
      ...this.uiPreferences,
      activityMode: this.activityMode,
      runWalkConfig: { ...this.runWalkConfig },
    };
    await this.storageManager.savePreferences(merged);
    this.#emit();
  }

  async updateFeedbackPreferences(partial) {
    return this.updatePreferences(partial);
  }

  getSnapshot() {
    const nowMs = Date.now();
    const movingTimeMs = this.#computeMovingTimeMs(nowMs);
    const elapsedTimeMs = this.#computeElapsedTimeMs(nowMs);
    const isRecording = this.state === WORKOUT_STATES.RECORDING;

    const currentPaceSecPerKm = this.trackProcessor.getCurrentPaceSecPerKm(
      nowMs,
      isRecording
    );
    const averagePaceSecPerKm = calculateAveragePaceSecPerKm(
      movingTimeMs,
      this.movingDistanceMeters,
      this.config
    );

    const processorDebug = this.trackProcessor.getDebugStats();
    const storageStatus = this.storageManager.getStatus();
    const gpsStale =
      this.gpsSupported &&
      this.gpsPermissionStatus !== 'denied' &&
      this.lastGpsUpdateMs !== null &&
      nowMs - this.lastGpsUpdateMs > 15000;

    const stepSnap = this.stepCounter.getSnapshot();
    const intervalSnap =
      this.activityMode === ACTIVITY_MODES.RUN_WALK
        ? this.intervalGuide.getSnapshot(movingTimeMs, this.movingDistanceMeters)
        : null;
    const activeSplits =
      this.state === WORKOUT_STATES.FINISHED
        ? this.intervalSplits
        : intervalSnap?.intervalSplits || [];
    const activePhaseSummary =
      this.state === WORKOUT_STATES.FINISHED
        ? this.phaseSummary
        : intervalSnap?.phaseSummary || null;

    return {
      state: this.state,
      activityMode: this.activityMode,
      runWalkConfig: { ...this.runWalkConfig },
      gpsSupported: this.gpsSupported,
      gpsPermissionStatus: this.gpsPermissionStatus,
      gpsError: this.gpsError,
      gpsStale,
      accuracyMeters: this.accuracyMeters,
      accuracyLevel: this.accuracyLevel,
      lastGpsUpdateMs: this.lastGpsUpdateMs,
      userPosition: this.userPosition,
      isOnline: this.isOnline,
      wakeLockSupported: this.wakeLockSupported,
      wakeLockActive: this.wakeLockActive,
      wakeLockNotice: this.wakeLockNotice,
      bannerNotice: this.bannerNotice,
      pendingRecovery: this.pendingRecovery,

      sessionId: this.sessionId,
      startedAtMs: this.startedAtMs,
      finishedAtMs: this.finishedAtMs,
      movingDistanceMeters: this.movingDistanceMeters,
      movingTimeMs,
      elapsedTimeMs,
      currentPaceSecPerKm,
      averagePaceSecPerKm,
      laps: [...this.laps],
      intervalGuide: intervalSnap,
      intervalSplits: activeSplits,
      phaseSummary: activePhaseSummary,
      effortRating: this.effortRating,
      steps: stepSnap.steps,
      stepSensor: stepSnap,
      segments: this.cachedSegments,
      routeVersion: this.routeVersion,
      positionVersion: this.positionVersion,
      historyVersion: this.historyVersion,
      pointCount: this.trackPoints.length,

      feedbackPreferences: this.audioManager.getPreferences(),
      uiPreferences: { ...this.uiPreferences },
      feedbackCapabilities: this.audioManager.getCapabilities(),
      storageStatus,
      savedActivities: [...this.savedActivities],

      debugStats: {
        ...processorDebug,
        gpsAccuracyMeters: this.accuracyMeters,
        lastGpsUpdateMs: this.lastGpsUpdateMs,
        recordingState: this.state,
        totalDistanceMeters: this.movingDistanceMeters,
        storageStatus: storageStatus.status,
        lastSavedAtMs: storageStatus.lastSavedAtMs,
      },
    };
  }
}
