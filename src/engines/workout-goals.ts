import { calculateHaversineMeters } from './gps-math';

// === Auto-Pause Detector ===

export const AUTO_PAUSE_STOP_SPEED_MPS = 0.55;
export const AUTO_PAUSE_RESUME_SPEED_MPS = 1.05;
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
}

export class AutoPauseDetector {
  isAutoPaused = false;
  stillSinceMs: number | null = null;
  pauseAnchor: { lat: number; lng: number } | null = null;
  lastSample: { lat: number; lng: number; timestampMs: number } | null = null;

  reset(): void {
    this.isAutoPaused = false;
    this.stillSinceMs = null;
    this.pauseAnchor = null;
    this.lastSample = null;
  }

  onManualPause(): void {
    this.isAutoPaused = false;
    this.stillSinceMs = null;
    this.pauseAnchor = null;
  }

  onManualResume(): void {
    this.isAutoPaused = false;
    this.stillSinceMs = null;
    this.pauseAnchor = null;
  }

  evaluatePosition(input: AutoPausePositionInput): AutoPauseAction {
    if (!input.enabled) {
      this.stillSinceMs = null;
      return null;
    }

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
      if (derivedSpeedMps !== null && derivedSpeedMps < AUTO_PAUSE_STOP_SPEED_MPS) {
        if (this.stillSinceMs === null) {
          this.stillSinceMs = input.nowMs;
        } else if (input.nowMs - this.stillSinceMs >= AUTO_PAUSE_HOLD_MS) {
          this.isAutoPaused = true;
          this.stillSinceMs = null;
          this.pauseAnchor = { lat: input.lat, lng: input.lng };
          return 'auto_pause';
        }
      } else if (derivedSpeedMps !== null && derivedSpeedMps >= AUTO_PAUSE_STOP_SPEED_MPS) {
        this.stillSinceMs = null;
      }
      return null;
    }

    if (input.isPaused && this.isAutoPaused && input.accuracy <= 35) {
      const movedFromAnchor = this.pauseAnchor
        ? calculateHaversineMeters(
            this.pauseAnchor.lat,
            this.pauseAnchor.lng,
            input.lat,
            input.lng
          )
        : 0;
      const fastEnough =
        derivedSpeedMps !== null && derivedSpeedMps >= AUTO_PAUSE_RESUME_SPEED_MPS;
      if (fastEnough || movedFromAnchor >= AUTO_PAUSE_RESUME_DISTANCE_METERS) {
        this.isAutoPaused = false;
        this.pauseAnchor = null;
        this.stillSinceMs = null;
        return 'auto_resume';
      }
    }

    return null;
  }
}
