/**
 * GPS Recording Engine (Pure ES Module, Zero External Dependencies)
 * - Real Browser Geolocation API watcher (never simulates or fakes GPS data)
 * - Haversine distance calculation (R = 6,371,000 m)
 * - Accuracy gate, duplicate timestamp/coord rejection, spike outlier rejection, stationary drift suppression
 * - Rolling window + display-only EMA current pace smoothing
 * - Strict Moving Time / Moving Distance average pace
 * - Cumulative 1 KM Auto Lap with linear interpolation
 */

export const EARTH_RADIUS_METERS = 6371000;

export const ACCURACY_LEVELS = Object.freeze({
  GOOD: 'GOOD',
  FAIR: 'FAIR',
  POOR: 'POOR',
  UNAVAILABLE: 'UNAVAILABLE',
} as const);

export type AccuracyLevel = (typeof ACCURACY_LEVELS)[keyof typeof ACCURACY_LEVELS];

export const GPS_ERROR_CODES = Object.freeze({
  UNSUPPORTED: 'GPS_UNSUPPORTED',
  PERMISSION_DENIED: 'GPS_PERMISSION_DENIED',
  POSITION_UNAVAILABLE: 'GPS_UNAVAILABLE',
  TIMEOUT: 'GPS_TIMEOUT',
} as const);

export type GpsErrorCode = (typeof GPS_ERROR_CODES)[keyof typeof GPS_ERROR_CODES];

export interface GpsConfig {
  maxAcceptedAccuracyMeters: number;
  softAccuracyMaxMeters: number;
  goodAccuracyMaxMeters: number;
  fairAccuracyMaxMeters: number;
  minDeltaTimeMs: number;
  maxHumanSpeedMps: number;
  maxAccelerationMps2: number;
  minDisplacementMeters: number;
  movingMinDisplacementMeters: number;
  stationaryAccuracyMultiplier: number;
  maxAdaptiveDriftMeters: number;
  stationarySpeedThresholdMps: number;
  kalmanProcessNoiseMps: number;
  kalmanMinAccuracyMeters: number;
  mahalanobisOutlierThreshold: number;
  maxSignalGapMs: number;
  backtrackMaxDistanceMeters: number;
  backtrackMaxDeltaTimeMs: number;
  backtrackCosThreshold: number;
  currentPaceWindowSeconds: number;
  currentPaceTargetSpanSeconds?: number;
  minPaceWindowDistanceMeters: number;
  currentPaceEmaAlpha: number;
  currentPaceStaleTimeoutMs: number;
  minDistanceForAvgPaceMeters: number;
  autoLapDistanceMeters: number;
  watchTimeoutMs: number;
  watchMaximumAgeMs: number;
}

export interface RawPosition {
  lat: number;
  lng: number;
  accuracy: number;
  timestampMs: number;
  speedMps?: number | null;
  headingDeg?: number | null;
  altitudeMeters?: number | null;
  altitudeAccuracyMeters?: number | null;
}

export interface GpsError {
  code: GpsErrorCode;
  message: string;
}

export interface KalmanAxisInternal {
  p: number;
  v: number;
  p00: number;
  p01: number;
  p11: number;
}

export interface KalmanState {
  lat: number;
  lng: number;
  vLat: number;
  vLng: number;
  variance: number;
  lastTsMs: number;
  mahalanobis?: number;
  gain?: number;
  _enuX?: KalmanAxisInternal;
  _enuY?: KalmanAxisInternal;
}

export interface TrackPoint {
  segmentIndex: number;
  lat: number;
  lng: number;
  rawLat?: number;
  rawLng?: number;
  accuracy: number;
  timestampMs: number;
  cumulativeDistanceMeters: number;
  movingTimeMs: number;
  altitudeMeters?: number | null;
}

export interface LapSplit {
  lapNumber: number;
  targetDistanceMeters: number;
  lapDistanceMeters: number;
  splitDurationMs: number;
  splitPaceSecPerKm: number;
  cumulativeMovingTimeMs: number;
  completedAtMs: number;
  isManual?: boolean;
}

export interface GpsProcessContext {
  isRecording: boolean;
  segmentIndex: number;
  movingTimeMs: number;
  receivedAtMs?: number;
  existingLaps?: LapSplit[];
  lastLapBoundaryMovingMs?: number;
}

export interface GpsSeedAnchorContext {
  segmentIndex?: number;
  movingTimeMs?: number;
  receivedAtMs?: number;
}

export interface GpsProcessResult {
  accepted: boolean;
  isAnchor?: boolean;
  segmentBreak?: boolean;
  reason?: string;
  accuracyLevel?: AccuracyLevel;
  accuracy?: number;
  lat?: number;
  lng?: number;
  timestampMs?: number;
  point?: TrackPoint;
  deltaMeters?: number;
  newLaps?: LapSplit[];
  updatedBoundaryMovingMs?: number;
  signalState?: string;
  motionState?: string;
  locomotionState?: string;
  mahalanobis?: number;
}

export interface GpsFilterReasons {
  invalid: number;
  duplicate: number;
  accuracy: number;
  outlier: number;
  drift: number;
}

export interface GpsDebugStats {
  rawGpsPoints: number;
  acceptedGpsPoints: number;
  filteredGpsPoints: number;
  filterReasons: GpsFilterReasons;
  signalState?: string;
  motionState?: string;
  locomotionState?: string;
  preciseLocationSuspectedOff?: boolean;
  telemetryCount?: number;
}

export const DEFAULT_GPS_CONFIG: Readonly<GpsConfig> = Object.freeze({
  maxAcceptedAccuracyMeters: 35,
  softAccuracyMaxMeters: 48,
  goodAccuracyMaxMeters: 12,
  fairAccuracyMaxMeters: 25,
  minDeltaTimeMs: 800,
  maxHumanSpeedMps: 9.5,
  maxAccelerationMps2: 5.0,
  minDisplacementMeters: 2.0,
  movingMinDisplacementMeters: 1.6,
  stationaryAccuracyMultiplier: 0.18,
  maxAdaptiveDriftMeters: 8.0,
  stationarySpeedThresholdMps: 0.45,
  kalmanProcessNoiseMps: 1.4,
  kalmanMinAccuracyMeters: 3.5,
  mahalanobisOutlierThreshold: 4.5,
  maxSignalGapMs: 15000,
  backtrackMaxDistanceMeters: 10.0,
  backtrackMaxDeltaTimeMs: 2500,
  backtrackCosThreshold: -0.7,
  currentPaceWindowSeconds: 10,
  currentPaceTargetSpanSeconds: 4,
  minPaceWindowDistanceMeters: 5,
  currentPaceEmaAlpha: 0.30,
  currentPaceStaleTimeoutMs: 8000,
  minDistanceForAvgPaceMeters: 15,
  autoLapDistanceMeters: 1000,
  watchTimeoutMs: 10000,
  watchMaximumAgeMs: 0,
});

/**
 * Returns GPS filtering thresholds calibrated for the chosen activity mode.
 */
export function getGpsConfigForMode(mode: string = 'run'): GpsConfig {
  if (mode === 'walk') {
    return {
      ...DEFAULT_GPS_CONFIG,
      minDisplacementMeters: 1.8,
      movingMinDisplacementMeters: 1.3,
      stationaryAccuracyMultiplier: 0.18,
      maxAdaptiveDriftMeters: 6.0,
      currentPaceTargetSpanSeconds: 5,
      minPaceWindowDistanceMeters: 4,
      stationarySpeedThresholdMps: 0.35,
      maxHumanSpeedMps: 4.5,
      maxAccelerationMps2: 3.5,
      kalmanProcessNoiseMps: 1.1,
    };
  }
  return { ...DEFAULT_GPS_CONFIG };
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * Calculates geodesic distance between two WGS-84 coordinates in meters using Haversine formula.
 */
export function calculateHaversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const phi1 = toRadians(lat1);
  const phi2 = toRadians(lat2);

  const sinHalfLat = Math.sin(dLat / 2);
  const sinHalfLng = Math.sin(dLng / 2);

  const a =
    sinHalfLat * sinHalfLat +
    Math.cos(phi1) * Math.cos(phi2) * sinHalfLng * sinHalfLng;

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_METERS * c;
}

/**
 * Validates numeric coordinate bounds and horizontal accuracy.
 */
export function isValidRawPosition(rawPos: unknown): rawPos is RawPosition {
  if (!rawPos || typeof rawPos !== 'object') return false;
  const { lat, lng, accuracy, timestampMs } = rawPos as Partial<RawPosition>;
  if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90) return false;
  if (typeof lng !== 'number' || !Number.isFinite(lng) || lng < -180 || lng > 180) return false;
  // Reject Null Island (0, 0) uninitialized GPS coordinates
  if (Math.abs(lat) < 1e-7 && Math.abs(lng) < 1e-7) return false;
  if (typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy <= 0) return false;
  if (typeof timestampMs !== 'number' || !Number.isFinite(timestampMs) || timestampMs <= 0) {
    return false;
  }
  return true;
}

/**
 * Maps horizontal GPS accuracy (meters) to honest user-facing tier.
 */
export function classifyAccuracy(
  accuracyMeters: number,
  config: Readonly<GpsConfig> = DEFAULT_GPS_CONFIG
): AccuracyLevel {
  if (!Number.isFinite(accuracyMeters) || accuracyMeters < 0) {
    return ACCURACY_LEVELS.UNAVAILABLE;
  }
  if (accuracyMeters <= config.goodAccuracyMaxMeters) {
    return ACCURACY_LEVELS.GOOD;
  }
  if (accuracyMeters <= config.fairAccuracyMaxMeters) {
    return ACCURACY_LEVELS.FAIR;
  }
  if (accuracyMeters <= config.maxAcceptedAccuracyMeters) {
    return ACCURACY_LEVELS.POOR;
  }
  return ACCURACY_LEVELS.UNAVAILABLE;
}

/**
 * Adaptive stationary drift radius based on current horizontal GPS accuracy.
 */
export function calculateAdaptiveMinDisplacement(
  accuracyMeters: number,
  config: Readonly<GpsConfig> = DEFAULT_GPS_CONFIG
): number {
  const scaled = Math.min(
    accuracyMeters * config.stationaryAccuracyMultiplier,
    config.maxAdaptiveDriftMeters
  );
  return Math.max(config.minDisplacementMeters, scaled);
}

/**
 * Strictly calculates Average Pace = Moving Time / Moving Distance (sec per km).
 * Never uses Elapsed Time. Returns null until minimum valid moving distance is reached.
 */
export function calculateAveragePaceSecPerKm(
  movingTimeMs: number,
  movingDistanceMeters: number,
  config: Readonly<GpsConfig> = DEFAULT_GPS_CONFIG
): number | null {
  if (
    !Number.isFinite(movingTimeMs) ||
    !Number.isFinite(movingDistanceMeters) ||
    movingTimeMs <= 0 ||
    movingDistanceMeters < config.minDistanceForAvgPaceMeters
  ) {
    return null;
  }
  const movingSeconds = movingTimeMs / 1000;
  const movingKm = movingDistanceMeters / 1000;
  return movingSeconds / movingKm;
}

/**
 * Calculates Elapsed Pace = Elapsed Time / Moving Distance (sec per km).
 * Includes paused time for full-session comparison against Moving Average Pace.
 */
export function calculateElapsedPaceSecPerKm(
  elapsedTimeMs: number,
  movingDistanceMeters: number,
  config: Readonly<GpsConfig> = DEFAULT_GPS_CONFIG
): number | null {
  if (
    !Number.isFinite(elapsedTimeMs) ||
    !Number.isFinite(movingDistanceMeters) ||
    elapsedTimeMs <= 0 ||
    movingDistanceMeters < config.minDistanceForAvgPaceMeters
  ) {
    return null;
  }
  return elapsedTimeMs / 1000 / (movingDistanceMeters / 1000);
}

/**
 * Calculates speed in km/h from distance (m) and duration (ms).
 */
export function calculateSpeedKmh(
  distanceMeters: number,
  durationMs: number,
  minDistanceMeters = 15
): number | null {
  if (
    !Number.isFinite(distanceMeters) ||
    !Number.isFinite(durationMs) ||
    durationMs <= 0 ||
    distanceMeters < minDistanceMeters
  ) {
    return null;
  }
  return (distanceMeters / (durationMs / 1000)) * 3.6;
}

export interface ComputeInterpolatedLapsParams {
  prevDistMeters: number;
  newDistMeters: number;
  prevMovingMs: number;
  newMovingMs: number;
  prevTimestampMs: number;
  newTimestampMs: number;
  existingLaps: ReadonlyArray<LapSplit>;
  lastLapBoundaryMovingMs: number;
  config?: Readonly<GpsConfig>;
}

export interface ComputeInterpolatedLapsResult {
  newLaps: LapSplit[];
  updatedBoundaryMovingMs: number;
}

/**
 * Computes 1 KM auto-laps based on cumulative moving distance using linear interpolation
 * to eliminate rounding drift across kilometer boundaries.
 */
export function computeInterpolatedLaps({
  prevDistMeters,
  newDistMeters,
  prevMovingMs,
  newMovingMs,
  prevTimestampMs,
  newTimestampMs,
  existingLaps,
  lastLapBoundaryMovingMs,
  config = DEFAULT_GPS_CONFIG,
}: ComputeInterpolatedLapsParams): ComputeInterpolatedLapsResult {
  const lapUnit = config.autoLapDistanceMeters;
  if (newDistMeters <= prevDistMeters || lapUnit <= 0) {
    return { newLaps: [], updatedBoundaryMovingMs: lastLapBoundaryMovingMs };
  }

  const newLaps: LapSplit[] = [];
  let boundaryMovingMs = lastLapBoundaryMovingMs;
  const existingAutoLaps = existingLaps.filter((lap) => !lap.isManual);
  let nextLapNumber = existingAutoLaps.length + 1;
  let targetDist = nextLapNumber * lapUnit;

  while (newDistMeters >= targetDist) {
    const distSpan = newDistMeters - prevDistMeters;
    const fraction = Math.min(1, Math.max(0, (targetDist - prevDistMeters) / distSpan));
    const interpolatedMovingMs = prevMovingMs + fraction * (newMovingMs - prevMovingMs);
    const interpolatedCompletedAtMs =
      prevTimestampMs + fraction * (newTimestampMs - prevTimestampMs);
    const splitDurationMs = Math.max(0, interpolatedMovingMs - boundaryMovingMs);
    const splitPaceSecPerKm = splitDurationMs / 1000 / (lapUnit / 1000);

    newLaps.push({
      lapNumber: nextLapNumber,
      targetDistanceMeters: targetDist,
      lapDistanceMeters: lapUnit,
      splitDurationMs,
      splitPaceSecPerKm,
      cumulativeMovingTimeMs: interpolatedMovingMs,
      completedAtMs: interpolatedCompletedAtMs,
    });

    boundaryMovingMs = interpolatedMovingMs;
    nextLapNumber += 1;
    targetDist = nextLapNumber * lapUnit;
  }

  return { newLaps, updatedBoundaryMovingMs: boundaryMovingMs };
}

export function isConsistentOutlierSequence(
  pts: ReadonlyArray<{ lat: number; lng: number; timestampMs: number }>,
  maxPairSpeedMps = 10.0
): boolean {
  if (pts.length < 3) return false;
  for (let i = 1; i < pts.length; i += 1) {
    const dtSec = (pts[i].timestampMs - pts[i - 1].timestampMs) / 1000;
    if (dtSec <= 0) return false;
    const dist = calculateHaversineMeters(pts[i - 1].lat, pts[i - 1].lng, pts[i].lat, pts[i].lng);
    if (dist / dtSec > maxPairSpeedMps) return false;
  }
  return true;
}

