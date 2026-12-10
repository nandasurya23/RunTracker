import type { GpsConfig } from './gps-math';

interface PaceWindowPoint {
  timestampMs: number;
  cumulativeDistanceMeters: number;
}

function median3(samples: ReadonlyArray<number>): number {
  const n = samples.length;
  if (n === 0) return 0;
  if (n === 1) return samples[0];
  if (n === 2) return 0.5 * (samples[0] + samples[1]);
  const a = samples[n - 3];
  const b = samples[n - 2];
  const c = samples[n - 1];
  return a + b + c - Math.min(a, b, c) - Math.max(a, b, c);
}

/**
 * GPS Engine 3.0 — Rolling-Window + 3-Sample Median + Adaptive EMA Pace Estimator.
 *
 * - Prefers a 4–7s moving sub-span (falling back to >= 2s during initial lock-on)
 *   to suppress 1 Hz coordinate jitter without introducing excessive lag.
 * - Passes candidate speed through a 3-sample rolling median filter to eliminate
 *   isolated single-second speed spikes.
 * - Uses adaptive EMA (steady alpha ~0.30, accelerating/decelerating alpha 0.48).
 * - Fuses device Doppler speed only when horizontal accuracy <= 20m and consistent
 *   with position-derived speed.
 */
export class RollingPaceEstimator {
  windowPoints: PaceWindowPoint[] = [];
  speedSamples: number[] = [];
  smoothedSpeedMps: number | null = null;
  private consecutiveDivergentCount = 0;

  reset(): void {
    this.windowPoints = [];
    this.speedSamples = [];
    this.smoothedSpeedMps = null;
    this.consecutiveDivergentCount = 0;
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

  /**
   * Decays smoothed speed promptly ONLY when device Doppler speed confirms
   * deceleration/stopping. Never fabricates moving pace on stationary drift points.
   */
  decayOnStationary(deviceSpeedMps: number | null, config: GpsConfig): void {
    if (
      typeof deviceSpeedMps !== 'number' ||
      !Number.isFinite(deviceSpeedMps) ||
      deviceSpeedMps < 0 ||
      deviceSpeedMps >= config.stationarySpeedThresholdMps
    ) {
      return;
    }
    if (this.smoothedSpeedMps !== null) {
      this.smoothedSpeedMps = 0.45 * deviceSpeedMps + 0.55 * this.smoothedSpeedMps;
      if (this.smoothedSpeedMps < config.stationarySpeedThresholdMps) {
        this.smoothedSpeedMps = null;
        this.speedSamples = [];
      }
    }
  }

  /**
   * Backwards-compatible helper: strictly rejects keeping phantom pace alive on drift.
   */
  updateFromDeviceSpeed(deviceSpeedMps: number | null, config: GpsConfig): boolean {
    this.decayOnStationary(deviceSpeedMps, config);
    return false;
  }

  #pushSmoothedSpeed(candidateSpeedMps: number, config: GpsConfig): void {
    this.speedSamples.push(candidateSpeedMps);
    if (this.speedSamples.length > 3) {
      this.speedSamples.shift();
    }
    const medSpeed = median3(this.speedSamples);

    if (this.smoothedSpeedMps === null) {
      this.smoothedSpeedMps = medSpeed;
      this.consecutiveDivergentCount = 0;
      return;
    }

    const relDiff = Math.abs(medSpeed - this.smoothedSpeedMps) / Math.max(0.5, this.smoothedSpeedMps);
    if (relDiff >= 0.16) {
      this.consecutiveDivergentCount += 1;
    } else {
      this.consecutiveDivergentCount = 0;
    }

    // Adaptive EMA: smooth during steady cruising, responsive during genuine speed shifts
    const baseAlpha = config.currentPaceEmaAlpha;
    const alpha =
      this.consecutiveDivergentCount >= 2
        ? Math.max(baseAlpha, 0.56)
        : this.consecutiveDivergentCount >= 1
          ? Math.max(baseAlpha, 0.42)
          : baseAlpha;

    this.smoothedSpeedMps = alpha * medSpeed + (1 - alpha) * this.smoothedSpeedMps;
  }

  update(
    pointTsMs: number,
    cumulativeDistMeters: number,
    config: GpsConfig,
    deviceSpeedMps: number | null = null,
    accuracyMeters: number | null = null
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
      deviceSpeedMps <= config.maxHumanSpeedMps &&
      (accuracyMeters === null || accuracyMeters <= 20);

    if (this.windowPoints.length < 2) {
      if (hasValidDeviceSpeed) {
        this.#pushSmoothedSpeed(deviceSpeedMps, config);
      }
      return;
    }

    const newest = this.windowPoints[this.windowPoints.length - 1];
    let preferredSpeedMps: number | null = null;
    let fallbackSpeedMps: number | null = null;

    // Prefer a 4-7s sub-span for stability; fall back to >= 2.0s during initial lock-on
    for (let i = this.windowPoints.length - 2; i >= 0; i -= 1) {
      const candidate = this.windowPoints[i];
      const spanDist = newest.cumulativeDistanceMeters - candidate.cumulativeDistanceMeters;
      const spanSec = (newest.timestampMs - candidate.timestampMs) / 1000;
      if (spanSec < 1.0 || spanDist < config.minPaceWindowDistanceMeters) continue;

      const speed = spanDist / spanSec;
      if (speed < config.stationarySpeedThresholdMps || speed > config.maxHumanSpeedMps) continue;

      if (fallbackSpeedMps === null && (spanSec >= 2.0 || i === 0)) {
        fallbackSpeedMps = speed;
      }
      if (spanSec >= 3.0) {
        preferredSpeedMps = speed;
        break;
      }
    }

    const recentSpeedMps = preferredSpeedMps ?? fallbackSpeedMps;
    if (recentSpeedMps === null) {
      if (hasValidDeviceSpeed) {
        this.#pushSmoothedSpeed(deviceSpeedMps, config);
      }
      return;
    }

    // Confidence-gated Doppler speed fusion (reject mismatched Doppler glitches)
    let combinedSpeed = recentSpeedMps;
    if (hasValidDeviceSpeed) {
      const ratio = deviceSpeedMps / Math.max(0.2, recentSpeedMps);
      if (ratio >= 0.45 && ratio <= 1.85) {
        combinedSpeed = 0.65 * recentSpeedMps + 0.35 * deviceSpeedMps;
      }
    }

    this.#pushSmoothedSpeed(combinedSpeed, config);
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
