import { describe, expect, it } from 'vitest';
import {
  GpsTrackProcessor,
  MOTION_STATES,
  GPS_SIGNAL_STATES,
  calculateElapsedPaceSecPerKm,
  calculateSpeedKmh,
  getGpsConfigForMode,
} from '@/engines/gps-engine';
import { formatPaceStabilized, formatSpeedKmh } from '@/lib/formatters';

const BASE_LAT = -6.2;
const BASE_LNG = 106.8;
const M_PER_DEG = 111320;
const COS_LAT = Math.cos((BASE_LAT * Math.PI) / 180);
const TS0 = 1_700_100_000_000;

function enuToLatLng(eastM: number, northM: number): { lat: number; lng: number } {
  return {
    lat: BASE_LAT + northM / M_PER_DEG,
    lng: BASE_LNG + eastM / (M_PER_DEG * COS_LAT),
  };
}

/** Deterministic pseudo-random helper (LCG) so benchmarks are 100% reproducible. */
function createRng(seed = 42): () => number {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

describe('PACELINE V2 — Synthetic GPS Benchmark Suite & Speed Analytics', () => {
  it('1. Stationary 300s test with urban jitter produces ~0m distance and null pace', () => {
    const proc = new GpsTrackProcessor(getGpsConfigForMode('run'));
    const rng = createRng(101);

    for (let s = 0; s <= 300; s += 1) {
      const ts = TS0 + s * 1000;
      const jitterE = (rng() - 0.5) * 4.5;
      const jitterN = (rng() - 0.5) * 4.5;
      const pos = enuToLatLng(jitterE, jitterN);
      proc.processPosition(
        { lat: pos.lat, lng: pos.lng, accuracy: 18, timestampMs: ts, speedMps: null },
        { isRecording: true, segmentIndex: 0, movingTimeMs: s * 1000, receivedAtMs: ts }
      );
    }

    expect(proc.totalDistanceMeters).toBeLessThan(3);
    expect(proc.motionState).toBe(MOTION_STATES.STATIONARY);
    expect(proc.getCurrentPaceSecPerKm(TS0 + 300000, true)).toBeNull();
    expect(proc.getCurrentSpeedKmh(TS0 + 300000, true)).toBeNull();
  });

  it('2-4. Walking profiles (slow 0.8 m/s, normal 1.4 m/s, fast 1.9 m/s) stay within accurate distance & speed bounds', () => {
    const cases = [
      { label: 'slow_walk', speedMps: 0.8, durationSec: 250, trueDistM: 200, acc: 10, maxErrPct: 0.08 },
      { label: 'normal_walk', speedMps: 1.4, durationSec: 200, trueDistM: 280, acc: 10, maxErrPct: 0.05 },
      { label: 'fast_walk', speedMps: 1.9, durationSec: 200, trueDistM: 380, acc: 10, maxErrPct: 0.04 },
    ];

    for (const c of cases) {
      const proc = new GpsTrackProcessor(getGpsConfigForMode('walk'));
      for (let s = 0; s <= c.durationSec; s += 1) {
        const ts = TS0 + s * 1000;
        const pos = enuToLatLng(0, s * c.speedMps);
        proc.processPosition(
          { lat: pos.lat, lng: pos.lng, accuracy: c.acc, timestampMs: ts, speedMps: c.speedMps },
          { isRecording: true, segmentIndex: 0, movingTimeMs: s * 1000, receivedAtMs: ts }
        );
      }

      const relErr = Math.abs(proc.totalDistanceMeters - c.trueDistM) / c.trueDistM;
      expect(relErr).toBeLessThan(c.maxErrPct);

      const curKmh = proc.getCurrentSpeedKmh(TS0 + c.durationSec * 1000, true);
      expect(curKmh).not.toBeNull();
      expect(Math.abs((curKmh as number) - c.speedMps * 3.6)).toBeLessThan(0.6);
    }
  });

  it('5-6. Running profiles: 400m oval track (2.5 laps = 1000m) with Adaptive-Q Kalman stays within ±3% of ground truth', () => {
    const proc = new GpsTrackProcessor(getGpsConfigForMode('run'));
    // Standard 400m track geometry: two 84.39m straights + two semicircles of radius 36.8m (~231.22m curves)
    // Parameterize as clean circle of perimeter 400m (radius = 400 / (2 * PI) = 63.662m) at 3.333 m/s (5:00/km)
    const radiusM = 400 / (2 * Math.PI);
    const speedMps = 3.3333;
    const totalDurationSec = 300; // 300s * 3.3333 m/s = 1000m exact ground truth

    for (let s = 0; s <= totalDurationSec; s += 1) {
      const ts = TS0 + s * 1000;
      const theta = (s * speedMps) / radiusM;
      const eastM = radiusM * Math.cos(theta);
      const northM = radiusM * Math.sin(theta);
      const pos = enuToLatLng(eastM, northM);
      proc.processPosition(
        { lat: pos.lat, lng: pos.lng, accuracy: 10, timestampMs: ts, speedMps },
        { isRecording: true, segmentIndex: 0, movingTimeMs: s * 1000, receivedAtMs: ts }
      );
    }

    // Distance error on continuous curved 400m oval must be < 3% (970m..1030m)
    expect(proc.totalDistanceMeters).toBeGreaterThan(970);
    expect(proc.totalDistanceMeters).toBeLessThan(1030);

    const avgKmh = calculateSpeedKmh(proc.totalDistanceMeters, totalDurationSec * 1000);
    expect(avgKmh).not.toBeNull();
    expect(avgKmh as number).toBeGreaterThan(11.5);
    expect(avgKmh as number).toBeLessThan(12.5);
  });

  it('7. Stop-and-go activity without Doppler clears pace promptly on stop and recovers cleanly on resume', () => {
    const proc = new GpsTrackProcessor(getGpsConfigForMode('run'));
    let northM = 0;

    // Run 30s at 3.5 m/s
    for (let s = 0; s <= 30; s += 1) {
      const ts = TS0 + s * 1000;
      northM = s * 3.5;
      const pos = enuToLatLng(0, northM);
      proc.processPosition(
        { lat: pos.lat, lng: pos.lng, accuracy: 8, timestampMs: ts, speedMps: null },
        { isRecording: true, segmentIndex: 0, movingTimeMs: s * 1000, receivedAtMs: ts }
      );
    }
    expect(proc.getCurrentPaceSecPerKm(TS0 + 30000, true)).not.toBeNull();

    // Stop for 10s (traffic light, no Doppler)
    for (let s = 31; s <= 40; s += 1) {
      const ts = TS0 + s * 1000;
      const pos = enuToLatLng(0, northM);
      proc.processPosition(
        { lat: pos.lat, lng: pos.lng, accuracy: 8, timestampMs: ts, speedMps: null },
        { isRecording: true, segmentIndex: 0, movingTimeMs: s * 1000, receivedAtMs: ts }
      );
    }
    expect(proc.getCurrentPaceSecPerKm(TS0 + 35000, true)).toBeNull();

    // Resume running for 15s at 3.5 m/s
    for (let s = 41; s <= 55; s += 1) {
      const ts = TS0 + s * 1000;
      northM += 3.5;
      const pos = enuToLatLng(0, northM);
      proc.processPosition(
        { lat: pos.lat, lng: pos.lng, accuracy: 8, timestampMs: ts, speedMps: null },
        { isRecording: true, segmentIndex: 0, movingTimeMs: s * 1000, receivedAtMs: ts }
      );
    }
    const resumedPace = proc.getCurrentPaceSecPerKm(TS0 + 55000, true);
    expect(resumedPace).not.toBeNull();
    expect(resumedPace as number).toBeGreaterThan(250);
    expect(resumedPace as number).toBeLessThan(330);
  });

  it('8. GPS signal degradation (6m -> 45m -> 80m -> 8m) and 1-fix spike never corrupt maxSpeedKmh', () => {
    const proc = new GpsTrackProcessor(getGpsConfigForMode('run'));
    const speedMps = 3.2; // 11.52 km/h

    for (let s = 0; s <= 25; s += 1) {
      const ts = TS0 + s * 1000;
      const acc = s < 10 ? 6 : s < 15 ? 45 : s < 20 ? 80 : 8;
      // Inject a massive +120m spike on second 12
      const spikeN = s === 12 ? 120 : 0;
      const pos = enuToLatLng(0, s * speedMps + spikeN);
      proc.processPosition(
        { lat: pos.lat, lng: pos.lng, accuracy: acc, timestampMs: ts, speedMps },
        { isRecording: true, segmentIndex: 0, movingTimeMs: s * 1000, receivedAtMs: ts }
      );
    }

    expect(proc.signalState).toBe(GPS_SIGNAL_STATES.LOCKED);
    const maxKmh = proc.getMaxSpeedKmh();
    expect(maxKmh).not.toBeNull();
    // Spike must never inflate maxSpeedKmh above realistic ~13 km/h
    expect(maxKmh as number).toBeLessThan(13.5);
    expect(maxKmh as number).toBeGreaterThan(10.0);
  });

  it('9. Speed, Elapsed Pace, and Stabilized Pace formatters work deterministically', () => {
    expect(calculateElapsedPaceSecPerKm(360000, 1000)).toBeCloseTo(360, 4);
    expect(calculateElapsedPaceSecPerKm(360000, 10)).toBeNull();
    expect(calculateSpeedKmh(1000, 300000)).toBeCloseTo(12.0, 4);
    expect(formatSpeedKmh(11.54)).toBe('11.5');
    expect(formatSpeedKmh(null)).toBe('--');
    expect(formatPaceStabilized(302, 5)).toBe('05:00');
    expect(formatPaceStabilized(303, 5)).toBe('05:05');
    expect(formatPaceStabilized(null, 5)).toBe('--:--');
  });
});
