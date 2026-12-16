/**
 * GPS Elevation Gain Tracker with EMA Smoothing + Deadband Hysteresis.
 * Prevents flat-road GPS altitude jitter (±10-20m) from fabricating elevation gain.
 * Returns null when device provides no valid altitude readings.
 */

export const MAX_ACCEPTED_ALTITUDE_ACCURACY_METERS = 25;
export const ELEVATION_EMA_ALPHA = 0.25;
export const ELEVATION_DEADBAND_METERS = 3.5;

export class ElevationGainTracker {
  smoothedAltitudeMeters: number | null = null;
  referenceAltitudeMeters: number | null = null;
  elevationGainMeters = 0;
  hasValidReading = false;
  lastGainAtMs = -Infinity;

  reset(): void {
    this.smoothedAltitudeMeters = null;
    this.referenceAltitudeMeters = null;
    this.elevationGainMeters = 0;
    this.hasValidReading = false;
    this.lastGainAtMs = -Infinity;
  }

  restore(gainMeters: number | null | undefined, lastAltitudeMeters?: number | null): void {
    this.reset();
    if (typeof gainMeters === 'number' && Number.isFinite(gainMeters) && gainMeters >= 0) {
      this.elevationGainMeters = gainMeters;
      this.hasValidReading = true;
    }
    if (typeof lastAltitudeMeters === 'number' && Number.isFinite(lastAltitudeMeters)) {
      this.smoothedAltitudeMeters = lastAltitudeMeters;
      this.referenceAltitudeMeters = lastAltitudeMeters;
      this.hasValidReading = true;
    }
  }

  update(
    altitudeMeters: number | null | undefined,
    altitudeAccuracyMeters: number | null | undefined
  ): number | null {
    if (typeof altitudeMeters !== 'number' || !Number.isFinite(altitudeMeters)) {
      return this.smoothedAltitudeMeters;
    }
    // Reject unvalidated or unreliable altitude fixes (null/invalid accuracy or > 25m uncertainty)
    if (
      typeof altitudeAccuracyMeters !== 'number' ||
      !Number.isFinite(altitudeAccuracyMeters) ||
      altitudeAccuracyMeters <= 0 ||
      altitudeAccuracyMeters > MAX_ACCEPTED_ALTITUDE_ACCURACY_METERS
    ) {
      return this.smoothedAltitudeMeters;
    }

    this.hasValidReading = true;

    if (this.smoothedAltitudeMeters === null || this.referenceAltitudeMeters === null) {
      this.smoothedAltitudeMeters = altitudeMeters;
      this.referenceAltitudeMeters = altitudeMeters;
      return this.smoothedAltitudeMeters;
    }

    this.smoothedAltitudeMeters =
      ELEVATION_EMA_ALPHA * altitudeMeters +
      (1 - ELEVATION_EMA_ALPHA) * this.smoothedAltitudeMeters;

    const delta = this.smoothedAltitudeMeters - this.referenceAltitudeMeters;
    if (delta >= ELEVATION_DEADBAND_METERS) {
      this.elevationGainMeters += delta;
      this.referenceAltitudeMeters = this.smoothedAltitudeMeters;
      this.lastGainAtMs = Date.now();
    } else if (delta <= -ELEVATION_DEADBAND_METERS) {
      // Follow descents without adding negative gain
      this.referenceAltitudeMeters = this.smoothedAltitudeMeters;
    }

    return this.smoothedAltitudeMeters;
  }

  isRecentUphillActive(nowMs = Date.now(), windowMs = 30_000): boolean {
    if (!this.hasValidReading || !Number.isFinite(this.lastGainAtMs)) return false;
    return nowMs - this.lastGainAtMs <= windowMs;
  }

  getGainMeters(): number | null {
    if (!this.hasValidReading) return null;
    return Math.round(this.elevationGainMeters);
  }
}
