import { describe, expect, it } from 'vitest';
import {
  ACCURACY_LEVELS,
  DEFAULT_GPS_CONFIG,
  GpsKalmanFilter,
  GpsTrackProcessor,
  GpsWatcher,
  calculateAdaptiveMinDisplacement,
  calculateAveragePaceSecPerKm,
  calculateHaversineMeters,
  classifyAccuracy,
  computeInterpolatedLaps,
  getGpsConfigForMode,
  isValidRawPosition,
  type LapSplit,
  type TrackPoint,
} from '@/engines/gps-engine';

const BASE_LAT = -6.2;
const BASE_LNG = 106.8;
const M_PER_DEG = 111320;
const COS_BASE_LAT = Math.cos((BASE_LAT * Math.PI) / 180);
const TS0 = 100000;

function runLinearScenario(opts: {
  mode: 'walk' | 'run';
  speedMps: number;
  durationSec: number;
  accuracy: number;
}) {
  const processor = new GpsTrackProcessor(getGpsConfigForMode(opts.mode));
  let paceShown = 0;
  let firstPaceSec: number | null = null;
  let acceptedMoving = 0;

  for (let s = 0; s <= opts.durationSec; s += 1) {
    const ts = TS0 + s * 1000;
    const lat = BASE_LAT + (s * opts.speedMps) / M_PER_DEG;
    const res = processor.processPosition(
      {
        lat,
        lng: BASE_LNG,
        accuracy: opts.accuracy,
        timestampMs: ts,
        speedMps: null,
      },
      {
        isRecording: true,
        segmentIndex: 0,
        movingTimeMs: s * 1000,
        receivedAtMs: ts,
      }
    );

    if (res.accepted && !res.isAnchor) {
      acceptedMoving += 1;
    }

    const pace = processor.getCurrentPaceSecPerKm(ts, true);
    if (pace !== null) {
      paceShown += 1;
      if (firstPaceSec === null) {
        firstPaceSec = s;
      }
    }
  }

  return {
    processor,
    stats: processor.getDebugStats(),
    distM: processor.totalDistanceMeters,
    paceShown,
    firstPaceSec,
    acceptedMoving,
  };
}

describe('gps-engine calibrated scenarios', () => {
  it('Walk 1.0 m/s (30s, acc=18m): outlier === 0, distM >= 23, paceShown > 15', () => {
    const res = runLinearScenario({
      mode: 'walk',
      speedMps: 1.0,
      durationSec: 30,
      accuracy: 18,
    });

    expect(res.stats.filterReasons.outlier).toBe(0);
    expect(res.distM).toBeGreaterThanOrEqual(23);
    expect(res.paceShown).toBeGreaterThan(15);
  });

  it('Walk 1.3 m/s (30s, acc=25m): outlier === 0, distM >= 30, firstPaceSec <= 10', () => {
    const res = runLinearScenario({
      mode: 'walk',
      speedMps: 1.3,
      durationSec: 30,
      accuracy: 25,
    });

    expect(res.stats.filterReasons.outlier).toBe(0);
    expect(res.distM).toBeGreaterThanOrEqual(30);
    expect(res.firstPaceSec).not.toBeNull();
    expect(res.firstPaceSec as number).toBeLessThanOrEqual(10);
  });

  it('Run 2.5 m/s (30s, acc=25m): outlier === 0, distM >= 65, firstPaceSec <= 6', () => {
    const res = runLinearScenario({
      mode: 'run',
      speedMps: 2.5,
      durationSec: 30,
      accuracy: 25,
    });

    expect(res.stats.filterReasons.outlier).toBe(0);
    expect(res.distM).toBeGreaterThanOrEqual(65);
    expect(res.firstPaceSec).not.toBeNull();
    expect(res.firstPaceSec as number).toBeLessThanOrEqual(6);
  });

  it('Run 3.0 m/s (30s, acc=15m): outlier === 0, distM >= 80, firstPaceSec <= 5', () => {
    const res = runLinearScenario({
      mode: 'run',
      speedMps: 3.0,
      durationSec: 30,
      accuracy: 15,
    });

    expect(res.stats.filterReasons.outlier).toBe(0);
    expect(res.distM).toBeGreaterThanOrEqual(80);
    expect(res.firstPaceSec).not.toBeNull();
    expect(res.firstPaceSec as number).toBeLessThanOrEqual(5);
  });

  it('ZigZag Run 3.0 m/s ±3.5m (acc=16m): maxLatDev < 2.2m skipping first 3 accepted pts', () => {
    const processor = new GpsTrackProcessor(getGpsConfigForMode('run'));
    const acceptedPoints: TrackPoint[] = [];

    for (let s = 0; s <= 30; s += 1) {
      const ts = TS0 + s * 1000;
      const lat = BASE_LAT + (s * 3.0) / M_PER_DEG;
      const lateralMeters = s === 0 ? 0 : (s % 2 === 0 ? 1 : -1) * 3.5;
      const lng = BASE_LNG + lateralMeters / (M_PER_DEG * COS_BASE_LAT);

      const res = processor.processPosition(
        {
          lat,
          lng,
          accuracy: 16,
          timestampMs: ts,
          speedMps: null,
        },
        {
          isRecording: true,
          segmentIndex: 0,
          movingTimeMs: s * 1000,
          receivedAtMs: ts,
        }
      );

      if (res.accepted && res.point) {
        acceptedPoints.push(res.point);
      }
    }

    expect(acceptedPoints.length).toBeGreaterThan(10);
    const maxLatDev = acceptedPoints.slice(3).reduce((maxDev, pt) => {
      const devM = Math.abs((pt.lng - BASE_LNG) * M_PER_DEG * COS_BASE_LAT);
      return Math.max(maxDev, devM);
    }, 0);

    expect(maxLatDev).toBeLessThan(2.2);
  });

  it('90° L-Turn 3.0 m/s (15s N + 15s E, acc=12m): cornerErr < 3.0m, distM in 84.6..95.4', () => {
    const processor = new GpsTrackProcessor(getGpsConfigForMode('run'));
    const cornerLat = BASE_LAT + (15 * 3.0) / M_PER_DEG;
    const cornerLng = BASE_LNG;
    let minCornerErr = Number.POSITIVE_INFINITY;

    for (let s = 0; s <= 30; s += 1) {
      const ts = TS0 + s * 1000;
      const lat = s <= 15 ? BASE_LAT + (s * 3.0) / M_PER_DEG : cornerLat;
      const lng =
        s <= 15 ? BASE_LNG : cornerLng + ((s - 15) * 3.0) / (M_PER_DEG * COS_BASE_LAT);

      const res = processor.processPosition(
        {
          lat,
          lng,
          accuracy: 12,
          timestampMs: ts,
          speedMps: null,
        },
        {
          isRecording: true,
          segmentIndex: 0,
          movingTimeMs: s * 1000,
          receivedAtMs: ts,
        }
      );

      if (res.accepted && res.point) {
        const err = calculateHaversineMeters(
          res.point.lat,
          res.point.lng,
          cornerLat,
          cornerLng
        );
        if (err < minCornerErr) {
          minCornerErr = err;
        }
      }
    }

    expect(minCornerErr).toBeLessThan(3.0);
    expect(processor.totalDistanceMeters).toBeGreaterThanOrEqual(84.6);
    expect(processor.totalDistanceMeters).toBeLessThanOrEqual(95.4);
  });

  it('Stationary ±1.0m jitter (acc=12m): 0 accepted moving points, distM === 0, paceShown === 0', () => {
    const processor = new GpsTrackProcessor(getGpsConfigForMode('run'));
    let acceptedMoving = 0;
    let paceShown = 0;

    for (let s = 0; s <= 30; s += 1) {
      const ts = TS0 + s * 1000;
      const jitterLat = (s % 2 === 0 ? 1.0 : -1.0) / M_PER_DEG;
      const jitterLng = (s % 3 === 0 ? 0.5 : -0.5) / (M_PER_DEG * COS_BASE_LAT);

      const res = processor.processPosition(
        {
          lat: BASE_LAT + (s === 0 ? 0 : jitterLat),
          lng: BASE_LNG + (s === 0 ? 0 : jitterLng),
          accuracy: 12,
          timestampMs: ts,
          speedMps: null,
        },
        {
          isRecording: true,
          segmentIndex: 0,
          movingTimeMs: s * 1000,
          receivedAtMs: ts,
        }
      );

      if (res.accepted && !res.isAnchor) {
        acceptedMoving += 1;
      }
      if (processor.getCurrentPaceSecPerKm(ts, true) !== null) {
        paceShown += 1;
      }
    }

    expect(acceptedMoving).toBe(0);
    expect(processor.totalDistanceMeters).toBe(0);
    expect(paceShown).toBe(0);
  });
});

describe('gps-engine interpolated 1 KM auto laps and helpers', () => {
  it('computes linearly interpolated 1 KM auto laps without rounding drift', () => {
    const existingLaps: LapSplit[] = [];
    const lap1 = computeInterpolatedLaps({
      prevDistMeters: 990,
      newDistMeters: 1010,
      prevMovingMs: 297000,
      newMovingMs: 303000,
      prevTimestampMs: TS0 + 297000,
      newTimestampMs: TS0 + 303000,
      existingLaps,
      lastLapBoundaryMovingMs: 0,
    });

    expect(lap1.newLaps).toHaveLength(1);
    expect(lap1.newLaps[0].lapNumber).toBe(1);
    expect(lap1.newLaps[0].targetDistanceMeters).toBe(1000);
    expect(lap1.newLaps[0].cumulativeMovingTimeMs).toBeCloseTo(300000, 5);
    expect(lap1.newLaps[0].splitDurationMs).toBeCloseTo(300000, 5);
    expect(lap1.newLaps[0].splitPaceSecPerKm).toBeCloseTo(300, 5);
    expect(lap1.newLaps[0].completedAtMs).toBeCloseTo(TS0 + 300000, 5);
    expect(lap1.updatedBoundaryMovingMs).toBeCloseTo(300000, 5);

    const lap2 = computeInterpolatedLaps({
      prevDistMeters: 1995,
      newDistMeters: 2015,
      prevMovingMs: 608500,
      newMovingMs: 614500,
      prevTimestampMs: TS0 + 608500,
      newTimestampMs: TS0 + 614500,
      existingLaps: lap1.newLaps,
      lastLapBoundaryMovingMs: lap1.updatedBoundaryMovingMs,
    });

    expect(lap2.newLaps).toHaveLength(1);
    expect(lap2.newLaps[0].lapNumber).toBe(2);
    expect(lap2.newLaps[0].cumulativeMovingTimeMs).toBeCloseTo(610000, 5);
    expect(lap2.newLaps[0].splitDurationMs).toBeCloseTo(310000, 5);
    expect(lap2.newLaps[0].splitPaceSecPerKm).toBeCloseTo(310, 5);
  });

  it('triggers 1 KM auto lap through GpsTrackProcessor during a continuous run', () => {
    const processor = new GpsTrackProcessor(DEFAULT_GPS_CONFIG);
    const laps: LapSplit[] = [];
    let lastBoundaryMs = 0;

    for (let s = 0; s <= 350; s += 1) {
      const ts = TS0 + s * 1000;
      const lat = BASE_LAT + (s * 3.0) / M_PER_DEG;
      const res = processor.processPosition(
        {
          lat,
          lng: BASE_LNG,
          accuracy: 10,
          timestampMs: ts,
          speedMps: null,
        },
        {
          isRecording: true,
          segmentIndex: 0,
          movingTimeMs: s * 1000,
          receivedAtMs: ts,
          existingLaps: laps,
          lastLapBoundaryMovingMs: lastBoundaryMs,
        }
      );

      if (res.newLaps && res.newLaps.length > 0) {
        laps.push(...res.newLaps);
        lastBoundaryMs = res.updatedBoundaryMovingMs ?? lastBoundaryMs;
      }
    }

    expect(laps.length).toBe(1);
    expect(laps[0].lapNumber).toBe(1);
    expect(laps[0].splitPaceSecPerKm).toBeGreaterThan(325);
    expect(laps[0].splitPaceSecPerKm).toBeLessThan(345);
  });

  it('validates helpers, accuracy classification, Kalman filter, and SSR-safe GpsWatcher', () => {
    expect(isValidRawPosition({ lat: -6.2, lng: 106.8, accuracy: 10, timestampMs: TS0 })).toBe(
      true
    );
    expect(isValidRawPosition({ lat: 95, lng: 106.8, accuracy: 10, timestampMs: TS0 })).toBe(false);
    expect(classifyAccuracy(8)).toBe(ACCURACY_LEVELS.GOOD);
    expect(classifyAccuracy(20)).toBe(ACCURACY_LEVELS.FAIR);
    expect(classifyAccuracy(30)).toBe(ACCURACY_LEVELS.POOR);
    expect(classifyAccuracy(45)).toBe(ACCURACY_LEVELS.UNAVAILABLE);
    expect(calculateAdaptiveMinDisplacement(10)).toBe(2.0);
    expect(calculateAdaptiveMinDisplacement(20)).toBeCloseTo(3.6, 5);
    expect(calculateAveragePaceSecPerKm(60000, 10)).toBeNull();
    expect(calculateAveragePaceSecPerKm(300000, 1000)).toBeCloseTo(300, 5);

    const kf = new GpsKalmanFilter();
    kf.seed(BASE_LAT, BASE_LNG, 10, TS0);
    const preview = kf.preview(BASE_LAT + 0.0001, BASE_LNG, 10, TS0 + 1000);
    expect(preview.lat).toBeGreaterThan(BASE_LAT);
    kf.commit(preview);
    expect(kf.lat).toBe(preview.lat);

    const watcher = new GpsWatcher();
    expect(watcher.isWatching()).toBe(false);
    expect(typeof watcher.isSupported()).toBe('boolean');
  });

  it('locks onto real-time Run pace quickly even after standing still 7s at START', () => {
    const processor = new GpsTrackProcessor(getGpsConfigForMode('run'));
    // Stand still for 7 seconds after START
    for (let s = 0; s <= 7; s += 1) {
      processor.processPosition(
        { lat: BASE_LAT, lng: BASE_LNG, accuracy: 12, timestampMs: TS0 + s * 1000, speedMps: null },
        { isRecording: true, segmentIndex: 0, movingTimeMs: s * 1000, receivedAtMs: TS0 + s * 1000 }
      );
    }
    // Start jogging at 2.5 m/s for 6 seconds
    let firstPaceAfterMove: number | null = null;
    for (let m = 1; m <= 6; m += 1) {
      const s = 7 + m;
      const ts = TS0 + s * 1000;
      processor.processPosition(
        {
          lat: BASE_LAT + (m * 2.5) / M_PER_DEG,
          lng: BASE_LNG,
          accuracy: 12,
          timestampMs: ts,
          speedMps: null,
        },
        { isRecording: true, segmentIndex: 0, movingTimeMs: s * 1000, receivedAtMs: ts }
      );
      const pace = processor.getCurrentPaceSecPerKm(ts, true);
      if (pace !== null && firstPaceAfterMove === null) {
        firstPaceAfterMove = m;
      }
    }
    expect(firstPaceAfterMove).not.toBeNull();
    expect(firstPaceAfterMove as number).toBeLessThanOrEqual(4);
  });

  it('rejects single-point teleport spikes but breaks outlier deadlock on 3 consistent fixes', () => {
    const processor = new GpsTrackProcessor(getGpsConfigForMode('run'));
    processor.processPosition(
      { lat: BASE_LAT, lng: BASE_LNG, accuracy: 10, timestampMs: TS0, speedMps: null },
      { isRecording: true, segmentIndex: 0, movingTimeMs: 0, receivedAtMs: TS0 }
    );
    // 1 isolated 100m teleport spike in 1s must be rejected
    const spike = processor.processPosition(
      { lat: BASE_LAT + 100 / M_PER_DEG, lng: BASE_LNG, accuracy: 10, timestampMs: TS0 + 1000 },
      { isRecording: true, segmentIndex: 0, movingTimeMs: 1000, receivedAtMs: TS0 + 1000 }
    );
    expect(spike.accepted).toBe(false);
    expect(spike.reason).toBe('outlier');

    // 3 consecutive consistent fixes moving at 13 m/s break deadlock on the 3rd fix
    let recovered = false;
    for (let i = 1; i <= 3; i += 1) {
      const ts = TS0 + (1 + i) * 1000;
      const res = processor.processPosition(
        { lat: BASE_LAT + (i * 13) / M_PER_DEG, lng: BASE_LNG, accuracy: 10, timestampMs: ts },
        { isRecording: true, segmentIndex: 0, movingTimeMs: (1 + i) * 1000, receivedAtMs: ts }
      );
      if (res.accepted) recovered = true;
    }
    expect(recovered).toBe(true);
  });

  it('drops current pace promptly when runner slows from 4.0 m/s to 2.0 m/s', () => {
    const processor = new GpsTrackProcessor(getGpsConfigForMode('run'));
    let distLat = BASE_LAT;
    let t = 0;
    // Run fast at 4.0 m/s (pace ~250s/km = 4:10/km) for 10s
    for (let s = 0; s <= 10; s += 1) {
      t = s;
      if (s > 0) distLat += 4.0 / M_PER_DEG;
      processor.processPosition(
        { lat: distLat, lng: BASE_LNG, accuracy: 8, timestampMs: TS0 + t * 1000, speedMps: 4.0 },
        { isRecording: true, segmentIndex: 0, movingTimeMs: t * 1000, receivedAtMs: TS0 + t * 1000 }
      );
    }
    const fastPace = processor.getCurrentPaceSecPerKm(TS0 + t * 1000, true) ?? 0;
    expect(fastPace).toBeGreaterThan(220);
    expect(fastPace).toBeLessThan(285);

    // Slow down to 2.0 m/s (pace ~500s/km = 8:20/km) for 5s
    for (let s = 1; s <= 5; s += 1) {
      t += 1;
      distLat += 2.0 / M_PER_DEG;
      processor.processPosition(
        { lat: distLat, lng: BASE_LNG, accuracy: 8, timestampMs: TS0 + t * 1000, speedMps: 2.0 },
        { isRecording: true, segmentIndex: 0, movingTimeMs: t * 1000, receivedAtMs: TS0 + t * 1000 }
      );
    }
    const slowedPace = processor.getCurrentPaceSecPerKm(TS0 + t * 1000, true) ?? 0;
    // Pace must have slowed substantially (above 400s/km = 6:40/km) within just 5s
    expect(slowedPace).toBeGreaterThan(400);
  });
});
