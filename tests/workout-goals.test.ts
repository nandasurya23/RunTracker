import { describe, expect, it } from 'vitest';
import { AutoPauseDetector } from '@/engines/workout-goals';
import {
  buildRacePaceBand,
  computeLiveRaceDelta,
  estimateRaceFinishMinFrom5k,
} from '@/engines/sportwatch-coach';

describe('AutoPauseDetector', () => {
  it('triggers auto-pause after 7s stopped and auto-resumes on movement when enabled', () => {
    const detector = new AutoPauseDetector();
    const base = {
      enabled: true,
      isRecording: true,
      isPaused: false,
      movingTimeMs: 15000,
      lat: -6.2,
      lng: 106.8,
      accuracy: 8,
    };

    expect(
      detector.evaluatePosition({ ...base, enabled: false, nowMs: 1000, speedMps: 0.1 })
    ).toBeNull();

    expect(detector.evaluatePosition({ ...base, nowMs: 20000, speedMps: 0.1 })).toBeNull();
    expect(detector.evaluatePosition({ ...base, nowMs: 25000, speedMps: 0.1 })).toBeNull();
    expect(detector.evaluatePosition({ ...base, nowMs: 27100, speedMps: 0.1 })).toBe('auto_pause');
    expect(detector.isAutoPaused).toBe(true);

    expect(
      detector.evaluatePosition({
        ...base,
        isRecording: false,
        isPaused: true,
        nowMs: 30000,
        speedMps: 0.3,
      })
    ).toBeNull();

    expect(
      detector.evaluatePosition({
        ...base,
        isRecording: false,
        isPaused: true,
        nowMs: 33000,
        speedMps: 2.2,
      })
    ).toBe('auto_resume');
    expect(detector.isAutoPaused).toBe(false);
  });

  it('never auto-resumes a manual pause', () => {
    const detector = new AutoPauseDetector();
    detector.onManualPause();
    expect(
      detector.evaluatePosition({
        enabled: true,
        isRecording: false,
        isPaused: true,
        movingTimeMs: 60000,
        nowMs: 70000,
        lat: -6.201,
        lng: 106.801,
        accuracy: 8,
        speedMps: 3.0,
      })
    ).toBeNull();
  });

  it('does not false auto-pause on GPS signal loss or tunnel dropout while moving (P0-3)', () => {
    const detector = new AutoPauseDetector();

    // Tunnel while moving: GPS callbacks silent for 8s, motionState still MOVING -> must NOT pause
    expect(
      detector.evaluateTick({
        enabled: true,
        isRecording: true,
        movingTimeMs: 60000,
        nowMs: 100000,
        lastConfirmedMoveMs: 92000,
        lastRawGpsCallbackMs: 92000,
        gpsSignalState: 'GOOD',
        motionState: 'MOVING',
      })
    ).toBeNull();

    // Signal explicitly LOST -> must NOT pause
    expect(
      detector.evaluateTick({
        enabled: true,
        isRecording: true,
        movingTimeMs: 60000,
        nowMs: 100000,
        lastConfirmedMoveMs: 85000,
        lastRawGpsCallbackMs: 85000,
        gpsSignalState: 'LOST',
        motionState: 'STATIONARY',
      })
    ).toBeNull();

    // Signal DEGRADED -> must NOT false auto-pause
    expect(
      detector.evaluateTick({
        enabled: true,
        isRecording: true,
        movingTimeMs: 60000,
        nowMs: 100000,
        lastConfirmedMoveMs: 85000,
        lastRawGpsCallbackMs: 99000,
        gpsSignalState: 'DEGRADED',
        motionState: 'STATIONARY',
      })
    ).toBeNull();

    // Genuine stop under good GPS signal (motionState STATIONARY, callbacks arriving) -> pauses cleanly
    expect(
      detector.evaluateTick({
        enabled: true,
        isRecording: true,
        movingTimeMs: 60000,
        nowMs: 100000,
        lastConfirmedMoveMs: 92000,
        lastRawGpsCallbackMs: 99000,
        gpsSignalState: 'GOOD',
        motionState: 'STATIONARY',
      })
    ).toBe('auto_pause');
  });
});

describe('Race Day Pacing Mode (Pace Band & Live Delta)', () => {
  it('estimates realistic finish minutes from a 5K reference via Riegel formula', () => {
    expect(estimateRaceFinishMinFrom5k(30 * 60, 5)).toBe(30);
    expect(estimateRaceFinishMinFrom5k(30 * 60, 10)).toBe(63);
    const hm = estimateRaceFinishMinFrom5k(25 * 60, 21.1);
    expect(hm).toBeGreaterThanOrEqual(112);
    expect(hm).toBeLessThanOrEqual(118);
  });

  it('builds a per-KM Negative Split pace band whose final clock matches targetFinishMin (including 21.1K)', () => {
    const band10k = buildRacePaceBand(10, 55, 'negative_split');
    expect(band10k).toHaveLength(10);
    expect(band10k[0].targetPaceSecPerKm).toBeGreaterThan(band10k[9].targetPaceSecPerKm);
    expect(band10k[9].cumulativeSec).toBe(55 * 60);

    const bandHm = buildRacePaceBand(21.1, 120, 'negative_split');
    expect(bandHm).toHaveLength(22);
    expect(bandHm[21].kmLabel).toBe('21.1K');
    expect(bandHm[21].segmentKm).toBeCloseTo(0.1, 2);
    expect(bandHm[21].cumulativeSec).toBe(120 * 60);
  });

  it('computes live ahead/behind seconds accurately against target pace band', () => {
    // 10K in 50:00 even (300s/km). At 5.0 km, expected = 1500s (25:00).
    // Runner at 24:45 (1485s) -> -15s ahead.
    const ahead = computeLiveRaceDelta(5000, 1485 * 1000, 10, 50, 'even', 295, 297);
    expect(ahead).not.toBeNull();
    expect(ahead!.deltaSec).toBe(-15);
    expect(ahead!.currentKm).toBe(5);
    expect(ahead!.projectedFinishSec).toBeLessThan(3000);

    // Runner at 25:20 (1520s) -> +20s behind.
    const behind = computeLiveRaceDelta(5000, 1520 * 1000, 10, 50, 'even', 308, 304);
    expect(behind).not.toBeNull();
    expect(behind!.deltaSec).toBe(20);
    expect(behind!.projectedFinishSec).toBeGreaterThan(3000);
  });
});
