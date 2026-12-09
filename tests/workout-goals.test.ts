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
});
