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

    const oldest = this.windowPoints[0];
    const newest = this.windowPoints[this.windowPoints.length - 1];
    const spanDist = newest.cumulativeDistanceMeters - oldest.cumulativeDistanceMeters;
    const spanSec = (newest.timestampMs - oldest.timestampMs) / 1000;

    if (spanDist < config.minPaceWindowDistanceMeters || spanSec <= 0) {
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
      rawWindowSpeedMps < config.stationarySpeedThresholdMps ||
      rawWindowSpeedMps > config.maxHumanSpeedMps
    ) {
      return;
    }

    const combinedSpeed = hasValidDeviceSpeed
      ? 0.75 * rawWindowSpeedMps + 0.25 * deviceSpeedMps
      : rawWindowSpeedMps;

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
