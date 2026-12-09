import type { KalmanState } from './gps-math';

export class GpsKalmanFilter {
  processNoiseMps: number;
  minAccuracyMeters: number;
  lat: number | null = null;
  lng: number | null = null;
  vLat: number = 0;
  vLng: number = 0;
  variance: number = -1;
  lastTsMs: number | null = null;

  constructor(processNoiseMps: number = 3.2, minAccuracyMeters: number = 3.0) {
    this.processNoiseMps = processNoiseMps;
    this.minAccuracyMeters = minAccuracyMeters;
    this.reset();
  }

  reset(): void {
    this.lat = null;
    this.lng = null;
    this.vLat = 0;
    this.vLng = 0;
    this.variance = -1;
    this.lastTsMs = null;
  }

  setProcessNoise(processNoiseMps: number): void {
    if (Number.isFinite(processNoiseMps) && processNoiseMps > 0) {
      this.processNoiseMps = processNoiseMps;
    }
  }

  seed(lat: number, lng: number, accuracyMeters: number, timestampMs: number): void {
    const acc = Math.min(
      12,
      Math.max(
        this.minAccuracyMeters,
        Number.isFinite(accuracyMeters) ? accuracyMeters : 12
      )
    );
    this.lat = lat;
    this.lng = lng;
    this.vLat = 0;
    this.vLng = 0;
    this.variance = acc * acc;
    this.lastTsMs = timestampMs;
  }

  preview(
    rawLat: number,
    rawLng: number,
    accuracyMeters: number,
    timestampMs: number
  ): KalmanState {
    const acc = Math.max(
      this.minAccuracyMeters,
      Number.isFinite(accuracyMeters) ? accuracyMeters : 15
    );
    const effAcc = Math.min(acc, 14);
    const measVariance = effAcc * effAcc;

    if (
      this.variance < 0 ||
      this.lat === null ||
      this.lng === null ||
      this.lastTsMs === null
    ) {
      return {
        lat: rawLat,
        lng: rawLng,
        vLat: 0,
        vLng: 0,
        variance: measVariance,
        lastTsMs: timestampMs,
      };
    }

    const dtSec = Math.max(0, (timestampMs - this.lastTsMs) / 1000);
    const decay = Math.exp(-dtSec / 5.0);
    const predLat = this.lat + this.vLat * dtSec * decay;
    const predLng = this.lng + this.vLng * dtSec * decay;
    const predVariance =
      this.variance + dtSec * this.processNoiseMps * this.processNoiseMps;
    const gain = Math.min(
      0.85,
      Math.max(0.42, predVariance / (predVariance + measVariance))
    );

    const newLat = predLat + gain * (rawLat - predLat);
    const newLng = predLng + gain * (rawLng - predLng);
    let newVLat = this.vLat * decay;
    let newVLng = this.vLng * decay;

    if (dtSec >= 0.5 && dtSec <= 12) {
      const instVLat = (newLat - this.lat) / dtSec;
      const instVLng = (newLng - this.lng) / dtSec;
      const vAlpha = this.vLat === 0 && this.vLng === 0 ? 0.85 : 0.6;
      newVLat = vAlpha * instVLat + (1 - vAlpha) * newVLat;
      newVLng = vAlpha * instVLng + (1 - vAlpha) * newVLng;
    } else if (dtSec > 12) {
      newVLat = 0;
      newVLng = 0;
    }

    return {
      lat: newLat,
      lng: newLng,
      vLat: newVLat,
      vLng: newVLng,
      variance: (1 - gain) * predVariance,
      lastTsMs: timestampMs,
    };
  }

  commit(state: KalmanState | null | undefined): void {
    if (!state) return;
    this.lat = state.lat;
    this.lng = state.lng;
    this.vLat = state.vLat ?? 0;
    this.vLng = state.vLng ?? 0;
    this.variance = state.variance;
    this.lastTsMs = state.lastTsMs;
  }
}
