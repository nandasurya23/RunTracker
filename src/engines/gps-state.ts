/**
 * GPS Engine 3.0 — Signal & Motion State Machines, Timestamp Normalizer, and Raw Telemetry Buffer.
 * Pure TypeScript, zero external dependencies.
 */

import type { RawPosition } from './gps-math';

export const GPS_SIGNAL_STATES = Object.freeze({
  NO_SIGNAL: 'NO_SIGNAL',
  ACQUIRING: 'ACQUIRING',
  LOCKED: 'LOCKED',
  DEGRADED: 'DEGRADED',
  LOST: 'LOST',
  RECOVERING: 'RECOVERING',
} as const);

export type GpsSignalState = (typeof GPS_SIGNAL_STATES)[keyof typeof GPS_SIGNAL_STATES];

export const MOTION_STATES = Object.freeze({
  STATIONARY: 'STATIONARY',
  STARTING: 'STARTING',
  MOVING: 'MOVING',
  STOPPING: 'STOPPING',
} as const);

export type MotionState = (typeof MOTION_STATES)[keyof typeof MOTION_STATES];

export const LOCOMOTION_STATES = Object.freeze({
  STATIONARY: 'STATIONARY',
  WALKING: 'WALKING',
  RUNNING: 'RUNNING',
} as const);

export type LocomotionState = (typeof LOCOMOTION_STATES)[keyof typeof LOCOMOTION_STATES];

export interface RawTelemetryEntry {
  seq: number;
  receivedAtMs: number;
  timestampMs: number;
  lat: number;
  lng: number;
  accuracy: number;
  speedMps: number | null;
  headingDeg: number | null;
  altitudeMeters: number | null;
  altitudeAccuracyMeters: number | null;
  outcome: 'accepted' | 'rejected' | 'anchor' | 'gap_reanchor';
  reason?: string;
  deltaMeters: number;
  rawSpeedMps: number | null;
  mahalanobis: number | null;
  signalState: GpsSignalState;
  motionState: MotionState;
}

const MAX_TELEMETRY_ENTRIES = 20000;
const COARSE_ACCURACY_PRECISE_OFF_METERS = 500;
const COARSE_CONSECUTIVE_THRESHOLD = 3;

/**
 * Tracks monotonic timestamps and detects GNSS-to-system clock skew.
 */
export class TimestampNormalizer {
  private clockOffsetMs: number | null = null;
  lastTimestampMs: number | null = null;

  reset(): void {
    this.clockOffsetMs = null;
    this.lastTimestampMs = null;
  }

  seed(timestampMs: number, receivedAtMs?: number): void {
    if (Number.isFinite(timestampMs) && timestampMs > 0) {
      this.lastTimestampMs =
        this.lastTimestampMs !== null ? Math.max(this.lastTimestampMs, timestampMs) : timestampMs;
      if (typeof receivedAtMs === 'number' && Number.isFinite(receivedAtMs)) {
        const diff = receivedAtMs - timestampMs;
        if (Math.abs(diff) <= 60000) {
          this.clockOffsetMs = diff;
        }
      }
    }
  }

  /**
   * Normalizes incoming raw timestamp while preserving original monotonicity
   * and rejecting stale OS-cached initial fixes (> 15s older than receivedAtMs when uninitialized).
   */
  normalize(rawTimestampMs: number, receivedAtMs?: number): {
    timestampMs: number;
    skewMs: number;
    isBackwardOrDuplicate: boolean;
    isStaleCache: boolean;
  } {
    const hasReceivedAt = typeof receivedAtMs === 'number' && Number.isFinite(receivedAtMs);
    const wallMs = hasReceivedAt ? receivedAtMs : rawTimestampMs;
    const rawSkew = wallMs - rawTimestampMs;

    // Reject ancient OS-cached initial fix when browser ignores maximumAge: 0
    const isStaleCache =
      this.lastTimestampMs === null &&
      hasReceivedAt &&
      rawSkew > 15000 &&
      rawSkew < 3600000;

    if (this.clockOffsetMs === null && Math.abs(rawSkew) <= 60000 && !isStaleCache) {
      this.clockOffsetMs = rawSkew;
    } else if (this.clockOffsetMs !== null && Math.abs(rawSkew) <= 60000) {
      // Gentle slow tracking of clock offset without distorting inter-fix dt
      this.clockOffsetMs = 0.9 * this.clockOffsetMs + 0.1 * rawSkew;
    }

    const isBackwardOrDuplicate =
      this.lastTimestampMs !== null && rawTimestampMs <= this.lastTimestampMs;

    if (!isBackwardOrDuplicate && !isStaleCache) {
      this.lastTimestampMs = rawTimestampMs;
    }

    return {
      timestampMs: rawTimestampMs,
      skewMs: this.clockOffsetMs ?? 0,
      isBackwardOrDuplicate,
      isStaleCache,
    };
  }
}

/**
 * Explicit GPS Signal Health State Machine.
 */
export class GpsSignalStateMachine {
  state: GpsSignalState = GPS_SIGNAL_STATES.NO_SIGNAL;
  private consecutiveCoarseCount = 0;
  private recoveringConfirmCount = 0;
  preciseLocationSuspectedOff = false;

  reset(): void {
    this.state = GPS_SIGNAL_STATES.NO_SIGNAL;
    this.consecutiveCoarseCount = 0;
    this.recoveringConfirmCount = 0;
    this.preciseLocationSuspectedOff = false;
  }

  markLost(): void {
    if (this.state !== GPS_SIGNAL_STATES.NO_SIGNAL) {
      this.state = GPS_SIGNAL_STATES.LOST;
      this.recoveringConfirmCount = 0;
    }
  }

  markRecovering(): void {
    this.state = GPS_SIGNAL_STATES.RECOVERING;
    this.recoveringConfirmCount = 0;
  }

  onFix(
    accuracyMeters: number,
    goodMaxMeters: number,
    fairMaxMeters: number,
    maxAcceptedMeters: number,
    softAcceptedMeters: number,
    isRecording: boolean
  ): GpsSignalState {
    if (!Number.isFinite(accuracyMeters) || accuracyMeters <= 0) {
      return this.state;
    }

    if (accuracyMeters >= COARSE_ACCURACY_PRECISE_OFF_METERS) {
      this.consecutiveCoarseCount += 1;
      if (this.consecutiveCoarseCount >= COARSE_CONSECUTIVE_THRESHOLD) {
        this.preciseLocationSuspectedOff = true;
      }
    } else {
      this.consecutiveCoarseCount = 0;
      this.preciseLocationSuspectedOff = false;
    }

    const lockCap = Math.max(goodMaxMeters, fairMaxMeters, maxAcceptedMeters);
    if (accuracyMeters <= lockCap) {
      if (
        this.state === GPS_SIGNAL_STATES.LOST ||
        this.state === GPS_SIGNAL_STATES.RECOVERING
      ) {
        this.recoveringConfirmCount += 1;
        this.state =
          this.recoveringConfirmCount >= 2
            ? GPS_SIGNAL_STATES.LOCKED
            : GPS_SIGNAL_STATES.RECOVERING;
      } else {
        this.state = GPS_SIGNAL_STATES.LOCKED;
      }
    } else if (isRecording && accuracyMeters <= softAcceptedMeters) {
      this.state = GPS_SIGNAL_STATES.DEGRADED;
    } else {
      this.state =
        this.state === GPS_SIGNAL_STATES.LOCKED || this.state === GPS_SIGNAL_STATES.DEGRADED
          ? GPS_SIGNAL_STATES.DEGRADED
          : GPS_SIGNAL_STATES.ACQUIRING;
    }

    return this.state;
  }
}

/**
 * Hysteresis-based Motion State Machine separating stationary GPS jitter from real locomotion.
 */
export class MotionStateMachine {
  state: MotionState = MOTION_STATES.STATIONARY;
  lastConfirmedMoveTsMs: number | null = null;
  stoppingSinceMs: number | null = null;
  private consecutiveSlowCount = 0;
  private consecutiveMoveCount = 0;

  reset(): void {
    this.state = MOTION_STATES.STATIONARY;
    this.lastConfirmedMoveTsMs = null;
    this.stoppingSinceMs = null;
    this.consecutiveSlowCount = 0;
    this.consecutiveMoveCount = 0;
  }

  onAnchor(timestampMs: number): void {
    this.state = MOTION_STATES.STATIONARY;
    this.lastConfirmedMoveTsMs = timestampMs;
    this.stoppingSinceMs = null;
    this.consecutiveSlowCount = 0;
    this.consecutiveMoveCount = 0;
  }

  onAcceptedMove(timestampMs: number, speedMps: number, stopSpeedMps: number): MotionState {
    this.lastConfirmedMoveTsMs = timestampMs;
    this.consecutiveSlowCount = 0;
    this.stoppingSinceMs = null;
    if (speedMps >= stopSpeedMps) {
      this.consecutiveMoveCount += 1;
      this.state = MOTION_STATES.MOVING;
    } else {
      this.state = MOTION_STATES.STARTING;
    }
    return this.state;
  }

  onStationarySample(timestampMs: number, holdStopMs = 4000): MotionState {
    this.consecutiveMoveCount = 0;
    this.consecutiveSlowCount += 1;
    if (this.state === MOTION_STATES.MOVING || this.state === MOTION_STATES.STARTING) {
      this.state = MOTION_STATES.STOPPING;
      if (this.stoppingSinceMs === null) {
        this.stoppingSinceMs = timestampMs;
      }
    }
    if (
      this.state === MOTION_STATES.STOPPING &&
      ((this.stoppingSinceMs !== null && timestampMs - this.stoppingSinceMs >= holdStopMs) ||
        this.consecutiveSlowCount >= 3)
    ) {
      this.state = MOTION_STATES.STATIONARY;
    }
    return this.state;
  }

  isMoving(): boolean {
    return this.state === MOTION_STATES.MOVING || this.state === MOTION_STATES.STARTING;
  }
}

/**
 * Hysteresis-based Locomotion Classifier separating Stationary, Walking (deliberate walk breaks),
 * and Running so the Audio Coach never nags a fatigued runner taking a valid walk break.
 */
export class LocomotionClassifier {
  state: LocomotionState = LOCOMOTION_STATES.STATIONARY;
  private candidate: LocomotionState | null = null;
  private candidateSinceMs: number | null = null;

  reset(): void {
    this.state = LOCOMOTION_STATES.STATIONARY;
    this.candidate = null;
    this.candidateSinceMs = null;
  }

  onStationary(): LocomotionState {
    this.state = LOCOMOTION_STATES.STATIONARY;
    this.candidate = null;
    this.candidateSinceMs = null;
    return this.state;
  }

  update(timestampMs: number, speedMps: number | null, motionState: MotionState): LocomotionState {
    if (motionState === MOTION_STATES.STATIONARY) {
      return this.onStationary();
    }
    if (typeof speedMps !== 'number' || !Number.isFinite(speedMps) || speedMps <= 0) {
      return this.state;
    }

    // Hysteresis bands:
    // - Running >= 2.05 m/s (~8:08/km or faster)
    // - Walking <= 1.85 m/s (~9:00/km or slower)
    // - Deadband 1.85..2.05 m/s preserves current state to avoid oscillating on slow jogs
    let target: LocomotionState | null = null;
    if (speedMps >= 2.05) {
      target = LOCOMOTION_STATES.RUNNING;
    } else if (speedMps <= 1.85) {
      target = LOCOMOTION_STATES.WALKING;
    } else if (this.state === LOCOMOTION_STATES.STATIONARY) {
      target = speedMps >= 1.95 ? LOCOMOTION_STATES.RUNNING : LOCOMOTION_STATES.WALKING;
    }

    if (!target || target === this.state) {
      this.candidate = null;
      this.candidateSinceMs = null;
      return this.state;
    }

    // Immediate initial classification from STATIONARY
    if (this.state === LOCOMOTION_STATES.STATIONARY) {
      this.state = target;
      this.candidate = null;
      this.candidateSinceMs = null;
      return this.state;
    }

    // Require sustained transition between WALKING <-> RUNNING (8s into walk break, 4s back to run)
    const holdMs = target === LOCOMOTION_STATES.WALKING ? 8000 : 4000;
    if (this.candidate !== target || this.candidateSinceMs === null) {
      this.candidate = target;
      this.candidateSinceMs = timestampMs;
      return this.state;
    }
    if (timestampMs - this.candidateSinceMs >= holdMs) {
      this.state = target;
      this.candidate = null;
      this.candidateSinceMs = null;
    }
    return this.state;
  }
}

/**
 * Bounded raw telemetry log for offline diagnostics, JSON export, and A/B algorithm replay.
 */
export class RawTelemetryBuffer {
  private entries: RawTelemetryEntry[] = [];
  private head = 0;
  private count = 0;
  private seq = 0;
  private readonly maxEntries: number;

  constructor(maxEntries = MAX_TELEMETRY_ENTRIES) {
    this.maxEntries = maxEntries;
  }

  reset(): void {
    this.entries = [];
    this.head = 0;
    this.count = 0;
    this.seq = 0;
  }

  push(
    rawPos: Partial<RawPosition> | null | undefined,
    meta: {
      receivedAtMs: number;
      outcome: RawTelemetryEntry['outcome'];
      reason?: string;
      deltaMeters: number;
      rawSpeedMps: number | null;
      mahalanobis: number | null;
      signalState: GpsSignalState;
      motionState: MotionState;
    }
  ): void {
    const entry: RawTelemetryEntry = {
      seq: this.seq,
      receivedAtMs: meta.receivedAtMs,
      timestampMs: typeof rawPos?.timestampMs === 'number' ? rawPos.timestampMs : meta.receivedAtMs,
      lat: typeof rawPos?.lat === 'number' ? rawPos.lat : NaN,
      lng: typeof rawPos?.lng === 'number' ? rawPos.lng : NaN,
      accuracy: typeof rawPos?.accuracy === 'number' ? rawPos.accuracy : NaN,
      speedMps: typeof rawPos?.speedMps === 'number' ? rawPos.speedMps : null,
      headingDeg: typeof rawPos?.headingDeg === 'number' ? rawPos.headingDeg : null,
      altitudeMeters: typeof rawPos?.altitudeMeters === 'number' ? rawPos.altitudeMeters : null,
      altitudeAccuracyMeters:
        typeof rawPos?.altitudeAccuracyMeters === 'number' ? rawPos.altitudeAccuracyMeters : null,
      outcome: meta.outcome,
      reason: meta.reason,
      deltaMeters: meta.deltaMeters,
      rawSpeedMps: meta.rawSpeedMps,
      mahalanobis: meta.mahalanobis,
      signalState: meta.signalState,
      motionState: meta.motionState,
    };
    if (this.count < this.maxEntries) {
      this.entries.push(entry);
      this.count += 1;
    } else {
      // O(1) circular ring buffer overwrite instead of O(N) Array.shift()
      this.entries[this.head] = entry;
      this.head = (this.head + 1) % this.maxEntries;
    }
    this.seq += 1;
  }

  getAll(): ReadonlyArray<RawTelemetryEntry> {
    if (this.head === 0) return this.entries;
    return [...this.entries.slice(this.head), ...this.entries.slice(0, this.head)];
  }

  get size(): number {
    return this.count;
  }
}
