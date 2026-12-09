import {
  ACCURACY_LEVELS, DEFAULT_GPS_CONFIG, calculateAdaptiveMinDisplacement, calculateHaversineMeters,
  classifyAccuracy, computeInterpolatedLaps, isConsistentOutlierSequence, isValidRawPosition,
  type AccuracyLevel, type GpsConfig, type GpsDebugStats, type GpsFilterReasons,
  type GpsProcessContext, type GpsProcessResult, type GpsSeedAnchorContext,
  type RawPosition, type TrackPoint,
} from './gps-math';
import { GpsKalmanFilter } from './gps-kalman';
import { RollingPaceEstimator } from './gps-pace';

interface RawPointRef {
  lat: number;
  lng: number;
  accuracy: number;
  timestampMs: number;
}

export * from './gps-math';
export { GpsKalmanFilter } from './gps-kalman';
export { GpsWatcher } from './gps-watcher';

export class GpsTrackProcessor {
  config: GpsConfig;
  kalmanFilter: GpsKalmanFilter;
  prevAcceptedPoint: TrackPoint | null = null;
  lastAcceptedPoint: TrackPoint | null = null;
  prevAcceptedRawPoint: RawPointRef | null = null;
  lastAcceptedRawPoint: RawPointRef | null = null;
  consecutiveOutliers: RawPointRef[] = [];
  lastRawTimestampMs: number | null = null;
  lastRawCoordsKey: string | null = null;
  paceEstimator = new RollingPaceEstimator();
  lastAcceptedMoveTsMs: number | null = null;
  lastAcceptedWallClockMs: number | null = null;
  totalDistanceMeters: number = 0;
  rawCount: number = 0;
  acceptedCount: number = 0;
  filteredCount: number = 0;
  filterReasons: GpsFilterReasons = {
    invalid: 0,
    duplicate: 0,
    accuracy: 0,
    outlier: 0,
    drift: 0,
  };

  constructor(config: Partial<GpsConfig> = DEFAULT_GPS_CONFIG) {
    this.config = { ...DEFAULT_GPS_CONFIG, ...config };
    this.kalmanFilter = new GpsKalmanFilter(
      this.config.kalmanProcessNoiseMps,
      this.config.kalmanMinAccuracyMeters
    );
    this.reset();
  }

  setConfig(nextConfig: Partial<GpsConfig> = {}): void {
    this.config = { ...DEFAULT_GPS_CONFIG, ...nextConfig };
    this.kalmanFilter?.setProcessNoise(this.config.kalmanProcessNoiseMps);
  }

  reset(): void {
    this.prevAcceptedPoint = null;
    this.lastAcceptedPoint = null;
    this.prevAcceptedRawPoint = null;
    this.lastAcceptedRawPoint = null;
    this.consecutiveOutliers = [];
    this.kalmanFilter?.reset();
    this.lastRawTimestampMs = null;
    this.lastRawCoordsKey = null;
    this.paceEstimator.reset();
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
  startNewSegment(): void {
    this.prevAcceptedPoint = null;
    this.lastAcceptedPoint = null;
    this.prevAcceptedRawPoint = null;
    this.lastAcceptedRawPoint = null;
    this.consecutiveOutliers = [];
    this.kalmanFilter?.reset();
    this.paceEstimator.reset();
    this.lastAcceptedMoveTsMs = null;
    this.lastAcceptedWallClockMs = null;
  }

  /**
   * Rehydrates processor state deterministically from recovered IndexedDB track points.
   */
  restoreFromPoints(points: ReadonlyArray<TrackPoint> = []): void {
    this.reset();
    if (!Array.isArray(points) || points.length === 0) return;

    let maxSegmentIndex = -1;
    for (const pt of points) {
      if (!isValidRawPosition(pt)) continue;
      const validPt: TrackPoint = pt as TrackPoint;
      this.rawCount += 1;
      this.acceptedCount += 1;
      if (validPt.segmentIndex !== maxSegmentIndex) {
        this.paceEstimator.reset();
        this.prevAcceptedPoint = null;
        this.prevAcceptedRawPoint = null;
        maxSegmentIndex = validPt.segmentIndex;
      } else {
        this.prevAcceptedPoint = this.lastAcceptedPoint;
        this.prevAcceptedRawPoint = this.lastAcceptedRawPoint;
      }
      this.lastAcceptedPoint = {
        lat: validPt.lat,
        lng: validPt.lng,
        accuracy: validPt.accuracy,
        timestampMs: validPt.timestampMs,
        cumulativeDistanceMeters: validPt.cumulativeDistanceMeters,
        movingTimeMs: validPt.movingTimeMs ?? 0,
        segmentIndex: validPt.segmentIndex,
      };
      this.lastAcceptedRawPoint = {
        lat: validPt.lat,
        lng: validPt.lng,
        accuracy: validPt.accuracy,
        timestampMs: validPt.timestampMs,
      };
      this.kalmanFilter.seed(validPt.lat, validPt.lng, validPt.accuracy, validPt.timestampMs);
      this.totalDistanceMeters = Math.max(
        this.totalDistanceMeters,
        validPt.cumulativeDistanceMeters || 0
      );
      this.lastRawTimestampMs = validPt.timestampMs;
      this.lastAcceptedMoveTsMs = validPt.timestampMs;
      this.paceEstimator.pushAnchor(validPt.timestampMs, validPt.cumulativeDistanceMeters);
    }
    this.paceEstimator.prune(this.lastAcceptedMoveTsMs || 0, this.config.currentPaceWindowSeconds);
  }

  /**
   * Returns smoothed Current Pace (sec/km) for display only, or null (--:--) when paused/stale/insufficient.
   */
  getCurrentPaceSecPerKm(nowMs: number, isRecording: boolean): number | null {
    const referenceTsMs = this.lastAcceptedWallClockMs ?? this.lastAcceptedMoveTsMs;
    return this.paceEstimator.getCurrentPaceSecPerKm(
      nowMs,
      isRecording,
      referenceTsMs,
      this.config.currentPaceStaleTimeoutMs
    );
  }

  /**
   * Seeds an initial segment anchor immediately from a fresh pre-locked GPS position
   * so the first few meters after Start or Resume are not missed waiting for the next fix.
   */
  seedAnchor(rawPos: RawPosition, context: GpsSeedAnchorContext = {}): GpsProcessResult {
    if (this.lastAcceptedPoint) return { accepted: false, reason: 'already_anchored' };
    if (!isValidRawPosition(rawPos)) return { accepted: false, reason: 'invalid' };
    if (rawPos.accuracy > this.config.maxAcceptedAccuracyMeters) {
      return { accepted: false, reason: 'accuracy' };
    }

    const { segmentIndex = 0, movingTimeMs = 0, receivedAtMs } = context;
    const anchorPoint: TrackPoint = {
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
    this.lastAcceptedWallClockMs =
      typeof receivedAtMs === 'number' && Number.isFinite(receivedAtMs)
        ? receivedAtMs
        : rawPos.timestampMs;
    this.lastRawCoordsKey = `${rawPos.lat.toFixed(7)},${rawPos.lng.toFixed(7)},${rawPos.timestampMs}`;
    this.lastRawTimestampMs =
      this.lastRawTimestampMs !== null
        ? Math.max(this.lastRawTimestampMs, rawPos.timestampMs)
        : rawPos.timestampMs;
    this.rawCount += 1;
    this.acceptedCount += 1;
    this.paceEstimator.pushAnchor(rawPos.timestampMs, this.totalDistanceMeters);

    return {
      accepted: true,
      isAnchor: true,
      accuracyLevel: classifyAccuracy(rawPos.accuracy, this.config),
      point: anchorPoint,
      deltaMeters: 0,
      newLaps: [],
    };
  }

  #rejected(
    reason: string,
    accuracyLevel: AccuracyLevel,
    lastLapBoundaryMovingMs: number,
    rawPos?: RawPosition,
    includeCoords = true
  ): GpsProcessResult {
    return {
      accepted: false,
      reason,
      accuracyLevel,
      ...(rawPos ? { accuracy: rawPos.accuracy, timestampMs: rawPos.timestampMs } : {}),
      ...(rawPos && includeCoords ? { lat: rawPos.lat, lng: rawPos.lng } : {}),
      deltaMeters: 0,
      newLaps: [],
      updatedBoundaryMovingMs: lastLapBoundaryMovingMs,
    };
  }

  /**
   * Processes one raw GPS fix through the filtering pipeline.
   * Does not compute distance when isRecording === false.
   */
  processPosition(rawPos: RawPosition, context: GpsProcessContext): GpsProcessResult {
    const {
      isRecording,
      segmentIndex,
      movingTimeMs,
      receivedAtMs,
      existingLaps = [],
      lastLapBoundaryMovingMs = 0,
    } = context;
    const wallClockMs =
      typeof receivedAtMs === 'number' && Number.isFinite(receivedAtMs)
        ? receivedAtMs
        : rawPos?.timestampMs;

    if (!isValidRawPosition(rawPos)) {
      this.rawCount += 1;
      this.filteredCount += 1;
      this.filterReasons.invalid += 1;
      return this.#rejected('invalid', ACCURACY_LEVELS.UNAVAILABLE, lastLapBoundaryMovingMs);
    }

    const coordsKey = `${rawPos.lat.toFixed(7)},${rawPos.lng.toFixed(7)},${rawPos.timestampMs}`;
    if (
      coordsKey === this.lastRawCoordsKey ||
      (this.lastRawTimestampMs !== null && rawPos.timestampMs <= this.lastRawTimestampMs)
    ) {
      this.rawCount += 1;
      this.filteredCount += 1;
      this.filterReasons.duplicate += 1;
      return this.#rejected(
        'duplicate',
        classifyAccuracy(rawPos.accuracy, this.config),
        lastLapBoundaryMovingMs,
        rawPos,
        false
      );
    }

    this.rawCount += 1;
    this.lastRawCoordsKey = coordsKey;
    this.lastRawTimestampMs = rawPos.timestampMs;

    const accuracyLevel = classifyAccuracy(rawPos.accuracy, this.config);

    // Reject overly imprecise fixes; allow soft 50m tier mid-recording (Kalman down-weights R=acc²)
    const accCap = isRecording && this.lastAcceptedPoint
      ? Math.max(this.config.maxAcceptedAccuracyMeters, 50)
      : this.config.maxAcceptedAccuracyMeters;
    if (rawPos.accuracy > accCap) {
      this.filteredCount += 1;
      this.filterReasons.accuracy += 1;
      return this.#rejected('accuracy', accuracyLevel, lastLapBoundaryMovingMs, rawPos);
    }

    // Outside active RECORDING (e.g. READY or PAUSED), keep marker & accuracy live without recording distance
    if (!isRecording) {
      return this.#rejected('not_recording', accuracyLevel, lastLapBoundaryMovingMs, rawPos);
    }

    // First valid point in active segment becomes the anchor with 0 distance delta
    if (!this.lastAcceptedPoint) {
      const anchorPoint: TrackPoint = {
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
      this.paceEstimator.pushAnchor(rawPos.timestampMs, this.totalDistanceMeters);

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
      return this.#rejected('min_delta_time', accuracyLevel, lastLapBoundaryMovingMs, rawPos);
    }

    const rawDeltaMeters = calculateHaversineMeters(
      refRawPoint.lat,
      refRawPoint.lng,
      rawPos.lat,
      rawPos.lng
    );
    const rawSpeedMps = rawDeltaMeters / (deltaTimeMs / 1000);

    // Reject isolated teleport spikes; break deadlock if 3 consistent fixes confirm genuine motion
    if (rawSpeedMps > this.config.maxHumanSpeedMps) {
      this.consecutiveOutliers.push({ lat: rawPos.lat, lng: rawPos.lng, accuracy: rawPos.accuracy, timestampMs: rawPos.timestampMs });
      if (this.consecutiveOutliers.length > 3) this.consecutiveOutliers.shift();
      if (!isConsistentOutlierSequence(this.consecutiveOutliers)) {
        this.filteredCount += 1;
        this.filterReasons.outlier += 1;
        return this.#rejected('outlier', accuracyLevel, lastLapBoundaryMovingMs, rawPos);
      }
      this.consecutiveOutliers = [];
      this.kalmanFilter.seed(rawPos.lat, rawPos.lng, rawPos.accuracy, rawPos.timestampMs);
    } else {
      this.consecutiveOutliers = [];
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
          return this.#rejected('drift', accuracyLevel, lastLapBoundaryMovingMs, rawPos);
        }
      }
    }

    // Suppress stationary GPS drift using raw displacement before Kalman smoothing
    const adaptiveMinDisp = calculateAdaptiveMinDisplacement(rawPos.accuracy, this.config);
    if (
      rawDeltaMeters < adaptiveMinDisp ||
      rawSpeedMps < this.config.stationarySpeedThresholdMps
    ) {
      if (this.paceEstimator.updateFromDeviceSpeed(rawPos.speedMps ?? null, this.config)) {
        this.lastAcceptedWallClockMs = wallClockMs;
      }
      this.filteredCount += 1;
      this.filterReasons.drift += 1;
      return this.#rejected('drift', accuracyLevel, lastLapBoundaryMovingMs, rawPos);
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

    const acceptedPoint: TrackPoint = {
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
      this.paceEstimator.smoothedSpeedMps = null;
    }
    this.paceEstimator.update(
      rawPos.timestampMs,
      newDistMeters,
      this.config,
      rawPos.speedMps ?? null
    );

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

  getDebugStats(): GpsDebugStats {
    return {
      rawGpsPoints: this.rawCount,
      acceptedGpsPoints: this.acceptedCount,
      filteredGpsPoints: this.filteredCount,
      filterReasons: { ...this.filterReasons },
    };
  }
}

