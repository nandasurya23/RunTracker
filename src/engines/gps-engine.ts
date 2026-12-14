import {
  ACCURACY_LEVELS, DEFAULT_GPS_CONFIG, calculateAdaptiveMinDisplacement, calculateHaversineMeters,
  classifyAccuracy, computeInterpolatedLaps, isConsistentOutlierSequence, isValidRawPosition,
  type AccuracyLevel, type GpsConfig, type GpsDebugStats, type GpsFilterReasons,
  type GpsProcessContext, type GpsProcessResult, type GpsSeedAnchorContext,
  type RawPosition, type TrackPoint,
} from './gps-math';
import { GpsKalmanFilter } from './gps-kalman';
import { RollingPaceEstimator } from './gps-pace';
import {
  GPS_SIGNAL_STATES,
  MOTION_STATES,
  GpsSignalStateMachine,
  MotionStateMachine,
  RawTelemetryBuffer,
  TimestampNormalizer,
  type GpsSignalState,
  type MotionState,
  type RawTelemetryEntry,
} from './gps-state';

interface RawPointRef {
  lat: number;
  lng: number;
  accuracy: number;
  timestampMs: number;
}

export * from './gps-math';
export * from './gps-state';
export { GpsKalmanFilter } from './gps-kalman';
export { GpsWatcher } from './gps-watcher';

export class GpsTrackProcessor {
  config: GpsConfig;
  kalmanFilter: GpsKalmanFilter;
  timestampNormalizer = new TimestampNormalizer();
  signalMachine = new GpsSignalStateMachine();
  motionMachine = new MotionStateMachine();
  telemetryBuffer = new RawTelemetryBuffer();

  prevAcceptedPoint: TrackPoint | null = null;
  lastAcceptedPoint: TrackPoint | null = null;
  prevAcceptedRawPoint: RawPointRef | null = null;
  lastAcceptedRawPoint: RawPointRef | null = null;
  lastAcceptedSpeedMps: number | null = null;
  consecutiveOutliers: RawPointRef[] = [];
  lastRawTimestampMs: number | null = null;
  lastUsableRawTimestampMs: number | null = null;
  lastRawCoordsKey: string | null = null;
  paceEstimator = new RollingPaceEstimator();
  lastAcceptedMoveTsMs: number | null = null;
  lastAcceptedWallClockMs: number | null = null;
  totalDistanceMeters: number = 0;
  rawCount: number = 0;
  acceptedCount: number = 0;
  segmentAcceptedCount: number = 0;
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

  get signalState(): GpsSignalState {
    return this.signalMachine.state;
  }

  get motionState(): MotionState {
    return this.motionMachine.state;
  }

  get preciseLocationSuspectedOff(): boolean {
    return this.signalMachine.preciseLocationSuspectedOff;
  }

  setConfig(nextConfig: Partial<GpsConfig> = {}): void {
    this.config = { ...DEFAULT_GPS_CONFIG, ...nextConfig };
    this.kalmanFilter?.setProcessNoise(this.config.kalmanProcessNoiseMps);
    this.kalmanFilter?.setMinAccuracy(this.config.kalmanMinAccuracyMeters);
  }

  reset(): void {
    this.prevAcceptedPoint = null;
    this.lastAcceptedPoint = null;
    this.prevAcceptedRawPoint = null;
    this.lastAcceptedRawPoint = null;
    this.lastAcceptedSpeedMps = null;
    this.consecutiveOutliers = [];
    this.kalmanFilter?.reset();
    this.timestampNormalizer.reset();
    this.signalMachine.reset();
    this.motionMachine.reset();
    this.telemetryBuffer.reset();
    this.lastRawTimestampMs = null;
    this.lastUsableRawTimestampMs = null;
    this.lastRawCoordsKey = null;
    this.paceEstimator.resetAll();
    this.lastAcceptedMoveTsMs = null;
    this.lastAcceptedWallClockMs = null;
    this.totalDistanceMeters = 0;
    this.rawCount = 0;
    this.acceptedCount = 0;
    this.segmentAcceptedCount = 0;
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
   * Starts a fresh route segment on Resume or Gap Recovery so movement while Paused/Lost
   * never draws a straight teleport line or adds phantom distance.
   */
  startNewSegment(): void {
    this.prevAcceptedPoint = null;
    this.lastAcceptedPoint = null;
    this.prevAcceptedRawPoint = null;
    this.lastAcceptedRawPoint = null;
    this.lastAcceptedSpeedMps = null;
    this.consecutiveOutliers = [];
    this.kalmanFilter?.reset();
    this.motionMachine.reset();
    this.paceEstimator.reset();
    this.segmentAcceptedCount = 0;
    this.lastAcceptedMoveTsMs = null;
    this.lastAcceptedWallClockMs = null;
  }

  markSignalLost(): void {
    this.signalMachine.markLost();
  }

  getRawTelemetry(): ReadonlyArray<RawTelemetryEntry> {
    return this.telemetryBuffer.getAll();
  }

  /**
   * Rehydrates processor state deterministically from recovered IndexedDB track points.
   */
  restoreFromPoints(points: ReadonlyArray<TrackPoint> = []): void {
    this.reset();
    if (!Array.isArray(points) || points.length === 0) return;

    let maxSegmentIndex = -1;
    let currentSegmentCount = 0;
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
        currentSegmentCount = 1;
      } else {
        this.prevAcceptedPoint = this.lastAcceptedPoint;
        this.prevAcceptedRawPoint = this.lastAcceptedRawPoint;
        currentSegmentCount += 1;
      }
      this.lastAcceptedPoint = {
        lat: validPt.lat,
        lng: validPt.lng,
        rawLat: validPt.rawLat,
        rawLng: validPt.rawLng,
        accuracy: validPt.accuracy,
        timestampMs: validPt.timestampMs,
        cumulativeDistanceMeters: validPt.cumulativeDistanceMeters,
        movingTimeMs: validPt.movingTimeMs ?? 0,
        segmentIndex: validPt.segmentIndex,
      };
      this.lastAcceptedRawPoint = {
        lat: validPt.rawLat ?? validPt.lat,
        lng: validPt.rawLng ?? validPt.lng,
        accuracy: validPt.accuracy,
        timestampMs: validPt.timestampMs,
      };
      this.totalDistanceMeters = Math.max(
        this.totalDistanceMeters,
        validPt.cumulativeDistanceMeters || 0
      );
      this.lastRawTimestampMs =
        this.lastRawTimestampMs !== null
          ? Math.max(this.lastRawTimestampMs, validPt.timestampMs)
          : validPt.timestampMs;
      this.lastUsableRawTimestampMs =
        this.lastUsableRawTimestampMs !== null
          ? Math.max(this.lastUsableRawTimestampMs, validPt.timestampMs)
          : validPt.timestampMs;
      this.timestampNormalizer.seed(validPt.timestampMs);
      this.lastAcceptedMoveTsMs = validPt.timestampMs;
      this.paceEstimator.pushAnchor(validPt.timestampMs, validPt.cumulativeDistanceMeters);
    }
    this.segmentAcceptedCount = currentSegmentCount;
    if (this.lastAcceptedPoint) {
      this.kalmanFilter.seed(
        this.lastAcceptedPoint.lat,
        this.lastAcceptedPoint.lng,
        this.lastAcceptedPoint.accuracy,
        this.lastAcceptedPoint.timestampMs
      );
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
   * Returns smoothed Current Speed (km/h) for display/walking analytics, or null when paused/stale.
   */
  getCurrentSpeedKmh(nowMs: number, isRecording: boolean): number | null {
    const referenceTsMs = this.lastAcceptedWallClockMs ?? this.lastAcceptedMoveTsMs;
    const speedMps = this.paceEstimator.getCurrentSpeedMps(
      nowMs,
      isRecording,
      referenceTsMs,
      this.config.currentPaceStaleTimeoutMs
    );
    return speedMps !== null ? speedMps * 3.6 : null;
  }

  /**
   * Returns spike-immune session Max Speed (km/h) derived from smoothed rolling windows.
   */
  getMaxSpeedKmh(): number | null {
    const maxMps = this.paceEstimator.getMaxSpeedMps();
    return maxMps !== null ? maxMps * 3.6 : null;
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
    // P2-8: Keep anchor timestamp strictly in GNSS domain so system-clock skew never drops fresh fixes
    const anchorTsMs = rawPos.timestampMs;

    const anchorPoint: TrackPoint = {
      segmentIndex,
      lat: rawPos.lat,
      lng: rawPos.lng,
      rawLat: rawPos.lat,
      rawLng: rawPos.lng,
      accuracy: rawPos.accuracy,
      timestampMs: anchorTsMs,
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
      timestampMs: anchorTsMs,
    };
    this.lastAcceptedSpeedMps = null;
    this.kalmanFilter.seed(rawPos.lat, rawPos.lng, rawPos.accuracy, anchorTsMs);
    this.motionMachine.onAnchor(anchorTsMs);
    this.signalMachine.onFix(
      rawPos.accuracy,
      this.config.goodAccuracyMaxMeters,
      this.config.fairAccuracyMaxMeters,
      this.config.maxAcceptedAccuracyMeters,
      this.config.softAccuracyMaxMeters,
      true
    );
    const wallClockMs =
      typeof receivedAtMs === 'number' && Number.isFinite(receivedAtMs) ? receivedAtMs : anchorTsMs;
    this.lastAcceptedMoveTsMs = anchorTsMs;
    this.lastAcceptedWallClockMs = wallClockMs;
    this.lastRawCoordsKey = `${rawPos.lat.toFixed(7)},${rawPos.lng.toFixed(7)},${rawPos.timestampMs}`;
    this.lastRawTimestampMs =
      this.lastRawTimestampMs !== null
        ? Math.max(this.lastRawTimestampMs, rawPos.timestampMs)
        : rawPos.timestampMs;
    this.lastUsableRawTimestampMs =
      this.lastUsableRawTimestampMs !== null
        ? Math.max(this.lastUsableRawTimestampMs, rawPos.timestampMs)
        : rawPos.timestampMs;
    this.timestampNormalizer.seed(rawPos.timestampMs, wallClockMs);
    this.rawCount += 1;
    this.acceptedCount += 1;
    this.segmentAcceptedCount = 1;
    this.paceEstimator.pushAnchor(anchorTsMs, this.totalDistanceMeters);

    this.telemetryBuffer.push(rawPos, {
      receivedAtMs: wallClockMs,
      outcome: 'anchor',
      deltaMeters: 0,
      rawSpeedMps: 0,
      mahalanobis: 0,
      signalState: this.signalMachine.state,
      motionState: this.motionMachine.state,
    });

    return {
      accepted: true,
      isAnchor: true,
      accuracyLevel: classifyAccuracy(rawPos.accuracy, this.config),
      point: anchorPoint,
      deltaMeters: 0,
      newLaps: [],
      signalState: this.signalMachine.state,
      motionState: this.motionMachine.state,
    };
  }

  #commitAnchor(
    rawPos: RawPosition,
    segmentIndex: number,
    movingTimeMs: number,
    wallClockMs: number,
    accuracyLevel: AccuracyLevel,
    lastLapBoundaryMovingMs: number,
    segmentBreak: boolean
  ): GpsProcessResult {
    const anchorPoint: TrackPoint = {
      segmentIndex,
      lat: rawPos.lat,
      lng: rawPos.lng,
      rawLat: rawPos.lat,
      rawLng: rawPos.lng,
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
    this.lastAcceptedSpeedMps = null;
    this.consecutiveOutliers = [];
    this.kalmanFilter.seed(rawPos.lat, rawPos.lng, rawPos.accuracy, rawPos.timestampMs);
    this.motionMachine.onAnchor(rawPos.timestampMs);
    this.paceEstimator.reset();
    this.paceEstimator.pushAnchor(rawPos.timestampMs, this.totalDistanceMeters);
    this.lastAcceptedMoveTsMs = rawPos.timestampMs;
    this.lastAcceptedWallClockMs = wallClockMs;
    this.acceptedCount += 1;
    this.segmentAcceptedCount = 1;

    this.telemetryBuffer.push(rawPos, {
      receivedAtMs: wallClockMs,
      outcome: segmentBreak ? 'gap_reanchor' : 'anchor',
      reason: segmentBreak ? 'segment_break_reanchor' : undefined,
      deltaMeters: 0,
      rawSpeedMps: 0,
      mahalanobis: 0,
      signalState: this.signalMachine.state,
      motionState: this.motionMachine.state,
    });

    return {
      accepted: true,
      isAnchor: true,
      segmentBreak,
      accuracyLevel,
      point: anchorPoint,
      deltaMeters: 0,
      newLaps: [],
      updatedBoundaryMovingMs: lastLapBoundaryMovingMs,
      signalState: this.signalMachine.state,
      motionState: this.motionMachine.state,
    };
  }

  #rejected(
    reason: string,
    accuracyLevel: AccuracyLevel,
    lastLapBoundaryMovingMs: number,
    wallClockMs: number,
    rawPos?: RawPosition,
    includeCoords = true,
    rawSpeedMps: number | null = null,
    mahalanobis: number | null = null
  ): GpsProcessResult {
    this.telemetryBuffer.push(rawPos, {
      receivedAtMs: wallClockMs,
      outcome: 'rejected',
      reason,
      deltaMeters: 0,
      rawSpeedMps,
      mahalanobis,
      signalState: this.signalMachine.state,
      motionState: this.motionMachine.state,
    });
    return {
      accepted: false,
      reason,
      accuracyLevel,
      ...(rawPos ? { accuracy: rawPos.accuracy, timestampMs: rawPos.timestampMs } : {}),
      ...(rawPos && includeCoords ? { lat: rawPos.lat, lng: rawPos.lng } : {}),
      deltaMeters: 0,
      newLaps: [],
      updatedBoundaryMovingMs: lastLapBoundaryMovingMs,
      signalState: this.signalMachine.state,
      motionState: this.motionMachine.state,
      ...(mahalanobis !== null ? { mahalanobis } : {}),
    };
  }

  /**
   * Processes one raw GPS fix through the GPS Engine 3.0 filtering pipeline.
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
        : rawPos?.timestampMs ?? Date.now();

    if (!isValidRawPosition(rawPos)) {
      this.rawCount += 1;
      this.filteredCount += 1;
      this.filterReasons.invalid += 1;
      return this.#rejected('invalid', ACCURACY_LEVELS.UNAVAILABLE, lastLapBoundaryMovingMs, wallClockMs);
    }

    const coordsKey = `${rawPos.lat.toFixed(7)},${rawPos.lng.toFixed(7)},${rawPos.timestampMs}`;
    const normTs = this.timestampNormalizer.normalize(rawPos.timestampMs, receivedAtMs);
    if (
      coordsKey === this.lastRawCoordsKey ||
      normTs.isBackwardOrDuplicate ||
      normTs.isStaleCache ||
      (this.lastRawTimestampMs !== null && rawPos.timestampMs <= this.lastRawTimestampMs)
    ) {
      this.rawCount += 1;
      this.filteredCount += 1;
      this.filterReasons.duplicate += 1;
      return this.#rejected(
        normTs.isStaleCache ? 'stale_cache' : 'duplicate',
        classifyAccuracy(rawPos.accuracy, this.config),
        lastLapBoundaryMovingMs,
        wallClockMs,
        rawPos,
        false
      );
    }

    const prevUsableRawTsMs = this.lastUsableRawTimestampMs;
    this.rawCount += 1;
    this.lastRawCoordsKey = coordsKey;
    this.lastRawTimestampMs = rawPos.timestampMs;

    const accuracyLevel = classifyAccuracy(rawPos.accuracy, this.config);
    this.signalMachine.onFix(
      rawPos.accuracy,
      this.config.goodAccuracyMaxMeters,
      this.config.fairAccuracyMaxMeters,
      this.config.maxAcceptedAccuracyMeters,
      this.config.softAccuracyMaxMeters,
      isRecording
    );

    // Reject overly imprecise fixes; mid-recording soft tier is truly down-weighted by ENU Kalman R=acc^2
    const accCap =
      isRecording && this.lastAcceptedPoint
        ? Math.max(this.config.maxAcceptedAccuracyMeters, this.config.softAccuracyMaxMeters)
        : this.config.maxAcceptedAccuracyMeters;
    if (rawPos.accuracy > accCap) {
      this.filteredCount += 1;
      this.filterReasons.accuracy += 1;
      return this.#rejected('accuracy', accuracyLevel, lastLapBoundaryMovingMs, wallClockMs, rawPos);
    }
    // P1-2: Only advance gap-recovery timestamp after passing the accuracy gate so poor
    // cell/Wi-Fi fixes inside tunnels never mask a genuine GPS signal dropout.
    this.lastUsableRawTimestampMs = rawPos.timestampMs;

    // Outside active RECORDING (e.g. READY or PAUSED), keep marker & accuracy live without recording distance or bloating telemetry buffer
    if (!isRecording) {
      return this.#rejected('not_recording', accuracyLevel, lastLapBoundaryMovingMs, wallClockMs, rawPos);
    }

    // First valid point in active segment becomes the anchor with 0 distance delta
    if (!this.lastAcceptedPoint) {
      return this.#commitAnchor(
        rawPos,
        segmentIndex,
        movingTimeMs,
        wallClockMs,
        accuracyLevel,
        lastLapBoundaryMovingMs,
        false
      );
    }

    const refRawPoint = this.lastAcceptedRawPoint || this.lastAcceptedPoint;
    const deltaTimeMs = rawPos.timestampMs - refRawPoint.timestampMs;
    if (deltaTimeMs < this.config.minDeltaTimeMs) {
      this.filteredCount += 1;
      this.filterReasons.duplicate += 1;
      return this.#rejected(
        'min_delta_time',
        accuracyLevel,
        lastLapBoundaryMovingMs,
        wallClockMs,
        rawPos
      );
    }

    const dtSec = deltaTimeMs / 1000;
    const rawDeltaMeters = calculateHaversineMeters(
      refRawPoint.lat,
      refRawPoint.lng,
      rawPos.lat,
      rawPos.lng
    );
    const rawSpeedMps = rawDeltaMeters / dtSec;

    // Signal loss / background gap recovery: measure gap since last USABLE raw fix
    const rawGapMs = prevUsableRawTsMs !== null ? rawPos.timestampMs - prevUsableRawTsMs : 0;
    if (
      rawGapMs > this.config.maxSignalGapMs &&
      (rawDeltaMeters > 25 || rawGapMs > 20000)
    ) {
      this.signalMachine.markRecovering();
      return this.#commitAnchor(
        rawPos,
        segmentIndex + 1,
        movingTimeMs,
        wallClockMs,
        accuracyLevel,
        lastLapBoundaryMovingMs,
        true
      );
    }

    // Reject impossible speed spikes OR physically impossible acceleration bursts
    // (compare rawSpeed against previous rawSpeed only above high-speed threshold so normal lateral jitter isn't misclassified as teleport)
    const accelMps2 =
      this.lastAcceptedSpeedMps !== null && dtSec > 0 && dtSec <= 3
        ? (rawSpeedMps - this.lastAcceptedSpeedMps) / dtSec
        : 0;
    const isSpeedOutlier =
      rawSpeedMps > this.config.maxHumanSpeedMps ||
      (this.lastAcceptedSpeedMps !== null &&
        rawSpeedMps > this.config.maxHumanSpeedMps * 0.85 &&
        accelMps2 > this.config.maxAccelerationMps2);

    if (isSpeedOutlier) {
      this.consecutiveOutliers.push({
        lat: rawPos.lat,
        lng: rawPos.lng,
        accuracy: rawPos.accuracy,
        timestampMs: rawPos.timestampMs,
      });
      if (this.consecutiveOutliers.length > 3) this.consecutiveOutliers.shift();

      if (!isConsistentOutlierSequence(this.consecutiveOutliers, this.config.maxHumanSpeedMps)) {
        this.filteredCount += 1;
        this.filterReasons.outlier += 1;
        return this.#rejected(
          'outlier',
          accuracyLevel,
          lastLapBoundaryMovingMs,
          wallClockMs,
          rawPos,
          true,
          rawSpeedMps
        );
      }

      // 3 mutually consistent fixes confirm genuine relocation (e.g. post-tunnel / stuck multipath).
      // Break deadlock cleanly via a NEW segment anchor with 0 teleport distance!
      this.signalMachine.markRecovering();
      return this.#commitAnchor(
        rawPos,
        segmentIndex + 1,
        movingTimeMs,
        wallClockMs,
        accuracyLevel,
        lastLapBoundaryMovingMs,
        true
      );
    }
    this.consecutiveOutliers = [];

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
          return this.#rejected(
            'drift',
            accuracyLevel,
            lastLapBoundaryMovingMs,
            wallClockMs,
            rawPos,
            true,
            rawSpeedMps
          );
        }
      }
    }

    // Hysteresis stationary drift suppression:
    // - Stricter radius when STATIONARY (blocks urban jitter)
    // - Tighter continuation radius when already MOVING (preserves slow jogs & track curves)
    const stationaryDisp = calculateAdaptiveMinDisplacement(rawPos.accuracy, this.config);
    const movingDisp = Math.max(
      this.config.movingMinDisplacementMeters,
      Math.min(rawPos.accuracy * 0.14, 3.2)
    );
    const effectiveMinDisp = this.motionMachine.isMoving() ? movingDisp : stationaryDisp;

    if (
      rawDeltaMeters < effectiveMinDisp ||
      rawSpeedMps < this.config.stationarySpeedThresholdMps
    ) {
      this.motionMachine.onStationarySample(rawPos.timestampMs);
      // Decay pace when Doppler confirms stopping or motion state confirms stationary/stopping
      this.paceEstimator.decayOnStationary(
        rawPos.speedMps ?? null,
        this.config,
        this.motionMachine.state
      );
      this.filteredCount += 1;
      this.filterReasons.drift += 1;
      return this.#rejected(
        'drift',
        accuracyLevel,
        lastLapBoundaryMovingMs,
        wallClockMs,
        rawPos,
        true,
        rawSpeedMps
      );
    }

    // Preview true accuracy-aware 2D ENU Kalman update and check Mahalanobis innovation
    let kalmanPreview = this.kalmanFilter.preview(
      rawPos.lat,
      rawPos.lng,
      rawPos.accuracy,
      rawPos.timestampMs
    );
    const mahalanobis = kalmanPreview.mahalanobis ?? 0;
    if (
      this.segmentAcceptedCount >= 3 &&
      dtSec <= 4 &&
      mahalanobis > this.config.mahalanobisOutlierThreshold &&
      rawPos.accuracy > this.config.goodAccuracyMaxMeters
    ) {
      this.filteredCount += 1;
      this.filterReasons.outlier += 1;
      return this.#rejected(
        'outlier',
        accuracyLevel,
        lastLapBoundaryMovingMs,
        wallClockMs,
        rawPos,
        true,
        rawSpeedMps,
        mahalanobis
      );
    }

    // Innovation-Adaptive Q: when a valid physical turn or acceleration produces
    // moderate innovation (1.6 < mahalanobis <= threshold), temporarily scale process noise
    // so the CV Kalman filter tracks sharp corners without cutting distance.
    if (this.segmentAcceptedCount >= 3 && dtSec <= 4 && mahalanobis > 1.6) {
      const adaptiveScale = Math.min(2.6, 1.0 + (mahalanobis - 1.6) * 0.65);
      kalmanPreview = this.kalmanFilter.preview(
        rawPos.lat,
        rawPos.lng,
        rawPos.accuracy,
        rawPos.timestampMs,
        adaptiveScale
      );
    }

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
      rawLat: rawPos.lat,
      rawLng: rawPos.lng,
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
    this.lastAcceptedSpeedMps = rawSpeedMps;
    this.lastAcceptedMoveTsMs = rawPos.timestampMs;
    this.lastAcceptedWallClockMs = wallClockMs;
    this.acceptedCount += 1;
    this.segmentAcceptedCount += 1;
    this.motionMachine.onAcceptedMove(
      rawPos.timestampMs,
      rawSpeedMps,
      this.config.stationarySpeedThresholdMps
    );

    if (deltaTimeMs > this.config.currentPaceStaleTimeoutMs) {
      // Clear stale pre-stop pace window AND EMA when resuming stride after a long stop
      this.paceEstimator.reset();
      this.paceEstimator.pushAnchor(this.prevAcceptedPoint.timestampMs, prevDistMeters);
    }
    this.paceEstimator.update(
      rawPos.timestampMs,
      newDistMeters,
      this.config,
      rawPos.speedMps ?? null,
      rawPos.accuracy
    );

    this.telemetryBuffer.push(rawPos, {
      receivedAtMs: wallClockMs,
      outcome: 'accepted',
      deltaMeters,
      rawSpeedMps,
      mahalanobis,
      signalState: this.signalMachine.state,
      motionState: this.motionMachine.state,
    });

    return {
      accepted: true,
      isAnchor: false,
      segmentBreak: false,
      accuracyLevel,
      point: acceptedPoint,
      deltaMeters,
      newLaps: lapResult.newLaps,
      updatedBoundaryMovingMs: lapResult.updatedBoundaryMovingMs,
      signalState: this.signalMachine.state,
      motionState: this.motionMachine.state,
      mahalanobis,
    };
  }

  getDebugStats(): GpsDebugStats {
    return {
      rawGpsPoints: this.rawCount,
      acceptedGpsPoints: this.acceptedCount,
      filteredGpsPoints: this.filteredCount,
      filterReasons: { ...this.filterReasons },
      signalState: this.signalMachine.state,
      motionState: this.motionMachine.state,
      preciseLocationSuspectedOff: this.signalMachine.preciseLocationSuspectedOff,
      telemetryCount: this.telemetryBuffer.size,
    };
  }
}
