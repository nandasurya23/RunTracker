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
});

export const GPS_ERROR_CODES = Object.freeze({
  UNSUPPORTED: 'GPS_UNSUPPORTED',
  PERMISSION_DENIED: 'GPS_PERMISSION_DENIED',
  POSITION_UNAVAILABLE: 'GPS_UNAVAILABLE',
  TIMEOUT: 'GPS_TIMEOUT',
});

export const DEFAULT_GPS_CONFIG = Object.freeze({
  maxAcceptedAccuracyMeters: 35,
  goodAccuracyMaxMeters: 12,
  fairAccuracyMaxMeters: 25,
  minDeltaTimeMs: 800,
  maxHumanSpeedMps: 8.5,
  minDisplacementMeters: 2.5,
  stationaryAccuracyMultiplier: 0.20,
  maxAdaptiveDriftMeters: 4.5,
  stationarySpeedThresholdMps: 0.65,
  kalmanProcessNoiseMps: 3.2,
  kalmanMinAccuracyMeters: 3.0,
  backtrackMaxDistanceMeters: 10.0,
  backtrackMaxDeltaTimeMs: 2500,
  backtrackCosThreshold: -0.7,
  currentPaceWindowSeconds: 15,
  minPaceWindowDistanceMeters: 6,
  currentPaceEmaAlpha: 0.30,
  currentPaceStaleTimeoutMs: 12000,
  minDistanceForAvgPaceMeters: 30,
  autoLapDistanceMeters: 1000,
  watchTimeoutMs: 10000,
  watchMaximumAgeMs: 0,
});

/**
 * Returns GPS filtering thresholds calibrated for the chosen activity mode.
 */
export function getGpsConfigForMode(mode = 'run') {
  if (mode === 'walk') {
    return {
      ...DEFAULT_GPS_CONFIG,
      minDisplacementMeters: 2.0,
      minPaceWindowDistanceMeters: 5,
      stationarySpeedThresholdMps: 0.35,
      maxHumanSpeedMps: 4.5,
      kalmanProcessNoiseMps: 2.5,
    };
  }
  return { ...DEFAULT_GPS_CONFIG };
}

/**
 * Lightweight damped-velocity 2D Kalman Filter for smoothing noisy handheld smartphone GPS tracks.
 * Supports non-mutating preview() so rejected drift/outlier fixes never corrupt filter state.
 */
export class GpsKalmanFilter {
  constructor(processNoiseMps = 3.2, minAccuracyMeters = 3.0) {
    this.processNoiseMps = processNoiseMps;
    this.minAccuracyMeters = minAccuracyMeters;
    this.reset();
  }

  reset() {
    this.lat = null;
    this.lng = null;
    this.vLat = 0;
    this.vLng = 0;
    this.variance = -1;
    this.lastTsMs = null;
  }

  setProcessNoise(processNoiseMps) {
    if (Number.isFinite(processNoiseMps) && processNoiseMps > 0) {
      this.processNoiseMps = processNoiseMps;
    }
  }

  seed(lat, lng, accuracyMeters, timestampMs) {
    const acc = Math.min(
      12,
      Math.max(
        this.minAccuracyMeters,
        Number.isFinite(accuracyMeters) ? accuracyMeters : 12
      )
    );
    this.lat = lat;
    this.lng = lng;
    this.vLat = 0;
    this.vLng = 0;
    this.variance = acc * acc;
    this.lastTsMs = timestampMs;
  }

  preview(rawLat, rawLng, accuracyMeters, timestampMs) {
    const acc = Math.max(
      this.minAccuracyMeters,
      Number.isFinite(accuracyMeters) ? accuracyMeters : 15
    );
    const effAcc = Math.min(acc, 14);
    const measVariance = effAcc * effAcc;

    if (
      this.variance < 0 ||
      this.lat === null ||
      this.lng === null ||
      this.lastTsMs === null
    ) {
      return {
        lat: rawLat,
        lng: rawLng,
        vLat: 0,
        vLng: 0,
        variance: measVariance,
        lastTsMs: timestampMs,
      };
    }

    const dtSec = Math.max(0, (timestampMs - this.lastTsMs) / 1000);
    const decay = Math.exp(-dtSec / 5.0);
    const predLat = this.lat + this.vLat * dtSec * decay;
    const predLng = this.lng + this.vLng * dtSec * decay;
    const predVariance =
      this.variance + dtSec * this.processNoiseMps * this.processNoiseMps;
    const gain = Math.min(
      0.85,
      Math.max(0.42, predVariance / (predVariance + measVariance))
    );

    const newLat = predLat + gain * (rawLat - predLat);
    const newLng = predLng + gain * (rawLng - predLng);
    let newVLat = this.vLat * decay;
    let newVLng = this.vLng * decay;

    if (dtSec >= 0.5 && dtSec <= 12) {
      const instVLat = (newLat - this.lat) / dtSec;
      const instVLng = (newLng - this.lng) / dtSec;
      const vAlpha = this.vLat === 0 && this.vLng === 0 ? 0.85 : 0.6;
      newVLat = vAlpha * instVLat + (1 - vAlpha) * newVLat;
      newVLng = vAlpha * instVLng + (1 - vAlpha) * newVLng;
    } else if (dtSec > 12) {
      newVLat = 0;
      newVLng = 0;
    }

    return {
      lat: newLat,
      lng: newLng,
      vLat: newVLat,
      vLng: newVLng,
      variance: (1 - gain) * predVariance,
      lastTsMs: timestampMs,
    };
  }

  commit(state) {
    if (!state) return;
    this.lat = state.lat;
    this.lng = state.lng;
    this.vLat = state.vLat ?? 0;
    this.vLng = state.vLng ?? 0;
    this.variance = state.variance;
    this.lastTsMs = state.lastTsMs;
  }
}

function toRadians(degrees) {
  return (degrees * Math.PI) / 180;
}

/**
 * Calculates geodesic distance between two WGS-84 coordinates in meters using Haversine formula.
 */
export function calculateHaversineMeters(lat1, lng1, lat2, lng2) {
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
export function isValidRawPosition(rawPos) {
  if (!rawPos || typeof rawPos !== 'object') return false;
  const { lat, lng, accuracy, timestampMs } = rawPos;
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) return false;
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) return false;
  if (!Number.isFinite(accuracy) || accuracy < 0) return false;
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return false;
  return true;
}

/**
 * Maps horizontal GPS accuracy (meters) to honest user-facing tier.
 */
export function classifyAccuracy(accuracyMeters, config = DEFAULT_GPS_CONFIG) {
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
export function calculateAdaptiveMinDisplacement(accuracyMeters, config = DEFAULT_GPS_CONFIG) {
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
  movingTimeMs,
  movingDistanceMeters,
  config = DEFAULT_GPS_CONFIG
) {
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
}) {
  const lapUnit = config.autoLapDistanceMeters;
  if (newDistMeters <= prevDistMeters || lapUnit <= 0) {
    return { newLaps: [], updatedBoundaryMovingMs: lastLapBoundaryMovingMs };
  }

  const newLaps = [];
  let boundaryMovingMs = lastLapBoundaryMovingMs;
  let nextLapNumber = existingLaps.length + 1;
  let targetDist = nextLapNumber * lapUnit;

  while (newDistMeters >= targetDist) {
    const distSpan = newDistMeters - prevDistMeters;
    const fraction = Math.min(1, Math.max(0, (targetDist - prevDistMeters) / distSpan));
    const interpolatedMovingMs = prevMovingMs + fraction * (newMovingMs - prevMovingMs);
    const interpolatedCompletedAtMs =
      prevTimestampMs + fraction * (newTimestampMs - prevTimestampMs);
    const splitDurationMs = Math.max(0, interpolatedMovingMs - boundaryMovingMs);
    const splitPaceSecPerKm = (splitDurationMs / 1000) / (lapUnit / 1000);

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

export class GpsTrackProcessor {
  constructor(config = DEFAULT_GPS_CONFIG) {
    this.config = { ...DEFAULT_GPS_CONFIG, ...config };
    this.kalmanFilter = new GpsKalmanFilter(
      this.config.kalmanProcessNoiseMps,
      this.config.kalmanMinAccuracyMeters
    );
    this.reset();
  }

  setConfig(nextConfig = {}) {
    this.config = { ...DEFAULT_GPS_CONFIG, ...nextConfig };
    this.kalmanFilter?.setProcessNoise(this.config.kalmanProcessNoiseMps);
  }

  reset() {
    this.prevAcceptedPoint = null;
    this.lastAcceptedPoint = null;
    this.prevAcceptedRawPoint = null;
    this.lastAcceptedRawPoint = null;
    this.kalmanFilter?.reset();
    this.lastRawTimestampMs = null;
    this.lastRawCoordsKey = null;
    this.windowPoints = [];
    this.smoothedSpeedMps = null;
    this.lastAcceptedMoveTsMs = null;
    this.lastAcceptedWallClockMs = null;
    this.totalDistanceMeters = 0;
    this.rawCount = 0;
    this.acceptedCount = 0;
    this.filteredCount = 0;
    this.filterReasons = {
      invalid: 0,
      duplicate: 0,
      accuracy: 0,
      outlier: 0,
      drift: 0,
    };
  }

  /**
   * Starts a fresh route segment on Resume so movement while Paused never draws
   * a straight line or adds distance.
   */
  startNewSegment() {
    this.prevAcceptedPoint = null;
    this.lastAcceptedPoint = null;
    this.prevAcceptedRawPoint = null;
    this.lastAcceptedRawPoint = null;
    this.kalmanFilter?.reset();
    this.windowPoints = [];
    this.smoothedSpeedMps = null;
    this.lastAcceptedMoveTsMs = null;
    this.lastAcceptedWallClockMs = null;
  }

  /**
   * Rehydrates processor state deterministically from recovered IndexedDB track points.
   */
  restoreFromPoints(points = []) {
    this.reset();
    if (!Array.isArray(points) || points.length === 0) return;

    let maxSegmentIndex = -1;
    for (const pt of points) {
      if (!isValidRawPosition(pt)) continue;
      this.rawCount += 1;
      this.acceptedCount += 1;
      if (pt.segmentIndex !== maxSegmentIndex) {
        this.windowPoints = [];
        this.prevAcceptedPoint = null;
        this.prevAcceptedRawPoint = null;
        maxSegmentIndex = pt.segmentIndex;
      } else {
        this.prevAcceptedPoint = this.lastAcceptedPoint;
        this.prevAcceptedRawPoint = this.lastAcceptedRawPoint;
      }
      this.lastAcceptedPoint = {
        lat: pt.lat,
        lng: pt.lng,
        accuracy: pt.accuracy,
        timestampMs: pt.timestampMs,
        cumulativeDistanceMeters: pt.cumulativeDistanceMeters,
        movingTimeMs: pt.movingTimeMs ?? 0,
        segmentIndex: pt.segmentIndex,
      };
      this.lastAcceptedRawPoint = {
        lat: pt.lat,
        lng: pt.lng,
        accuracy: pt.accuracy,
        timestampMs: pt.timestampMs,
      };
      this.kalmanFilter.seed(pt.lat, pt.lng, pt.accuracy, pt.timestampMs);
      this.totalDistanceMeters = Math.max(
        this.totalDistanceMeters,
        pt.cumulativeDistanceMeters || 0
      );
      this.lastRawTimestampMs = pt.timestampMs;
      this.lastAcceptedMoveTsMs = pt.timestampMs;
      this.windowPoints.push({
        timestampMs: pt.timestampMs,
        cumulativeDistanceMeters: pt.cumulativeDistanceMeters,
      });
    }
    this.#pruneWindow(this.lastAcceptedMoveTsMs || 0);
  }

  #pruneWindow(nowMs) {
    const cutoff = nowMs - this.config.currentPaceWindowSeconds * 1000;
    while (this.windowPoints.length > 0 && this.windowPoints[0].timestampMs < cutoff) {
      this.windowPoints.shift();
    }
  }

  /**
   * Returns smoothed Current Pace (sec/km) for display only, or null (--:--) when paused/stale/insufficient.
   */
  getCurrentPaceSecPerKm(nowMs, isRecording) {
    if (!isRecording) return null;
    const referenceTsMs = this.lastAcceptedWallClockMs ?? this.lastAcceptedMoveTsMs;
    if (!referenceTsMs) return null;
    if (nowMs - referenceTsMs > this.config.currentPaceStaleTimeoutMs) {
      return null;
    }
    if (!Number.isFinite(this.smoothedSpeedMps) || this.smoothedSpeedMps <= 0) {
      return null;
    }
    return 1000 / this.smoothedSpeedMps;
  }

  /**
   * Seeds an initial segment anchor immediately from a fresh pre-locked GPS position
   * so the first few meters after Start or Resume are not missed waiting for the next fix.
   */
  seedAnchor(rawPos, context = {}) {
    if (this.lastAcceptedPoint) return { accepted: false, reason: 'already_anchored' };
    if (!isValidRawPosition(rawPos)) return { accepted: false, reason: 'invalid' };
    if (rawPos.accuracy > this.config.maxAcceptedAccuracyMeters) {
      return { accepted: false, reason: 'accuracy' };
    }

    const { segmentIndex = 0, movingTimeMs = 0, receivedAtMs } = context;
    const anchorPoint = {
      segmentIndex,
      lat: rawPos.lat,
      lng: rawPos.lng,
      accuracy: rawPos.accuracy,
      timestampMs: rawPos.timestampMs,
      cumulativeDistanceMeters: this.totalDistanceMeters,
      movingTimeMs,
    };

    this.prevAcceptedPoint = null;
    this.lastAcceptedPoint = anchorPoint;
    this.prevAcceptedRawPoint = null;
    this.lastAcceptedRawPoint = {
      lat: rawPos.lat,
      lng: rawPos.lng,
      accuracy: rawPos.accuracy,
      timestampMs: rawPos.timestampMs,
    };
    this.kalmanFilter.seed(rawPos.lat, rawPos.lng, rawPos.accuracy, rawPos.timestampMs);
    this.lastAcceptedMoveTsMs = rawPos.timestampMs;
    this.lastAcceptedWallClockMs = Number.isFinite(receivedAtMs)
      ? receivedAtMs
      : rawPos.timestampMs;
    this.lastRawCoordsKey = `${rawPos.lat.toFixed(7)},${rawPos.lng.toFixed(7)},${rawPos.timestampMs}`;
    this.lastRawTimestampMs =
      this.lastRawTimestampMs !== null
        ? Math.max(this.lastRawTimestampMs, rawPos.timestampMs)
        : rawPos.timestampMs;
    this.rawCount += 1;
    this.acceptedCount += 1;
    this.windowPoints.push({
      timestampMs: rawPos.timestampMs,
      cumulativeDistanceMeters: this.totalDistanceMeters,
    });

    return {
      accepted: true,
      isAnchor: true,
      accuracyLevel: classifyAccuracy(rawPos.accuracy, this.config),
      point: anchorPoint,
      deltaMeters: 0,
      newLaps: [],
    };
  }

  #updateSmoothedPace(pointTsMs, cumulativeDistMeters, deviceSpeedMps = null) {
    this.windowPoints.push({
      timestampMs: pointTsMs,
      cumulativeDistanceMeters: cumulativeDistMeters,
    });
    this.#pruneWindow(pointTsMs);

    const hasValidDeviceSpeed =
      Number.isFinite(deviceSpeedMps) &&
      deviceSpeedMps >= this.config.stationarySpeedThresholdMps &&
      deviceSpeedMps <= this.config.maxHumanSpeedMps;

    const alpha = this.config.currentPaceEmaAlpha;

    if (this.windowPoints.length < 2) {
      if (hasValidDeviceSpeed) {
        this.smoothedSpeedMps =
          this.smoothedSpeedMps === null
            ? deviceSpeedMps
            : alpha * deviceSpeedMps + (1 - alpha) * this.smoothedSpeedMps;
      }
      return;
    }

    const oldest = this.windowPoints[0];
    const newest = this.windowPoints[this.windowPoints.length - 1];
    const spanDist = newest.cumulativeDistanceMeters - oldest.cumulativeDistanceMeters;
    const spanSec = (newest.timestampMs - oldest.timestampMs) / 1000;

    if (spanDist < this.config.minPaceWindowDistanceMeters || spanSec <= 0) {
      if (hasValidDeviceSpeed) {
        this.smoothedSpeedMps =
          this.smoothedSpeedMps === null
            ? deviceSpeedMps
            : alpha * deviceSpeedMps + (1 - alpha) * this.smoothedSpeedMps;
      }
      return;
    }

    const rawWindowSpeedMps = spanDist / spanSec;
    if (
      rawWindowSpeedMps < this.config.stationarySpeedThresholdMps ||
      rawWindowSpeedMps > this.config.maxHumanSpeedMps
    ) {
      return;
    }

    const combinedSpeed = hasValidDeviceSpeed
      ? 0.75 * rawWindowSpeedMps + 0.25 * deviceSpeedMps
      : rawWindowSpeedMps;

    if (this.smoothedSpeedMps === null) {
      this.smoothedSpeedMps = combinedSpeed;
    } else {
      this.smoothedSpeedMps = alpha * combinedSpeed + (1 - alpha) * this.smoothedSpeedMps;
    }
  }

  /**
   * Processes one raw GPS fix through the filtering pipeline.
   * Does not compute distance when isRecording === false.
   */
  processPosition(rawPos, context) {
    const {
      isRecording,
      segmentIndex,
      movingTimeMs,
      receivedAtMs,
      existingLaps = [],
      lastLapBoundaryMovingMs = 0,
    } = context;
    const wallClockMs = Number.isFinite(receivedAtMs) ? receivedAtMs : rawPos?.timestampMs;

    if (!isValidRawPosition(rawPos)) {
      this.rawCount += 1;
      this.filteredCount += 1;
      this.filterReasons.invalid += 1;
      return {
        accepted: false,
        reason: 'invalid',
        accuracyLevel: ACCURACY_LEVELS.UNAVAILABLE,
        deltaMeters: 0,
        newLaps: [],
        updatedBoundaryMovingMs: lastLapBoundaryMovingMs,
      };
    }

    const coordsKey = `${rawPos.lat.toFixed(7)},${rawPos.lng.toFixed(7)},${rawPos.timestampMs}`;
    if (
      coordsKey === this.lastRawCoordsKey ||
      (this.lastRawTimestampMs !== null && rawPos.timestampMs <= this.lastRawTimestampMs)
    ) {
      this.rawCount += 1;
      this.filteredCount += 1;
      this.filterReasons.duplicate += 1;
      return {
        accepted: false,
        reason: 'duplicate',
        accuracyLevel: classifyAccuracy(rawPos.accuracy, this.config),
        accuracy: rawPos.accuracy,
        timestampMs: rawPos.timestampMs,
        deltaMeters: 0,
        newLaps: [],
        updatedBoundaryMovingMs: lastLapBoundaryMovingMs,
      };
    }

    this.rawCount += 1;
    this.lastRawCoordsKey = coordsKey;
    this.lastRawTimestampMs = rawPos.timestampMs;

    const accuracyLevel = classifyAccuracy(rawPos.accuracy, this.config);

    // Reject overly imprecise fixes from track & distance, but expose accuracy status honestly
    if (rawPos.accuracy > this.config.maxAcceptedAccuracyMeters) {
      this.filteredCount += 1;
      this.filterReasons.accuracy += 1;
      return {
        accepted: false,
        reason: 'accuracy',
        accuracyLevel,
        accuracy: rawPos.accuracy,
        lat: rawPos.lat,
        lng: rawPos.lng,
        timestampMs: rawPos.timestampMs,
        deltaMeters: 0,
        newLaps: [],
        updatedBoundaryMovingMs: lastLapBoundaryMovingMs,
      };
    }

    // Outside active RECORDING (e.g. READY or PAUSED), keep marker & accuracy live without recording distance
    if (!isRecording) {
      return {
        accepted: false,
        reason: 'not_recording',
        accuracyLevel,
        accuracy: rawPos.accuracy,
        lat: rawPos.lat,
        lng: rawPos.lng,
        timestampMs: rawPos.timestampMs,
        deltaMeters: 0,
        newLaps: [],
        updatedBoundaryMovingMs: lastLapBoundaryMovingMs,
      };
    }

    // First valid point in active segment becomes the anchor with 0 distance delta
    if (!this.lastAcceptedPoint) {
      const anchorPoint = {
        segmentIndex,
        lat: rawPos.lat,
        lng: rawPos.lng,
        accuracy: rawPos.accuracy,
        timestampMs: rawPos.timestampMs,
        cumulativeDistanceMeters: this.totalDistanceMeters,
        movingTimeMs,
      };
      this.prevAcceptedPoint = null;
      this.lastAcceptedPoint = anchorPoint;
      this.prevAcceptedRawPoint = null;
      this.lastAcceptedRawPoint = {
        lat: rawPos.lat,
        lng: rawPos.lng,
        accuracy: rawPos.accuracy,
        timestampMs: rawPos.timestampMs,
      };
      this.kalmanFilter.seed(rawPos.lat, rawPos.lng, rawPos.accuracy, rawPos.timestampMs);
      this.lastAcceptedMoveTsMs = rawPos.timestampMs;
      this.lastAcceptedWallClockMs = wallClockMs;
      this.acceptedCount += 1;
      this.windowPoints.push({
        timestampMs: rawPos.timestampMs,
        cumulativeDistanceMeters: this.totalDistanceMeters,
      });

      return {
        accepted: true,
        isAnchor: true,
        accuracyLevel,
        point: anchorPoint,
        deltaMeters: 0,
        newLaps: [],
        updatedBoundaryMovingMs: lastLapBoundaryMovingMs,
      };
    }

    const refRawPoint = this.lastAcceptedRawPoint || this.lastAcceptedPoint;
    const deltaTimeMs = rawPos.timestampMs - refRawPoint.timestampMs;
    if (deltaTimeMs < this.config.minDeltaTimeMs) {
      this.filteredCount += 1;
      this.filterReasons.duplicate += 1;
      return {
        accepted: false,
        reason: 'min_delta_time',
        accuracyLevel,
        accuracy: rawPos.accuracy,
        lat: rawPos.lat,
        lng: rawPos.lng,
        timestampMs: rawPos.timestampMs,
        deltaMeters: 0,
        newLaps: [],
        updatedBoundaryMovingMs: lastLapBoundaryMovingMs,
      };
    }

    const rawDeltaMeters = calculateHaversineMeters(
      refRawPoint.lat,
      refRawPoint.lng,
      rawPos.lat,
      rawPos.lng
    );
    const rawSpeedMps = rawDeltaMeters / (deltaTimeMs / 1000);

    // Reject impossible teleportation spikes using raw coordinates so Kalman lag never triggers false outliers
    if (rawSpeedMps > this.config.maxHumanSpeedMps) {
      this.filteredCount += 1;
      this.filterReasons.outlier += 1;
      return {
        accepted: false,
        reason: 'outlier',
        accuracyLevel,
        accuracy: rawPos.accuracy,
        lat: rawPos.lat,
        lng: rawPos.lng,
        timestampMs: rawPos.timestampMs,
        deltaMeters: 0,
        newLaps: [],
        updatedBoundaryMovingMs: lastLapBoundaryMovingMs,
      };
    }

    // Reject sudden short-window ~180° backtrack spikes with degraded accuracy (handheld bounce)
    if (
      this.prevAcceptedRawPoint &&
      deltaTimeMs <= this.config.backtrackMaxDeltaTimeMs &&
      rawDeltaMeters < this.config.backtrackMaxDistanceMeters &&
      rawPos.accuracy > refRawPoint.accuracy
    ) {
      const cosLat = Math.cos((refRawPoint.lat * Math.PI) / 180);
      const vx1 = (refRawPoint.lng - this.prevAcceptedRawPoint.lng) * cosLat;
      const vy1 = refRawPoint.lat - this.prevAcceptedRawPoint.lat;
      const vx2 = (rawPos.lng - refRawPoint.lng) * cosLat;
      const vy2 = rawPos.lat - refRawPoint.lat;
      const len1 = Math.hypot(vx1, vy1);
      const len2 = Math.hypot(vx2, vy2);
      if (len1 > 0 && len2 > 0) {
        const cosAngle = (vx1 * vx2 + vy1 * vy2) / (len1 * len2);
        if (cosAngle < this.config.backtrackCosThreshold) {
          this.filteredCount += 1;
          this.filterReasons.drift += 1;
          return {
            accepted: false,
            reason: 'drift',
            accuracyLevel,
            accuracy: rawPos.accuracy,
            lat: rawPos.lat,
            lng: rawPos.lng,
            timestampMs: rawPos.timestampMs,
            deltaMeters: 0,
            newLaps: [],
            updatedBoundaryMovingMs: lastLapBoundaryMovingMs,
          };
        }
      }
    }

    // Suppress stationary GPS drift using raw displacement before Kalman smoothing
    const adaptiveMinDisp = calculateAdaptiveMinDisplacement(rawPos.accuracy, this.config);
    if (
      rawDeltaMeters < adaptiveMinDisp ||
      rawSpeedMps < this.config.stationarySpeedThresholdMps
    ) {
      this.filteredCount += 1;
      this.filterReasons.drift += 1;
      return {
        accepted: false,
        reason: 'drift',
        accuracyLevel,
        accuracy: rawPos.accuracy,
        lat: rawPos.lat,
        lng: rawPos.lng,
        timestampMs: rawPos.timestampMs,
        deltaMeters: 0,
        newLaps: [],
        updatedBoundaryMovingMs: lastLapBoundaryMovingMs,
      };
    }

    // Smooth coordinate via damped-velocity 2D Kalman filter once genuine movement is confirmed
    const kalmanPreview = this.kalmanFilter.preview(
      rawPos.lat,
      rawPos.lng,
      rawPos.accuracy,
      rawPos.timestampMs
    );
    this.kalmanFilter.commit(kalmanPreview);
    const deltaMeters = calculateHaversineMeters(
      this.lastAcceptedPoint.lat,
      this.lastAcceptedPoint.lng,
      kalmanPreview.lat,
      kalmanPreview.lng
    );

    const prevDistMeters = this.totalDistanceMeters;
    const newDistMeters = prevDistMeters + deltaMeters;
    const prevMovingMs = this.lastAcceptedPoint.movingTimeMs ?? movingTimeMs;

    const acceptedPoint = {
      segmentIndex,
      lat: kalmanPreview.lat,
      lng: kalmanPreview.lng,
      accuracy: rawPos.accuracy,
      timestampMs: rawPos.timestampMs,
      cumulativeDistanceMeters: newDistMeters,
      movingTimeMs,
    };

    const lapResult = computeInterpolatedLaps({
      prevDistMeters,
      newDistMeters,
      prevMovingMs,
      newMovingMs: movingTimeMs,
      prevTimestampMs: this.lastAcceptedPoint.timestampMs,
      newTimestampMs: rawPos.timestampMs,
      existingLaps,
      lastLapBoundaryMovingMs,
      config: this.config,
    });

    this.totalDistanceMeters = newDistMeters;
    this.prevAcceptedPoint = this.lastAcceptedPoint;
    this.lastAcceptedPoint = acceptedPoint;
    this.prevAcceptedRawPoint = this.lastAcceptedRawPoint;
    this.lastAcceptedRawPoint = {
      lat: rawPos.lat,
      lng: rawPos.lng,
      accuracy: rawPos.accuracy,
      timestampMs: rawPos.timestampMs,
    };
    this.lastAcceptedMoveTsMs = rawPos.timestampMs;
    this.lastAcceptedWallClockMs = wallClockMs;
    this.acceptedCount += 1;
    if (deltaTimeMs > this.config.currentPaceStaleTimeoutMs) {
      // Reset stale pre-stop EMA pace when resuming stride after a long pause/stop
      this.smoothedSpeedMps = null;
    }
    this.#updateSmoothedPace(rawPos.timestampMs, newDistMeters, rawPos.speedMps ?? null);

    return {
      accepted: true,
      isAnchor: false,
      accuracyLevel,
      point: acceptedPoint,
      deltaMeters,
      newLaps: lapResult.newLaps,
      updatedBoundaryMovingMs: lapResult.updatedBoundaryMovingMs,
    };
  }

  getDebugStats() {
    return {
      rawGpsPoints: this.rawCount,
      acceptedGpsPoints: this.acceptedCount,
      filteredGpsPoints: this.filteredCount,
      filterReasons: { ...this.filterReasons },
    };
  }
}

/**
 * Single-owner wrapper around navigator.geolocation.watchPosition.
 * Guarantees no duplicate active watchers and classifies platform errors accurately.
 */
export class GpsWatcher {
  constructor(config = DEFAULT_GPS_CONFIG) {
    this.config = { ...DEFAULT_GPS_CONFIG, ...config };
    this.watchId = null;
    this.lastOnPosition = null;
    this.lastOnError = null;
    this.nudgeInFlight = false;
  }

  isSupported() {
    return (
      typeof navigator !== 'undefined' &&
      'geolocation' in navigator &&
      typeof navigator.geolocation.watchPosition === 'function'
    );
  }

  async checkPermissionState() {
    if (!this.isSupported()) return 'unsupported';
    if (
      typeof navigator !== 'undefined' &&
      navigator.permissions &&
      typeof navigator.permissions.query === 'function'
    ) {
      try {
        const status = await navigator.permissions.query({ name: 'geolocation' });
        return status.state; // 'granted' | 'prompt' | 'denied'
      } catch {
        return 'unknown';
      }
    }
    return 'unknown';
  }

  isWatching() {
    return this.watchId !== null;
  }

  start(onPosition, onError) {
    if (!this.isSupported()) {
      onError?.({
        code: GPS_ERROR_CODES.UNSUPPORTED,
        message: 'This browser or device does not support the Geolocation API.',
      });
      return false;
    }

    // Idempotent guard: never create duplicate watchers
    this.lastOnPosition = onPosition || null;
    this.lastOnError = onError || null;
    if (this.watchId !== null) {
      return true;
    }

    const options = {
      enableHighAccuracy: true,
      maximumAge: this.config.watchMaximumAgeMs,
      timeout: this.config.watchTimeoutMs,
    };

    this.watchId = navigator.geolocation.watchPosition(
      (position) => {
        onPosition?.({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
          speedMps:
            Number.isFinite(position.coords.speed) && position.coords.speed >= 0
              ? position.coords.speed
              : null,
          timestampMs: Number.isFinite(position.timestamp)
            ? position.timestamp
            : Date.now(),
        });
      },
      (geoError) => {
        const mapped = this.#mapGeolocationError(geoError);
        if (mapped.code === GPS_ERROR_CODES.PERMISSION_DENIED) {
          this.stop();
        }
        onError?.(mapped);
      },
      options
    );

    return true;
  }

  /**
   * Fires a single getCurrentPosition request to nudge stalled mobile GPS chips.
   */
  nudge() {
    if (
      !this.isSupported() ||
      this.nudgeInFlight ||
      !this.lastOnPosition ||
      typeof navigator.geolocation.getCurrentPosition !== 'function'
    ) {
      return false;
    }
    this.nudgeInFlight = true;
    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          this.nudgeInFlight = false;
          this.lastOnPosition?.({
            lat: position.coords.latitude,
            lng: position.coords.longitude,
            accuracy: position.coords.accuracy,
            speedMps:
              Number.isFinite(position.coords.speed) && position.coords.speed >= 0
                ? position.coords.speed
                : null,
            timestampMs: Number.isFinite(position.timestamp)
              ? position.timestamp
              : Date.now(),
          });
        },
        () => {
          this.nudgeInFlight = false;
        },
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: 5000,
        }
      );
      return true;
    } catch {
      this.nudgeInFlight = false;
      return false;
    }
  }

  /**
   * Cleanly tears down and re-registers watchPosition when browser throttling/signal stalls occur.
   */
  restart() {
    if (!this.lastOnPosition) return false;
    this.stop();
    return this.start(this.lastOnPosition, this.lastOnError);
  }

  stop() {
    if (this.watchId !== null && this.isSupported()) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
  }

  #mapGeolocationError(err) {
    const code = err?.code;
    if (code === 1) {
      return {
        code: GPS_ERROR_CODES.PERMISSION_DENIED,
        message:
          'Location permission was denied. Enable location access for this site in your browser settings.',
      };
    }
    if (code === 2) {
      return {
        code: GPS_ERROR_CODES.POSITION_UNAVAILABLE,
        message:
          'GPS signal is currently unavailable. Ensure device Location/GPS is enabled in an open area.',
      };
    }
    if (code === 3) {
      return {
        code: GPS_ERROR_CODES.TIMEOUT,
        message:
          'GPS signal search timed out. The tracker will keep trying to acquire your position.',
      };
    }
    return {
      code: GPS_ERROR_CODES.POSITION_UNAVAILABLE,
      message: err?.message || 'Failed to read device GPS position.',
    };
  }
}
