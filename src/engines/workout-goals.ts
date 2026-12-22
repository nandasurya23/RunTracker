import { calculateHaversineMeters } from './gps-math';

// === Auto-Pause Detector 3.0 ===

export const AUTO_PAUSE_STOP_SPEED_MPS = 0.55;
export const AUTO_PAUSE_RESUME_SPEED_MPS = 1.05;
export const AUTO_PAUSE_WALK_STOP_SPEED_MPS = 0.28;
export const AUTO_PAUSE_WALK_RESUME_SPEED_MPS = 0.65;
export const AUTO_PAUSE_RESUME_DISTANCE_METERS = 10;
export const AUTO_PAUSE_HOLD_MS = 7000;
export const AUTO_PAUSE_MIN_ACTIVE_MS = 10000;

export type AutoPauseAction = 'auto_pause' | 'auto_resume' | null;

export interface AutoPausePositionInput {
  enabled: boolean;
  isRecording: boolean;
  isPaused: boolean;
  movingTimeMs: number;
  nowMs: number;
  lat: number;
  lng: number;
  accuracy: number;
  speedMps?: number | null;
  activityMode?: string;
  motionState?: string;
}

export interface AutoPauseTickInput {
  enabled: boolean;
  isRecording: boolean;
  movingTimeMs: number;
  nowMs: number;
  lastConfirmedMoveMs: number | null;
  lastRawGpsCallbackMs?: number | null;
  gpsSignalState?: string;
  motionState?: string;
  lastKnownLat?: number | null;
  lastKnownLng?: number | null;
}

export class AutoPauseDetector {
  isAutoPaused = false;
  stillSinceMs: number | null = null;
  pauseAnchor: { lat: number; lng: number } | null = null;
  lastSample: { lat: number; lng: number; timestampMs: number } | null = null;
  wakeGraceUntilMs = 0;
  private resumeConfirmCount = 0;

  reset(): void {
    this.isAutoPaused = false;
    this.stillSinceMs = null;
    this.pauseAnchor = null;
    this.lastSample = null;
    this.wakeGraceUntilMs = 0;
    this.resumeConfirmCount = 0;
  }

  /**
   * Grants a brief grace window after returning from background/screen-lock so
   * the restarted GPS watcher can deliver a fresh fix before timer-based auto-pause fires.
   */
  onForegroundResume(nowMs: number, graceMs = 8000): void {
    this.stillSinceMs = null;
    this.wakeGraceUntilMs = Math.max(this.wakeGraceUntilMs, nowMs + graceMs);
  }

  onManualPause(): void {
    this.isAutoPaused = false;
    this.stillSinceMs = null;
    this.pauseAnchor = null;
    this.lastSample = null;
    this.resumeConfirmCount = 0;
  }

  onManualResume(): void {
    this.isAutoPaused = false;
    this.stillSinceMs = null;
    this.pauseAnchor = null;
    this.lastSample = null;
    this.resumeConfirmCount = 0;
  }

  /**
   * Timer-driven stillness check: allows Auto-Pause to trigger even when mobile OS
   * stops emitting watchPosition callbacks while the runner stands still.
   */
  evaluateTick(input: AutoPauseTickInput): AutoPauseAction {
    if (!input.enabled || !input.isRecording) return null;
    if (input.nowMs < this.wakeGraceUntilMs) return null;
    if (input.movingTimeMs < AUTO_PAUSE_MIN_ACTIVE_MS) {
      this.stillSinceMs = null;
      return null;
    }
    if (input.lastConfirmedMoveMs === null) return null;

    // P0-3: Never confuse GPS signal loss/degradation/recovery (tunnel / urban canyon) with standing still.
    if (
      input.gpsSignalState === 'LOST' ||
      input.gpsSignalState === 'NO_SIGNAL' ||
      input.gpsSignalState === 'DEGRADED' ||
      input.gpsSignalState === 'ACQUIRING' ||
      input.gpsSignalState === 'RECOVERING'
    ) {
      this.stillSinceMs = null;
      return null;
    }
    if (
      typeof input.lastRawGpsCallbackMs === 'number' &&
      input.nowMs - input.lastRawGpsCallbackMs >= 4000 &&
      input.motionState === 'MOVING'
    ) {
      this.stillSinceMs = null;
      return null;
    }

    const idleMs = input.nowMs - input.lastConfirmedMoveMs;
    if (idleMs >= AUTO_PAUSE_HOLD_MS) {
      const prevSample = this.lastSample;
      this.isAutoPaused = true;
      this.stillSinceMs = null;
      this.lastSample = null;
      this.resumeConfirmCount = 0;
      if (
        typeof input.lastKnownLat === 'number' &&
        Number.isFinite(input.lastKnownLat) &&
        typeof input.lastKnownLng === 'number' &&
        Number.isFinite(input.lastKnownLng)
      ) {
        this.pauseAnchor = { lat: input.lastKnownLat, lng: input.lastKnownLng };
      } else if (prevSample) {
        this.pauseAnchor = { lat: prevSample.lat, lng: prevSample.lng };
      }
      return 'auto_pause';
    }
    return null;
  }

  evaluatePosition(input: AutoPausePositionInput): AutoPauseAction {
    if (!input.enabled) {
      this.stillSinceMs = null;
      this.resumeConfirmCount = 0;
      return null;
    }

    const isWalk = input.activityMode === 'walk';
    const stopSpeed = isWalk ? AUTO_PAUSE_WALK_STOP_SPEED_MPS : AUTO_PAUSE_STOP_SPEED_MPS;
    const resumeSpeed = isWalk ? AUTO_PAUSE_WALK_RESUME_SPEED_MPS : AUTO_PAUSE_RESUME_SPEED_MPS;

    let derivedSpeedMps: number | null = null;
    if (
      typeof input.speedMps === 'number' &&
      Number.isFinite(input.speedMps) &&
      input.speedMps >= 0
    ) {
      derivedSpeedMps = input.speedMps;
    } else if (this.lastSample) {
      const dtSec = (input.nowMs - this.lastSample.timestampMs) / 1000;
      if (dtSec >= 1) {
        const dist = calculateHaversineMeters(
          this.lastSample.lat,
          this.lastSample.lng,
          input.lat,
          input.lng
        );
        derivedSpeedMps = dist / dtSec;
      }
    }

    if (input.accuracy <= 35) {
      this.lastSample = { lat: input.lat, lng: input.lng, timestampMs: input.nowMs };
    }

    if (input.isRecording) {
      if (input.movingTimeMs < AUTO_PAUSE_MIN_ACTIVE_MS) {
        this.stillSinceMs = null;
        return null;
      }

      const engineSaysStill =
        input.motionState === 'STATIONARY' || input.motionState === 'STOPPING';
      const speedSaysStill = derivedSpeedMps !== null && derivedSpeedMps < stopSpeed;
      const isStill =
        input.motionState !== undefined
          ? engineSaysStill && (derivedSpeedMps === null || derivedSpeedMps < resumeSpeed)
          : speedSaysStill;

      if (isStill) {
        if (this.stillSinceMs === null) {
          this.stillSinceMs = input.nowMs;
        } else if (input.nowMs - this.stillSinceMs >= AUTO_PAUSE_HOLD_MS) {
          this.isAutoPaused = true;
          this.stillSinceMs = null;
          this.lastSample = null;
          this.resumeConfirmCount = 0;
          this.pauseAnchor = { lat: input.lat, lng: input.lng };
          return 'auto_pause';
        }
      } else if (
        input.motionState === 'MOVING' ||
        (derivedSpeedMps !== null && derivedSpeedMps >= stopSpeed)
      ) {
        this.stillSinceMs = null;
      }
      return null;
    }

    if (input.isPaused && this.isAutoPaused && input.accuracy <= 30) {
      const movedFromAnchor = this.pauseAnchor
        ? calculateHaversineMeters(
            this.pauseAnchor.lat,
            this.pauseAnchor.lng,
            input.lat,
            input.lng
          )
        : 0;
      const fastEnough = derivedSpeedMps !== null && derivedSpeedMps >= resumeSpeed;
      const movedEnough =
        movedFromAnchor >= Math.max(AUTO_PAUSE_RESUME_DISTANCE_METERS, input.accuracy * 0.6);

      if (fastEnough || movedEnough) {
        // When integrated with GPS Engine 3.0 motionState, require 2 consecutive
        // moving samples if triggered solely by anchor distance (blocks 1-fix multipath jump).
        if (input.motionState !== undefined && !fastEnough) {
          this.resumeConfirmCount += 1;
          if (this.resumeConfirmCount < 2) {
            return null;
          }
        }
        this.isAutoPaused = false;
        this.pauseAnchor = null;
        this.stillSinceMs = null;
        this.resumeConfirmCount = 0;
        return 'auto_resume';
      } else {
        this.resumeConfirmCount = 0;
      }
    }

    return null;
  }
}
