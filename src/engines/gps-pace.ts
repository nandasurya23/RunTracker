import type { GpsConfig } from './gps-math';

interface PaceWindowPoint {
  timestampMs: number;
  cumulativeDistanceMeters: number;
}

/**
 * Real-time rolling-window + responsive EMA current pace estimator.
 * Evaluates the most recent moving sub-span (3-6s) so both acceleration
 * AND deceleration reflect promptly without lagging behind old fast splits.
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
    if (typeof deviceSpeedMps !== 'number' || !Number.isFinite(deviceSpeedMps) || deviceSpeedMps < 0) {
      return false;
    }
    if (deviceSpeedMps > config.maxHumanSpeedMps) return false;

    const alpha = config.currentPaceEmaAlpha;
    if (deviceSpeedMps < config.stationarySpeedThresholdMps) {
      // Runner is actively slowing down / stopping: decay smoothed speed promptly
      if (this.smoothedSpeedMps !== null) {
        this.smoothedSpeedMps = alpha * deviceSpeedMps + (1 - alpha) * this.smoothedSpeedMps;
        if (this.smoothedSpeedMps < config.stationarySpeedThresholdMps) {
          this.smoothedSpeedMps = null;
        }
      }
      return false;
    }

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
    let recentSpeedMps: number | null = null;

    // Walk backwards from newest -> oldest to pick the most recent valid span (>= 2.5s & >= minDist)
    // so slowing down drops pace immediately instead of averaging with old fast points.
    for (let i = this.windowPoints.length - 2; i >= 0; i -= 1) {
      const candidate = this.windowPoints[i];
      const spanDist = newest.cumulativeDistanceMeters - candidate.cumulativeDistanceMeters;
      const spanSec = (newest.timestampMs - candidate.timestampMs) / 1000;
      if (spanSec < 2.0 && i > 0) continue;
      if (spanDist < config.minPaceWindowDistanceMeters || spanSec < 1.0) continue;
      const speed = spanDist / spanSec;
      if (speed >= config.stationarySpeedThresholdMps && speed <= config.maxHumanSpeedMps) {
        recentSpeedMps = speed;
        break;
      }
    }

    if (recentSpeedMps === null) {
      if (hasValidDeviceSpeed) {
        this.smoothedSpeedMps =
          this.smoothedSpeedMps === null
            ? deviceSpeedMps
            : alpha * deviceSpeedMps + (1 - alpha) * this.smoothedSpeedMps;
      }
      return;
    }

    const combinedSpeed = hasValidDeviceSpeed
      ? 0.55 * recentSpeedMps + 0.45 * deviceSpeedMps
      : recentSpeedMps;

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
