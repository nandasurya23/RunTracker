import type { KalmanState } from './gps-math';

const METERS_PER_DEG_LAT = 111320;
const MAX_PREDICT_DT_SEC = 15.0;

interface AxisState {
  p: number; // position (meters relative to ENU origin)
  v: number; // velocity (m/s)
  p00: number; // position variance (m^2)
  p01: number; // pos-vel covariance (m^2/s)
  p11: number; // velocity variance ((m/s)^2)
}

/**
 * GPS Engine 3.0 — True Accuracy-Aware 2D Local-ENU Constant-Velocity Kalman Filter.
 *
 * Key upgrades over V2:
 * - Projects (lat, lng) into local tangent-plane meters (East/North) so latitude scaling is exact.
 * - Uses true horizontal measurement variance R = max(minAccuracy, accuracy)^2
 *   without capping effective accuracy at 14m or clamping Kalman gain to >= 0.42.
 * - Maintains full 2x2 position-velocity covariance per axis and computes
 *   2D Mahalanobis innovation distance for statistical multipath/outlier rejection.
 */
export class GpsKalmanFilter {
  processNoiseMps: number;
  minAccuracyMeters: number;

  originLat: number | null = null;
  originLng: number | null = null;
  private metersPerDegLng: number = METERS_PER_DEG_LAT;

  lat: number | null = null;
  lng: number | null = null;
  vLat: number = 0;
  vLng: number = 0;
  variance: number = -1;
  lastTsMs: number | null = null;

  private xAxis: AxisState | null = null;
  private yAxis: AxisState | null = null;

  constructor(processNoiseMps: number = 2.4, minAccuracyMeters: number = 3.5) {
    this.processNoiseMps = processNoiseMps;
    this.minAccuracyMeters = minAccuracyMeters;
    this.reset();
  }

  reset(): void {
    this.originLat = null;
    this.originLng = null;
    this.metersPerDegLng = METERS_PER_DEG_LAT;
    this.lat = null;
    this.lng = null;
    this.vLat = 0;
    this.vLng = 0;
    this.variance = -1;
    this.lastTsMs = null;
    this.xAxis = null;
    this.yAxis = null;
  }

  setProcessNoise(processNoiseMps: number): void {
    if (Number.isFinite(processNoiseMps) && processNoiseMps > 0) {
      this.processNoiseMps = processNoiseMps;
    }
  }

  setMinAccuracy(minAccuracyMeters: number): void {
    if (Number.isFinite(minAccuracyMeters) && minAccuracyMeters > 0) {
      this.minAccuracyMeters = minAccuracyMeters;
    }
  }

  #toEnu(lat: number, lng: number): { x: number; y: number } {
    const oLat = this.originLat ?? lat;
    const oLng = this.originLng ?? lng;
    return {
      x: (lng - oLng) * this.metersPerDegLng,
      y: (lat - oLat) * METERS_PER_DEG_LAT,
    };
  }

  #fromEnu(x: number, y: number): { lat: number; lng: number } {
    const oLat = this.originLat ?? 0;
    const oLng = this.originLng ?? 0;
    return {
      lat: oLat + y / METERS_PER_DEG_LAT,
      lng: oLng + x / this.metersPerDegLng,
    };
  }

  seed(lat: number, lng: number, accuracyMeters: number, timestampMs: number): void {
    const acc = Math.max(
      this.minAccuracyMeters,
      Number.isFinite(accuracyMeters) && accuracyMeters > 0 ? accuracyMeters : 15
    );
    const posVar = acc * acc;
    this.originLat = lat;
    this.originLng = lng;
    this.metersPerDegLng = Math.max(
      1000,
      METERS_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180)
    );
    this.xAxis = { p: 0, v: 0, p00: Math.min(posVar, 100), p01: 0, p11: 4.0 };
    this.yAxis = { p: 0, v: 0, p00: Math.min(posVar, 100), p01: 0, p11: 4.0 };
    this.lat = lat;
    this.lng = lng;
    this.vLat = 0;
    this.vLng = 0;
    this.variance = posVar;
    this.lastTsMs = timestampMs;
  }

  #stepAxis(
    axis: AxisState,
    measPos: number,
    measVar: number,
    dtSec: number,
    qAccelSq: number
  ): { next: AxisState; innov: number; innovVar: number; gain: number } {
    const clampedDt = Math.min(MAX_PREDICT_DT_SEC, Math.max(0, dtSec));
    // True constant-velocity transition during continuous motion (dt <= 4s) for zero steady-state lag;
    // damp velocity only across longer gaps (> 4s) so stale momentum never overshoots after a pause.
    const decay = clampedDt > 4.0 ? Math.exp(-(clampedDt - 4.0) / 4.0) : 1.0;
    const effDt = clampedDt * decay;

    // Predict
    const pPred = axis.p + axis.v * effDt;
    const vPred = axis.v * decay;

    // Continuous white-noise acceleration process covariance (standard CV Kalman Q)
    const dt2 = clampedDt * clampedDt;
    const dt3 = dt2 * clampedDt;
    const dt4 = dt2 * dt2;
    const p00Pred =
      axis.p00 +
      2 * effDt * axis.p01 +
      effDt * effDt * axis.p11 +
      0.25 * dt4 * qAccelSq;
    const p01Pred = decay * (axis.p01 + effDt * axis.p11) + 0.5 * dt3 * qAccelSq;
    const p11Pred = decay * decay * axis.p11 + dt2 * qAccelSq;

    // Update (true accuracy-weighted Kalman gain — no 14m cap, no 0.42 floor)
    const innov = measPos - pPred;
    const innovVar = Math.max(1e-6, p00Pred + measVar);
    const k0 = Math.min(0.95, Math.max(0.02, p00Pred / innovVar));
    const k1 = p01Pred / innovVar;

    const pNew = pPred + k0 * innov;
    let vNew = vPred + k1 * innov;
    if (dtSec > 12) {
      vNew = 0;
    }

    const p00New = Math.max(0.25, (1 - k0) * p00Pred);
    const p01New = (1 - k0) * p01Pred;
    const p11New = Math.max(0.04, p11Pred - k1 * p01Pred);

    return {
      next: { p: pNew, v: vNew, p00: p00New, p01: p01New, p11: p11New },
      innov,
      innovVar,
      gain: k0,
    };
  }

  preview(
    rawLat: number,
    rawLng: number,
    accuracyMeters: number,
    timestampMs: number,
    processNoiseScale: number = 1.0
  ): KalmanState {
    const acc = Math.max(
      this.minAccuracyMeters,
      Number.isFinite(accuracyMeters) && accuracyMeters > 0 ? accuracyMeters : 15
    );
    const measVar = acc * acc;

    if (
      this.variance < 0 ||
      this.lat === null ||
      this.lng === null ||
      this.lastTsMs === null ||
      !this.xAxis ||
      !this.yAxis ||
      this.originLat === null ||
      this.originLng === null
    ) {
      return {
        lat: rawLat,
        lng: rawLng,
        vLat: 0,
        vLng: 0,
        variance: measVar,
        lastTsMs: timestampMs,
        mahalanobis: 0,
        gain: 1,
      };
    }

    const dtSec = Math.max(0, (timestampMs - this.lastTsMs) / 1000);
    const qBase = this.processNoiseMps * Math.max(0.25, processNoiseScale);
    const qAccelSq = qBase * qBase;
    const measEnu = this.#toEnu(rawLat, rawLng);

    const stepX = this.#stepAxis(this.xAxis, measEnu.x, measVar, dtSec, qAccelSq);
    const stepY = this.#stepAxis(this.yAxis, measEnu.y, measVar, dtSec, qAccelSq);

    const geo = this.#fromEnu(stepX.next.p, stepY.next.p);
    const avgInnovVar = 0.5 * (stepX.innovVar + stepY.innovVar);
    const mahalanobis = Math.hypot(stepX.innov, stepY.innov) / Math.sqrt(Math.max(1e-6, avgInnovVar));

    return {
      lat: geo.lat,
      lng: geo.lng,
      vLat: stepY.next.v / METERS_PER_DEG_LAT,
      vLng: stepX.next.v / this.metersPerDegLng,
      variance: 0.5 * (stepX.next.p00 + stepY.next.p00),
      lastTsMs: timestampMs,
      mahalanobis,
      gain: 0.5 * (stepX.gain + stepY.gain),
      _enuX: stepX.next,
      _enuY: stepY.next,
    };
  }

  commit(state: KalmanState | null | undefined): void {
    if (!state) return;
    if (this.originLat === null || this.originLng === null) {
      this.seed(state.lat, state.lng, Math.sqrt(Math.max(1, state.variance)), state.lastTsMs);
      return;
    }
    this.lat = state.lat;
    this.lng = state.lng;
    this.vLat = state.vLat ?? 0;
    this.vLng = state.vLng ?? 0;
    this.variance = state.variance;
    this.lastTsMs = state.lastTsMs;
    if (state._enuX && state._enuY) {
      this.xAxis = { ...state._enuX };
      this.yAxis = { ...state._enuY };
    }
  }
}
