import {
  ACCURACY_LEVELS,
  GPS_ERROR_CODES,
  calculateAveragePaceSecPerKm,
  type GpsTrackProcessor,
} from './gps-engine';
import { ElevationGainTracker } from './gps-elevation';
import { WORKOUT_EVENTS } from './audio-patterns';
import { computeEstimatedFinishSec, type WorkoutGoalConfig } from './sportwatch-coach';
import {
  evaluateLiveSplitTrend,
  getRaceStrategyClipForKm,
} from './audio-coach-intelligence';
import { AutoPauseDetector } from './workout-goals';
import { appendPointToSegments } from './workout-helpers';
import {
  WORKOUT_STATES,
  canTransition,
  formatPaceShort,
  type AccuracyLevel,
  type AudioManagerLike,
  type BannerNotice,
  type GpsConfig,
  type GpsErrorInfo,
  type GpsPermissionStatus,
  type GpsWatcherLike,
  type LapRecord,
  type RawGpsPosition,
  type RouteSegment,
  type TrackPoint,
  type UiPreferences,
  type UserPosition,
  type WorkoutState,
} from './workout-types';

export interface GpsSessionHost {
  state: WorkoutState;
  activityMode: string;
  config: GpsConfig;
  gpsSupported: boolean;
  gpsPermissionStatus: GpsPermissionStatus;
  gpsError: GpsErrorInfo | null;
  accuracyMeters: number | null;
  accuracyLevel: AccuracyLevel;
  lastGpsUpdateMs: number | null;
  lastRawGpsCallbackMs: number | null;
  lastGpsNudgeMs: number;
  lastGpsRestartMs: number;
  lastGpsLostAlertMs?: number;
  gpsRestartBackoffMs: number;
  hiddenAtMs: number | null;
  userPosition: UserPosition | null;
  isOnline: boolean;
  isTimerOnly?: boolean;
  runIntent?: string;
  sessionId: string | null;
  segmentIndex: number;
  pointSeq: number;
  movingDistanceMeters: number;
  lastLapBoundaryMovingMs: number;
  laps: LapRecord[];
  trackPoints: TrackPoint[];
  bufferedPoints: TrackPoint[];
  cachedSegments: RouteSegment[];
  routeVersion: number;
  positionVersion: number;
  dirtySnapshot: boolean;
  lastFlushAtMs?: number;
  gpsWatcher: GpsWatcherLike;
  trackProcessor: GpsTrackProcessor;
  audioManager: AudioManagerLike;
  uiPreferences: UiPreferences;
  workoutGoal?: WorkoutGoalConfig;
  autoPause: AutoPauseDetector;
  elevationTracker: ElevationGainTracker;
  computeMovingTimeMs(nowMs?: number): number;
  computePaceTimeMs(nowMs?: number): number;
  updateStationary(motionState: string | undefined, nowMs: number): void;
  closeStationary(nowMs: number): void;
  getCurrentPhaseType(): string;
  showBanner(notice: BannerNotice | null | undefined, durationMs?: number): void;
  flushActiveSnapshot(reason?: string): Promise<void>;
  writeEmergencyCheckpoint?(): void;
  acquireWakeLock(): Promise<void>;
  stopGpsWatchdog(): void;
  pauseWorkout(isAuto?: boolean): boolean;
  resumeWorkout(isAuto?: boolean): boolean;
  emit(): void;
}

export function bindWorkoutPlatformListeners(host: GpsSessionHost): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};

  const onOnline = () => {
    host.isOnline = true;
    host.emit();
  };
  const onOffline = () => {
    host.isOnline = false;
    host.emit();
  };
  const persistBeforeBackground = (reason: string) => {
    if (host.state === WORKOUT_STATES.RECORDING || host.state === WORKOUT_STATES.PAUSED) {
      host.writeEmergencyCheckpoint?.();
      void host.flushActiveSnapshot(reason);
    }
  };
  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      host.hiddenAtMs = Date.now();
      persistBeforeBackground('visibility_hidden');
    } else if (document.visibilityState === 'visible') {
      const nowMs = Date.now();
      const hiddenDurationMs = host.hiddenAtMs !== null ? nowMs - host.hiddenAtMs : 0;
      host.hiddenAtMs = null;

      const silentMs =
        host.lastRawGpsCallbackMs !== null ? nowMs - host.lastRawGpsCallbackMs : hiddenDurationMs;

      if (host.state === WORKOUT_STATES.RECORDING) {
        void host.acquireWakeLock();
        if (hiddenDurationMs >= 4000) {
          host.autoPause.onForegroundResume(nowMs);
        }
        if (
          !host.isTimerOnly &&
          hiddenDurationMs >= 15000 &&
          silentMs >= Math.max(12000, hiddenDurationMs - 3000)
        ) {
          const hiddenSec = Math.round(hiddenDurationMs / 1000);
          const durLabel =
            hiddenSec >= 60
              ? `${Math.floor(hiddenSec / 60)}m ${hiddenSec % 60}s`
              : `${hiddenSec}s`;
          const isId = host.audioManager.resolveVoicePackLang?.() === 'id';
          host.showBanner(
            {
              eventType: 'BACKGROUND_GPS_SUSPENDED',
              tone: 'warning',
              title: isId ? 'GPS Dijeda di Latar Belakang' : 'GPS Paused in Background',
              detail: isId
                ? `Browser menjeda GPS selama ${durLabel} saat aplikasi disembunyikan. Gunakan Kunci Layar agar tracking tetap aktif.`
                : `Browser paused GPS for ${durLabel} while app was hidden. Use Touch Lock (dark screen) to keep tracking active.`,
            },
            6500
          );
          host.emit();
        }
      }
      if (
        !host.isTimerOnly &&
        host.gpsSupported &&
        host.gpsPermissionStatus !== 'denied' &&
        host.gpsPermissionStatus !== 'prompt' &&
        host.state !== WORKOUT_STATES.FINISHED &&
        host.state !== WORKOUT_STATES.IDLE &&
        (hiddenDurationMs >= 4000 || silentMs >= 8000)
      ) {
        host.lastGpsRestartMs = nowMs;
        host.lastGpsNudgeMs = nowMs;
        host.gpsWatcher.restart?.();
        host.gpsWatcher.nudge?.();
      }
    }
  };
  const onFocusOrPageShow = () => {
    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible' &&
      host.state === WORKOUT_STATES.RECORDING
    ) {
      void host.acquireWakeLock();
    }
  };
  const onFreeze = () => {
    persistBeforeBackground('freeze');
  };
  const onPageHide = () => {
    persistBeforeBackground('pagehide');
  };
  const onBeforeUnload = (e: BeforeUnloadEvent) => {
    if (host.state === WORKOUT_STATES.RECORDING || host.state === WORKOUT_STATES.PAUSED) {
      host.writeEmergencyCheckpoint?.();
      e.preventDefault();
      e.returnValue = '';
    }
  };

  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  document.addEventListener('visibilitychange', onVisibilityChange);
  document.addEventListener('freeze', onFreeze);
  window.addEventListener('focus', onFocusOrPageShow);
  window.addEventListener('pageshow', onFocusOrPageShow);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('beforeunload', onBeforeUnload);

  return () => {
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    document.removeEventListener('freeze', onFreeze);
    window.removeEventListener('focus', onFocusOrPageShow);
    window.removeEventListener('pageshow', onFocusOrPageShow);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('beforeunload', onBeforeUnload);
  };
}

export function checkGpsWatchdog(host: GpsSessionHost, nowMs: number): void {
  if (host.isTimerOnly) return;
  const shouldWatch =
    host.state === WORKOUT_STATES.RECORDING ||
    (host.state === WORKOUT_STATES.IDLE &&
      (host.gpsPermissionStatus === 'acquiring' ||
        host.gpsPermissionStatus === 'checking' ||
        host.gpsPermissionStatus === 'granted'));

  if (
    !shouldWatch ||
    !host.gpsSupported ||
    host.gpsPermissionStatus === 'denied' ||
    host.gpsPermissionStatus === 'prompt'
  ) {
    return;
  }

  // Measure silence from ANY geolocation callback (including stationary duplicates)
  // so standing still never triggers repeated GNSS cold-start thrashing.
  // Before the first fix arrives, anchor silence to watch start (or first watchdog tick).
  const lastActivityMs = host.lastRawGpsCallbackMs ?? host.lastGpsUpdateMs;
  if (lastActivityMs === null && host.lastGpsNudgeMs === 0) {
    host.lastGpsNudgeMs = nowMs;
    host.lastGpsRestartMs = nowMs;
    return;
  }
  const silentMs =
    lastActivityMs !== null ? nowMs - lastActivityMs : nowMs - Math.min(host.lastGpsNudgeMs, host.lastGpsRestartMs || host.lastGpsNudgeMs);

  if (silentMs >= 12000 && host.state === WORKOUT_STATES.RECORDING) {
    const wasLost = host.trackProcessor.signalState === 'LOST';
    host.trackProcessor.markSignalLost();
    host.closeStationary?.(nowMs);
    const lastAlert = host.lastGpsLostAlertMs ?? -Infinity;
    if (!wasLost && nowMs - lastAlert >= 60_000) {
      host.lastGpsLostAlertMs = nowMs;
      const fb = host.audioManager.dispatch(WORKOUT_EVENTS.GPS_SIGNAL_LOST);
      if (fb.visualNotice) host.showBanner(fb.visualNotice, 5000);
    }
    if (!wasLost) host.emit();
  }

  const backoffMs = Math.max(15000, host.gpsRestartBackoffMs || 15000);
  if (silentMs >= backoffMs && nowMs - host.lastGpsRestartMs >= backoffMs) {
    host.lastGpsRestartMs = nowMs;
    host.gpsRestartBackoffMs = Math.min(60000, backoffMs * 2);
    host.gpsWatcher.restart?.();
    host.lastGpsNudgeMs = nowMs;
    host.gpsWatcher.nudge?.();
  } else if (silentMs >= 8000 && nowMs - host.lastGpsNudgeMs >= 8000) {
    host.lastGpsNudgeMs = nowMs;
    host.gpsWatcher.nudge?.();
  }
}

export function handleGpsError(host: GpsSessionHost, err: GpsErrorInfo): void {
  host.gpsError = err;
  if (err.code === GPS_ERROR_CODES.PERMISSION_DENIED) {
    host.gpsPermissionStatus = 'denied';
    host.stopGpsWatchdog();
    if (host.state === WORKOUT_STATES.RECORDING) host.pauseWorkout();
    else if (host.state === WORKOUT_STATES.READY) host.state = WORKOUT_STATES.IDLE;
  } else if (
    err.code === GPS_ERROR_CODES.POSITION_UNAVAILABLE ||
    err.code === GPS_ERROR_CODES.TIMEOUT
  ) {
    host.accuracyLevel = ACCURACY_LEVELS.UNAVAILABLE;
    // P2-12: Transition to 'acquiring' instead of 'prompt' so GPS watchdog continues retrying
    if (host.gpsPermissionStatus === 'checking') {
      host.gpsPermissionStatus = 'acquiring';
    }
  }
  host.emit();
}

export function handleGpsPosition(host: GpsSessionHost, rawPos: RawGpsPosition): void {
  if (host.isTimerOnly && host.state === WORKOUT_STATES.RECORDING) {
    return;
  }
  const nowMs = Date.now();
  host.lastRawGpsCallbackMs = nowMs;
  host.gpsError = null;
  const isGoodEnough =
    Number.isFinite(rawPos.accuracy) &&
    rawPos.accuracy > 0 &&
    rawPos.accuracy <= host.config.maxAcceptedAccuracyMeters;

  if (host.state === WORKOUT_STATES.IDLE) {
    if (isGoodEnough && canTransition(host.state, WORKOUT_STATES.READY)) {
      host.gpsPermissionStatus = 'granted';
      host.state = WORKOUT_STATES.READY;
    } else {
      host.gpsPermissionStatus = 'acquiring';
    }
  } else {
    host.gpsPermissionStatus = 'granted';
  }

  const isRecording = host.state === WORKOUT_STATES.RECORDING;
  const wasLostBeforeFix = host.trackProcessor.signalState === 'LOST';
  const movingTimeMs = host.computeMovingTimeMs(nowMs);
  const paceTimeMs = host.computePaceTimeMs(nowMs);
  const result = host.trackProcessor.processPosition(rawPos, {
    isRecording,
    segmentIndex: host.segmentIndex,
    movingTimeMs: paceTimeMs,
    receivedAtMs: nowMs,
    existingLaps: host.laps,
    lastLapBoundaryMovingMs: host.lastLapBoundaryMovingMs,
  });

  if (result.reason !== 'invalid' && result.reason !== 'duplicate') {
    host.accuracyMeters = rawPos.accuracy;
    host.accuracyLevel = result.accuracyLevel ?? ACCURACY_LEVELS.UNAVAILABLE;
    host.lastGpsUpdateMs = nowMs;
    host.gpsRestartBackoffMs = 15000;
    if (
      isGoodEnough ||
      rawPos.accuracy <= 65 ||
      (host.state === WORKOUT_STATES.IDLE && !host.userPosition)
    ) {
      host.userPosition = {
        lat: result.accepted && result.point ? result.point.lat : rawPos.lat,
        lng: result.accepted && result.point ? result.point.lng : rawPos.lng,
        accuracy: rawPos.accuracy,
        timestampMs: rawPos.timestampMs,
      };
      host.positionVersion += 1;
    }
  }

  if (result.accepted && isRecording && result.point) {
    if (result.segmentBreak && result.point.segmentIndex > host.segmentIndex) {
      host.segmentIndex = result.point.segmentIndex;
      const fbRec = host.audioManager.dispatch(WORKOUT_EVENTS.GPS_SIGNAL_RECOVERED);
      if (fbRec.visualNotice) {
        host.showBanner(fbRec.visualNotice, 5500);
      } else {
        const isId = host.audioManager.resolveVoicePackLang?.() === 'id';
        host.showBanner(
          {
            eventType: 'GPS_GAP_RECOVERY',
            tone: 'warning',
            title: isId ? 'Sinyal GPS Tersambung Kembali' : 'GPS Signal Reconnected',
            detail: isId
              ? 'Sinyal sempat lemah atau di latar belakang. Segmen baru dimulai tanpa jarak lompatan.'
              : 'Signal paused in background or weak zone. New segment started without gap distance.',
          },
          5500
        );
      }
    } else if (wasLostBeforeFix && result.signalState === 'LOCKED') {
      const fbRec = host.audioManager.dispatch(WORKOUT_EVENTS.GPS_SIGNAL_RECOVERED);
      if (fbRec.visualNotice) host.showBanner(fbRec.visualNotice, 4000);
    }
    const smoothedAlt = host.elevationTracker.update(
      rawPos.altitudeMeters,
      rawPos.altitudeAccuracyMeters
    );
    const pt: TrackPoint = {
      sessionId: host.sessionId,
      seq: host.pointSeq,
      segmentIndex: result.point.segmentIndex,
      phaseType: host.getCurrentPhaseType(),
      lat: result.point.lat,
      lng: result.point.lng,
      rawLat: result.point.rawLat,
      rawLng: result.point.rawLng,
      accuracy: result.point.accuracy,
      timestampMs: result.point.timestampMs,
      cumulativeDistanceMeters: result.point.cumulativeDistanceMeters,
      movingTimeMs: result.point.movingTimeMs,
      speedMps: rawPos.speedMps ?? null,
      altitudeMeters: smoothedAlt,
    };
    host.pointSeq += 1;
    host.trackPoints.push(pt);
    host.bufferedPoints.push(pt);
    appendPointToSegments(host.cachedSegments, pt);
    host.routeVersion += 1;
    host.movingDistanceMeters = result.point.cumulativeDistanceMeters;
    host.dirtySnapshot = true;

    const sinceLastFlushMs =
      host.lastFlushAtMs && host.lastFlushAtMs > 0 ? nowMs - host.lastFlushAtMs : 0;
    if (host.bufferedPoints.length >= 10 || sinceLastFlushMs >= 8000) {
      void host.flushActiveSnapshot('point_threshold');
    }

    if (result.newLaps && result.newLaps.length > 0) {
      host.lastLapBoundaryMovingMs =
        result.updatedBoundaryMovingMs ?? host.lastLapBoundaryMovingMs;
      const prevAutoLaps = host.laps.filter((l) => !l.isManual);
      host.laps = [...host.laps, ...result.newLaps];
      const splitCueMeters = host.audioManager.getPreferences().splitCueMeters ?? 1000;
      const coachStyle = host.audioManager.getPreferences().coachStyle ?? 'standard';
      const avgPaceNow = calculateAveragePaceSecPerKm(
        host.computePaceTimeMs(nowMs),
        host.movingDistanceMeters,
        host.config
      );
      const curPaceNow = host.trackProcessor.getCurrentPaceSecPerKm(nowMs, true);

      let prevLap = prevAutoLaps[prevAutoLaps.length - 1] ?? null;
      const isIntervalMode = host.activityMode === 'interval';
      const isMixedPhaseMode = isIntervalMode || host.activityMode === 'run_walk';
      const isEasyOrLong = host.runIntent === 'easy' || host.runIntent === 'long';
      const signalReliable = host.trackProcessor.signalState === 'LOCKED';
      for (const lap of result.newLaps) {
        // In Interval mode, 1 KM splits are still recorded silently, but rep cues lead the audio
        const shouldAnnounce =
          !isIntervalMode && (splitCueMeters !== 2000 || lap.lapNumber % 2 === 0);
        const splitDeltaSec =
          !isMixedPhaseMode &&
          prevLap &&
          prevLap.splitPaceSecPerKm > 0 &&
          lap.splitPaceSecPerKm > 0
            ? lap.splitPaceSecPerKm - prevLap.splitPaceSecPerKm
            : null;
        const rawTrend =
          !isMixedPhaseMode && (coachStyle === 'standard' || coachStyle === 'race')
            ? evaluateLiveSplitTrend(host.laps)
            : null;
        // Easy/Long runs should never nag the runner for slowing down ("drift")
        const splitTrend = isEasyOrLong && rawTrend === 'drift' ? null : rawTrend;
        const raceStrategyCue =
          !isIntervalMode &&
          host.workoutGoal?.type === 'distance' &&
          host.workoutGoal.pacingStrategy &&
          host.workoutGoal.pacingStrategy !== 'none' &&
          coachStyle !== 'chime_only' &&
          coachStyle !== 'effort_only'
            ? getRaceStrategyClipForKm(
                {
                  enabled: true,
                  distanceKm: host.workoutGoal.targetDistanceKm,
                  targetTimeSec: (host.workoutGoal.targetFinishMin ?? 30) * 60,
                  strategy:
                    host.workoutGoal.pacingStrategy === 'negative_split'
                      ? 'negative_split'
                      : 'even',
                },
                lap.lapNumber
              )
            : null;
        // Keep 1 KM cues concise: announce ETA starting KM 2, every 2 KM (or last 2 KM / race mode),
        // and avoid stacking ETA on top of a coaching strategy cue in standard mode.
        const targetDistM =
          host.workoutGoal?.type === 'distance' ? host.workoutGoal.targetDistanceKm * 1000 : 0;
        const remainingM = Math.max(0, targetDistM - host.movingDistanceMeters);
        const allowEtaThisKm =
          !isIntervalMode &&
          signalReliable &&
          host.workoutGoal?.type === 'distance' &&
          coachStyle !== 'chime_only' &&
          coachStyle !== 'effort_only' &&
          lap.lapNumber >= 2 &&
          (coachStyle === 'race' || lap.lapNumber % 2 === 0 || remainingM <= 2000) &&
          (coachStyle === 'race' || !raceStrategyCue);
        const etaFinishSec = allowEtaThisKm
          ? computeEstimatedFinishSec(
              targetDistM,
              host.movingDistanceMeters,
              movingTimeMs,
              curPaceNow,
              avgPaceNow
            )
          : null;
        if (shouldAnnounce) {
          const fb = host.audioManager.dispatch(WORKOUT_EVENTS.KILOMETER_COMPLETED, {
            lapNumber: lap.lapNumber,
            splitPaceSecPerKm: lap.splitPaceSecPerKm,
            splitPaceLabel: formatPaceShort(lap.splitPaceSecPerKm),
            splitDeltaSec: coachStyle === 'race' ? splitDeltaSec : null,
            splitTrend,
            raceStrategyCue,
            etaFinishSec,
          });
          if (fb.visualNotice) host.showBanner(fb.visualNotice, 5000);
        }
        prevLap = lap;
      }
      const activePhase = host.getCurrentPhaseType();
      const isRestOrWalk =
        host.activityMode === 'walk' ||
        activePhase === 'walk' ||
        activePhase === 'recovery' ||
        activePhase === 'cooldown' ||
        activePhase === 'complete';
      if (!isRestOrWalk) {
        host.audioManager.triggerMetronomeKmCheck?.();
      }
      void host.flushActiveSnapshot('auto_lap');
    }
  }

  if (result.reason !== 'invalid' && result.reason !== 'duplicate') {
    host.updateStationary(result.motionState, nowMs);
    const evalLat = result.accepted && result.point ? result.point.lat : rawPos.lat;
    const evalLng = result.accepted && result.point ? result.point.lng : rawPos.lng;
    const autoAction = host.autoPause.evaluatePosition({
      enabled: Boolean(host.uiPreferences?.autoPauseEnabled),
      isRecording: host.state === WORKOUT_STATES.RECORDING,
      isPaused: host.state === WORKOUT_STATES.PAUSED,
      movingTimeMs,
      nowMs,
      lat: evalLat,
      lng: evalLng,
      accuracy: rawPos.accuracy,
      speedMps: rawPos.speedMps,
      activityMode: host.activityMode,
      motionState: result.motionState,
    });
    if (autoAction === 'auto_pause') {
      host.pauseWorkout(true);
      return;
    }
    if (autoAction === 'auto_resume') {
      host.resumeWorkout(true);
      return;
    }
  }
  if (result.reason !== 'invalid' && result.reason !== 'duplicate') {
    host.emit();
  }
}

export function seedSegmentAnchor(
  host: GpsSessionHost,
  movingTimeMs: number,
  nowMs: number
): void {
  if (
    !host.userPosition ||
    host.lastGpsUpdateMs === null ||
    nowMs - host.lastGpsUpdateMs > 3000 ||
    host.userPosition.accuracy > host.config.maxAcceptedAccuracyMeters
  ) {
    return;
  }
  const res = host.trackProcessor.seedAnchor(host.userPosition, {
    segmentIndex: host.segmentIndex,
    movingTimeMs,
    receivedAtMs: nowMs,
  });
  if (!res.accepted || !res.point) return;
  const pt: TrackPoint = {
    sessionId: host.sessionId,
    seq: host.pointSeq,
    segmentIndex: res.point.segmentIndex,
    phaseType: host.getCurrentPhaseType(),
    lat: res.point.lat,
    lng: res.point.lng,
    rawLat: res.point.rawLat,
    rawLng: res.point.rawLng,
    accuracy: res.point.accuracy,
    timestampMs: res.point.timestampMs,
    cumulativeDistanceMeters: res.point.cumulativeDistanceMeters,
    movingTimeMs: res.point.movingTimeMs,
  };
  host.pointSeq += 1;
  host.trackPoints.push(pt);
  host.bufferedPoints.push(pt);
  appendPointToSegments(host.cachedSegments, pt);
  host.routeVersion += 1;
  host.dirtySnapshot = true;
}
