import type { GpsConfig } from './gps-math';

interface PaceWindowPoint {
  timestampMs: number;
  cumulativeDistanceMeters: number;
}

/**
 * Rolling-window + display-only EMA current pace estimator.
 * Separated from GpsTrackProcessor to keep track filtering focused and testable.
 */
export class RollingPaceEstimator {
  windowPoints: PaceWindowPoint[] = [];
  smoothedSpeedMps: number | null = null;

  reset(): void {
    this.windowPoints = [];
    this.smoothedSpeedMps = null;
  }

  pushAnchor(timestampMs: number, cumulativeDistanceMeters: number): void {
    this.windowPoints.push({ timestampMs, cumulativeDistanceMeters });
  }

  prune(nowMs: number, windowSeconds: number): void {
    const cutoff = nowMs - windowSeconds * 1000;
    while (this.windowPoints.length > 0 && this.windowPoints[0].timestampMs < cutoff) {
      this.windowPoints.shift();
    }
  }

  updateFromDeviceSpeed(deviceSpeedMps: number | null, config: GpsConfig): boolean {
    const hasValidDeviceSpeed =
      typeof deviceSpeedMps === 'number' &&
      Number.isFinite(deviceSpeedMps) &&
      deviceSpeedMps >= config.stationarySpeedThresholdMps &&
      deviceSpeedMps <= config.maxHumanSpeedMps;
    if (!hasValidDeviceSpeed) return false;
    const alpha = config.currentPaceEmaAlpha;
    this.smoothedSpeedMps =
      this.smoothedSpeedMps === null
        ? deviceSpeedMps
        : alpha * deviceSpeedMps + (1 - alpha) * this.smoothedSpeedMps;
    return true;
  }

  update(
    pointTsMs: number,
    cumulativeDistMeters: number,
    config: GpsConfig,
    deviceSpeedMps: number | null = null
  ): void {
    this.windowPoints.push({
      timestampMs: pointTsMs,
      cumulativeDistanceMeters: cumulativeDistMeters,
    });
    this.prune(pointTsMs, config.currentPaceWindowSeconds);

    const hasValidDeviceSpeed =
      typeof deviceSpeedMps === 'number' &&
      Number.isFinite(deviceSpeedMps) &&
      deviceSpeedMps >= config.stationarySpeedThresholdMps &&
      deviceSpeedMps <= config.maxHumanSpeedMps;

    const alpha = config.currentPaceEmaAlpha;

    if (this.windowPoints.length < 2) {
      if (hasValidDeviceSpeed) {
        this.smoothedSpeedMps =
          this.smoothedSpeedMps === null
            ? deviceSpeedMps
            : alpha * deviceSpeedMps + (1 - alpha) * this.smoothedSpeedMps;
      }
      return;
    }

    const newest = this.windowPoints[this.windowPoints.length - 1];
    let bestSpeedMps: number | null = null;

    // Evaluate from oldest -> newest; skip leading idle anchor time if runner waited before moving
    for (let i = 0; i < this.windowPoints.length - 1; i += 1) {
      const candidate = this.windowPoints[i];
      const spanDist = newest.cumulativeDistanceMeters - candidate.cumulativeDistanceMeters;
      const spanSec = (newest.timestampMs - candidate.timestampMs) / 1000;
      if (spanDist < config.minPaceWindowDistanceMeters || spanSec < 1.0) {
        continue;
      }
      const speed = spanDist / spanSec;
      if (speed >= config.stationarySpeedThresholdMps && speed <= config.maxHumanSpeedMps) {
        bestSpeedMps = speed;
        break;
      }
    }

    if (bestSpeedMps === null) {
      if (hasValidDeviceSpeed) {
        this.smoothedSpeedMps =
          this.smoothedSpeedMps === null
            ? deviceSpeedMps
            : alpha * deviceSpeedMps + (1 - alpha) * this.smoothedSpeedMps;
      }
      return;
    }

    const combinedSpeed = hasValidDeviceSpeed
      ? 0.7 * bestSpeedMps + 0.3 * deviceSpeedMps
      : bestSpeedMps;

    this.smoothedSpeedMps =
      this.smoothedSpeedMps === null
        ? combinedSpeed
        : alpha * combinedSpeed + (1 - alpha) * this.smoothedSpeedMps;
  }

  getCurrentPaceSecPerKm(
    nowMs: number,
    isRecording: boolean,
    referenceTsMs: number | null,
    staleTimeoutMs: number
  ): number | null {
    if (!isRecording || !referenceTsMs) return null;
    if (nowMs - referenceTsMs > staleTimeoutMs) return null;
    if (
      this.smoothedSpeedMps === null ||
      !Number.isFinite(this.smoothedSpeedMps) ||
      this.smoothedSpeedMps <= 0
    ) {
      return null;
    }
    return 1000 / this.smoothedSpeedMps;
  }
}
