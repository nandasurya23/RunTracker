import { describe, expect, it } from 'vitest';
import { AutoPauseDetector } from '@/engines/workout-goals';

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
