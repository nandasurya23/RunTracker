import {
  classifyAccuracy,
  isValidRawPosition,
  type AccuracyLevel,
  type GpsConfig,
  type GpsProcessResult,
  type GpsSeedAnchorContext,
  type RawPosition,
  type TrackPoint,
} from './gps-math';
import type { GpsKalmanFilter } from './gps-kalman';
import type { RollingPaceEstimator } from './gps-pace';
import type {
  GpsSignalStateMachine,
  MotionStateMachine,
  RawTelemetryBuffer,
  TimestampNormalizer,
} from './gps-state';

export interface GpsRawPointRef {
  lat: number;
  lng: number;
  accuracy: number;
  timestampMs: number;
}

export interface GpsAnchorHost {
  config: GpsConfig;
  kalmanFilter: GpsKalmanFilter;
  timestampNormalizer: TimestampNormalizer;
  signalMachine: GpsSignalStateMachine;
  motionMachine: MotionStateMachine;
  telemetryBuffer: RawTelemetryBuffer;
  paceEstimator: RollingPaceEstimator;
  prevAcceptedPoint: TrackPoint | null;
  lastAcceptedPoint: TrackPoint | null;
  prevAcceptedRawPoint: GpsRawPointRef | null;
  lastAcceptedRawPoint: GpsRawPointRef | null;
  lastAcceptedSpeedMps: number | null;
  consecutiveOutliers: GpsRawPointRef[];
  lastRawTimestampMs: number | null;
  lastUsableRawTimestampMs: number | null;
  lastRawCoordsKey: string | null;
  lastAcceptedMoveTsMs: number | null;
  lastAcceptedWallClockMs: number | null;
  totalDistanceMeters: number;
  rawCount: number;
  acceptedCount: number;
  segmentAcceptedCount: number;
  reset(): void;
}

export function restoreTrackProcessorFromPoints(
  host: GpsAnchorHost,
  points: ReadonlyArray<TrackPoint> = []
): void {
  host.reset();
  if (!Array.isArray(points) || points.length === 0) return;

  let maxSegmentIndex = -1;
  let currentSegmentCount = 0;
  for (const pt of points) {
    if (!isValidRawPosition(pt)) continue;
    const validPt: TrackPoint = pt as TrackPoint;
    host.rawCount += 1;
    host.acceptedCount += 1;
    if (validPt.segmentIndex !== maxSegmentIndex) {
      host.paceEstimator.reset();
      host.prevAcceptedPoint = null;
      host.prevAcceptedRawPoint = null;
      maxSegmentIndex = validPt.segmentIndex;
      currentSegmentCount = 1;
    } else {
      host.prevAcceptedPoint = host.lastAcceptedPoint;
      host.prevAcceptedRawPoint = host.lastAcceptedRawPoint;
      currentSegmentCount += 1;
    }
    host.lastAcceptedPoint = {
      lat: validPt.lat,
      lng: validPt.lng,
      rawLat: validPt.rawLat,
      rawLng: validPt.rawLng,
      accuracy: validPt.accuracy,
      timestampMs: validPt.timestampMs,
      cumulativeDistanceMeters: validPt.cumulativeDistanceMeters,
      movingTimeMs: validPt.movingTimeMs ?? 0,
      segmentIndex: validPt.segmentIndex,
      altitudeMeters: validPt.altitudeMeters ?? null,
    };
    host.lastAcceptedRawPoint = {
      lat: validPt.rawLat ?? validPt.lat,
      lng: validPt.rawLng ?? validPt.lng,
      accuracy: validPt.accuracy,
      timestampMs: validPt.timestampMs,
    };
    host.totalDistanceMeters = Math.max(
      host.totalDistanceMeters,
      validPt.cumulativeDistanceMeters || 0
    );
    host.lastRawTimestampMs =
      host.lastRawTimestampMs !== null
        ? Math.max(host.lastRawTimestampMs, validPt.timestampMs)
        : validPt.timestampMs;
    host.lastUsableRawTimestampMs =
      host.lastUsableRawTimestampMs !== null
        ? Math.max(host.lastUsableRawTimestampMs, validPt.timestampMs)
        : validPt.timestampMs;
    host.timestampNormalizer.seed(validPt.timestampMs);
    host.lastAcceptedMoveTsMs = validPt.timestampMs;
    host.paceEstimator.pushAnchor(validPt.timestampMs, validPt.cumulativeDistanceMeters);
  }
  host.segmentAcceptedCount = currentSegmentCount;
  if (host.lastAcceptedPoint) {
    host.kalmanFilter.seed(
      host.lastAcceptedPoint.lat,
      host.lastAcceptedPoint.lng,
      host.lastAcceptedPoint.accuracy,
      host.lastAcceptedPoint.timestampMs
    );
  }
  host.paceEstimator.prune(host.lastAcceptedMoveTsMs || 0, host.config.currentPaceWindowSeconds);
}

export function seedTrackProcessorAnchor(
  host: GpsAnchorHost,
  rawPos: RawPosition,
  context: GpsSeedAnchorContext = {}
): GpsProcessResult {
  if (host.lastAcceptedPoint) return { accepted: false, reason: 'already_anchored' };
  if (!isValidRawPosition(rawPos)) return { accepted: false, reason: 'invalid' };
  if (rawPos.accuracy > host.config.maxAcceptedAccuracyMeters) {
    return { accepted: false, reason: 'accuracy' };
  }

  const { segmentIndex = 0, movingTimeMs = 0, receivedAtMs } = context;
  const anchorTsMs = rawPos.timestampMs;

  const anchorPoint: TrackPoint = {
    segmentIndex,
    lat: rawPos.lat,
    lng: rawPos.lng,
    rawLat: rawPos.lat,
    rawLng: rawPos.lng,
    accuracy: rawPos.accuracy,
    timestampMs: anchorTsMs,
    cumulativeDistanceMeters: host.totalDistanceMeters,
    movingTimeMs,
  };

  host.prevAcceptedPoint = null;
  host.lastAcceptedPoint = anchorPoint;
  host.prevAcceptedRawPoint = null;
  host.lastAcceptedRawPoint = {
    lat: rawPos.lat,
    lng: rawPos.lng,
    accuracy: rawPos.accuracy,
    timestampMs: anchorTsMs,
  };
  host.lastAcceptedSpeedMps = null;
  host.kalmanFilter.seed(rawPos.lat, rawPos.lng, rawPos.accuracy, anchorTsMs);
  host.motionMachine.onAnchor(anchorTsMs);
  host.signalMachine.onFix(
    rawPos.accuracy,
    host.config.goodAccuracyMaxMeters,
    host.config.fairAccuracyMaxMeters,
    host.config.maxAcceptedAccuracyMeters,
    host.config.softAccuracyMaxMeters,
    true
  );
  const wallClockMs =
    typeof receivedAtMs === 'number' && Number.isFinite(receivedAtMs) ? receivedAtMs : anchorTsMs;
  host.lastAcceptedMoveTsMs = anchorTsMs;
  host.lastAcceptedWallClockMs = wallClockMs;
  host.lastRawCoordsKey = `${rawPos.lat.toFixed(7)},${rawPos.lng.toFixed(7)},${rawPos.timestampMs}`;
  host.lastRawTimestampMs =
    host.lastRawTimestampMs !== null
      ? Math.max(host.lastRawTimestampMs, rawPos.timestampMs)
      : rawPos.timestampMs;
  host.lastUsableRawTimestampMs =
    host.lastUsableRawTimestampMs !== null
      ? Math.max(host.lastUsableRawTimestampMs, rawPos.timestampMs)
      : rawPos.timestampMs;
  host.timestampNormalizer.seed(rawPos.timestampMs, wallClockMs);
  host.rawCount += 1;
  host.acceptedCount += 1;
  host.segmentAcceptedCount = 1;
  host.paceEstimator.pushAnchor(anchorTsMs, host.totalDistanceMeters);

  host.telemetryBuffer.push(rawPos, {
    receivedAtMs: wallClockMs,
    outcome: 'anchor',
    deltaMeters: 0,
    rawSpeedMps: 0,
    mahalanobis: 0,
    signalState: host.signalMachine.state,
    motionState: host.motionMachine.state,
  });

  return {
    accepted: true,
    isAnchor: true,
    accuracyLevel: classifyAccuracy(rawPos.accuracy, host.config),
    point: anchorPoint,
    deltaMeters: 0,
    newLaps: [],
    signalState: host.signalMachine.state,
    motionState: host.motionMachine.state,
  };
}

export function commitTrackProcessorAnchor(
  host: GpsAnchorHost,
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
    cumulativeDistanceMeters: host.totalDistanceMeters,
    movingTimeMs,
  };

  host.prevAcceptedPoint = null;
  host.lastAcceptedPoint = anchorPoint;
  host.prevAcceptedRawPoint = null;
  host.lastAcceptedRawPoint = {
    lat: rawPos.lat,
    lng: rawPos.lng,
    accuracy: rawPos.accuracy,
    timestampMs: rawPos.timestampMs,
  };
  host.lastAcceptedSpeedMps = null;
  host.consecutiveOutliers = [];
  host.kalmanFilter.seed(rawPos.lat, rawPos.lng, rawPos.accuracy, rawPos.timestampMs);
  host.motionMachine.onAnchor(rawPos.timestampMs);
  host.paceEstimator.reset();
  host.paceEstimator.pushAnchor(rawPos.timestampMs, host.totalDistanceMeters);
  host.lastAcceptedMoveTsMs = rawPos.timestampMs;
  host.lastAcceptedWallClockMs = wallClockMs;
  host.acceptedCount += 1;
  host.segmentAcceptedCount = 1;

  host.telemetryBuffer.push(rawPos, {
    receivedAtMs: wallClockMs,
    outcome: segmentBreak ? 'gap_reanchor' : 'anchor',
    reason: segmentBreak ? 'segment_break_reanchor' : undefined,
    deltaMeters: 0,
    rawSpeedMps: 0,
    mahalanobis: 0,
    signalState: host.signalMachine.state,
    motionState: host.motionMachine.state,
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
    signalState: host.signalMachine.state,
    motionState: host.motionMachine.state,
  };
}

export function buildRejectedGpsResult(
  host: GpsAnchorHost,
  reason: string,
  accuracyLevel: AccuracyLevel,
  lastLapBoundaryMovingMs: number,
  wallClockMs: number,
  rawPos?: RawPosition,
  includeCoords = true,
  rawSpeedMps: number | null = null,
  mahalanobis: number | null = null
): GpsProcessResult {
  host.telemetryBuffer.push(rawPos, {
    receivedAtMs: wallClockMs,
    outcome: 'rejected',
    reason,
    deltaMeters: 0,
    rawSpeedMps,
    mahalanobis,
    signalState: host.signalMachine.state,
    motionState: host.motionMachine.state,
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
    signalState: host.signalMachine.state,
    motionState: host.motionMachine.state,
    ...(mahalanobis !== null ? { mahalanobis } : {}),
  };
}
