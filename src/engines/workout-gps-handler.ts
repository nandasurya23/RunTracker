import { ACCURACY_LEVELS, GPS_ERROR_CODES, type GpsTrackProcessor } from './gps-engine';
import { ElevationGainTracker } from './gps-elevation';
import { WORKOUT_EVENTS } from './audio-patterns';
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
  config: GpsConfig;
  gpsSupported: boolean;
  gpsPermissionStatus: GpsPermissionStatus;
  gpsError: GpsErrorInfo | null;
  accuracyMeters: number | null;
  accuracyLevel: AccuracyLevel;
  lastGpsUpdateMs: number | null;
  lastGpsNudgeMs: number;
  lastGpsRestartMs: number;
  userPosition: UserPosition | null;
  isOnline: boolean;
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
  gpsWatcher: GpsWatcherLike;
  trackProcessor: GpsTrackProcessor;
  audioManager: AudioManagerLike;
  uiPreferences: UiPreferences;
  autoPause: AutoPauseDetector;
  elevationTracker: ElevationGainTracker;
  computeMovingTimeMs(nowMs?: number): number;
  getCurrentPhaseType(): string;
  showBanner(notice: BannerNotice | null | undefined, durationMs?: number): void;
  flushActiveSnapshot(reason?: string): Promise<void>;
  acquireWakeLock(): Promise<void>;
  stopGpsWatchdog(): void;
  pauseWorkout(isAuto?: boolean): boolean;
  resumeWorkout(isAuto?: boolean): boolean;
  emit(): void;
}

export function bindWorkoutPlatformListeners(host: GpsSessionHost): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  window.addEventListener('online', () => {
    host.isOnline = true;
    host.emit();
  });
  window.addEventListener('offline', () => {
    host.isOnline = false;
    host.emit();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (host.state === WORKOUT_STATES.RECORDING || host.state === WORKOUT_STATES.PAUSED) {
        void host.flushActiveSnapshot('visibility_hidden');
      }
    } else if (document.visibilityState === 'visible') {
      if (host.state === WORKOUT_STATES.RECORDING) {
        void host.acquireWakeLock();
      }
      if (
        host.gpsSupported &&
        host.gpsPermissionStatus !== 'denied' &&
        host.gpsPermissionStatus !== 'prompt'
      ) {
        host.gpsWatcher.restart?.();
        host.gpsWatcher.nudge?.();
      }
    }
  });
  window.addEventListener('pagehide', () => {
    if (host.state === WORKOUT_STATES.RECORDING || host.state === WORKOUT_STATES.PAUSED) {
      void host.flushActiveSnapshot('pagehide');
    }
  });
  window.addEventListener('beforeunload', (e: BeforeUnloadEvent) => {
    if (host.state === WORKOUT_STATES.RECORDING || host.state === WORKOUT_STATES.PAUSED) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
}

export function checkGpsWatchdog(host: GpsSessionHost, nowMs: number): void {
  if (
    !host.gpsSupported ||
    host.gpsPermissionStatus === 'denied' ||
    host.gpsPermissionStatus === 'prompt' ||
    host.state === WORKOUT_STATES.FINISHED
  ) {
    return;
  }
  const silentMs = host.lastGpsUpdateMs !== null ? nowMs - host.lastGpsUpdateMs : 0;
  if (silentMs >= 12000 && nowMs - host.lastGpsRestartMs >= 12000) {
    host.lastGpsRestartMs = nowMs;
    host.gpsWatcher.restart?.();
    host.lastGpsNudgeMs = nowMs;
    host.gpsWatcher.nudge?.();
  } else if (silentMs >= 6000 && nowMs - host.lastGpsNudgeMs >= 5000) {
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
    if (host.gpsPermissionStatus === 'checking') {
      host.gpsPermissionStatus = 'prompt';
    }
  }
  host.emit();
}

export function handleGpsPosition(host: GpsSessionHost, rawPos: RawGpsPosition): void {
  const nowMs = Date.now();
  host.gpsError = null;
  const isGoodEnough =
    Number.isFinite(rawPos.accuracy) &&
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
  const movingTimeMs = host.computeMovingTimeMs(nowMs);
  const result = host.trackProcessor.processPosition(rawPos, {
    isRecording,
    segmentIndex: host.segmentIndex,
    movingTimeMs,
    receivedAtMs: nowMs,
    existingLaps: host.laps,
    lastLapBoundaryMovingMs: host.lastLapBoundaryMovingMs,
  });

  if (result.reason !== 'invalid' && result.reason !== 'duplicate') {
    host.accuracyMeters = rawPos.accuracy;
    host.accuracyLevel = result.accuracyLevel ?? ACCURACY_LEVELS.UNAVAILABLE;
    host.lastGpsUpdateMs = nowMs;
    if (
      isGoodEnough ||
      rawPos.accuracy <= 65 ||
      (host.state === WORKOUT_STATES.IDLE && !host.userPosition)
    ) {
      host.userPosition = {
        lat: rawPos.lat,
        lng: rawPos.lng,
        accuracy: rawPos.accuracy,
        timestampMs: rawPos.timestampMs,
      };
      host.positionVersion += 1;
    }
  }

  if (result.accepted && isRecording && result.point) {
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
      accuracy: result.point.accuracy,
      timestampMs: result.point.timestampMs,
      cumulativeDistanceMeters: result.point.cumulativeDistanceMeters,
      movingTimeMs: result.point.movingTimeMs,
      altitudeMeters: smoothedAlt,
    };
    host.pointSeq += 1;
    host.trackPoints.push(pt);
    host.bufferedPoints.push(pt);
    appendPointToSegments(host.cachedSegments, pt);
    host.routeVersion += 1;
    host.movingDistanceMeters = result.point.cumulativeDistanceMeters;
    host.dirtySnapshot = true;

    if (result.newLaps && result.newLaps.length > 0) {
      host.lastLapBoundaryMovingMs =
        result.updatedBoundaryMovingMs ?? host.lastLapBoundaryMovingMs;
      host.laps = [...host.laps, ...result.newLaps];
      for (const lap of result.newLaps) {
        const fb = host.audioManager.dispatch(WORKOUT_EVENTS.KILOMETER_COMPLETED, {
          lapNumber: lap.lapNumber,
          splitPaceSecPerKm: lap.splitPaceSecPerKm,
          splitPaceLabel: formatPaceShort(lap.splitPaceSecPerKm),
        });
        if (fb.visualNotice) host.showBanner(fb.visualNotice, 5000);
      }
      void host.flushActiveSnapshot('auto_lap');
    }
  }

  if (result.reason !== 'invalid' && result.reason !== 'duplicate') {
    const autoAction = host.autoPause.evaluatePosition({
      enabled: Boolean(host.uiPreferences?.autoPauseEnabled),
      isRecording: host.state === WORKOUT_STATES.RECORDING,
      isPaused: host.state === WORKOUT_STATES.PAUSED,
      movingTimeMs,
      nowMs,
      lat: rawPos.lat,
      lng: rawPos.lng,
      accuracy: rawPos.accuracy,
      speedMps: rawPos.speedMps,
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
  host.emit();
}

export function seedSegmentAnchor(
  host: GpsSessionHost,
  movingTimeMs: number,
  nowMs: number
): void {
  if (
    !host.userPosition ||
    host.lastGpsUpdateMs === null ||
    nowMs - host.lastGpsUpdateMs > 5000 ||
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
