import { describe, expect, it } from 'vitest';
import {
  AutoPauseDetector,
  computeGoalProgress,
  evaluateGoalMilestones,
  normalizeWorkoutGoal,
} from '@/engines/workout-goals';

describe('workout-goals engine', () => {
  it('normalizes and clamps workout goals safely', () => {
    expect(normalizeWorkoutGoal(null)).toEqual({
      type: 'none',
      targetDistanceMeters: 5000,
      targetDurationSec: 1800,
    });
    expect(
      normalizeWorkoutGoal({ type: 'distance', targetDistanceMeters: 100 })
    ).toEqual({
      type: 'distance',
      targetDistanceMeters: 500,
      targetDurationSec: 1800,
    });
    expect(
      normalizeWorkoutGoal({ type: 'time', targetDurationSec: 999999 })
    ).toEqual({
      type: 'time',
      targetDistanceMeters: 5000,
      targetDurationSec: 43200,
    });
  });

  it('computes distance and time goal progress accurately', () => {
    const distProgress = computeGoalProgress(
      { type: 'distance', targetDistanceMeters: 5000, targetDurationSec: 1800 },
      2500,
      900000
    );
    expect(distProgress?.progressPct).toBeCloseTo(50, 2);
    expect(distProgress?.halfwayReached).toBe(true);
    expect(distProgress?.goalReached).toBe(false);
    expect(distProgress?.remainingLabel).toBe('2.50 km left');

    const timeProgress = computeGoalProgress(
      { type: 'time', targetDistanceMeters: 5000, targetDurationSec: 1800 },
      4000,
      1800000
    );
    expect(timeProgress?.progressPct).toBe(100);
    expect(timeProgress?.goalReached).toBe(true);
    expect(timeProgress?.remainingLabel).toBe('Goal reached!');
  });

  it('fires halfway and goal-reached milestones at most once', () => {
    const goal = { type: 'distance' as const, targetDistanceMeters: 4000, targetDurationSec: 1800 };
    const flags = { halfwayAnnounced: false, goalReachedAnnounced: false };

    expect(evaluateGoalMilestones(goal, 1000, 300000, flags)).toEqual({
      halfwayTriggered: false,
      reachedTriggered: false,
    });
    expect(evaluateGoalMilestones(goal, 2100, 600000, flags)).toEqual({
      halfwayTriggered: true,
      reachedTriggered: false,
    });
    // Second check past halfway must not re-fire
    expect(evaluateGoalMilestones(goal, 2500, 700000, flags)).toEqual({
      halfwayTriggered: false,
      reachedTriggered: false,
    });
    expect(evaluateGoalMilestones(goal, 4050, 1200000, flags)).toEqual({
      halfwayTriggered: false,
      reachedTriggered: true,
    });
    // Must not re-fire goal reached
    expect(evaluateGoalMilestones(goal, 4500, 1350000, flags)).toEqual({
      halfwayTriggered: false,
      reachedTriggered: false,
    });
  });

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

    // Disabled does nothing
    expect(
      detector.evaluatePosition({ ...base, enabled: false, nowMs: 1000, speedMps: 0.1 })
    ).toBeNull();

    // Start standing still at t=20000
    expect(detector.evaluatePosition({ ...base, nowMs: 20000, speedMps: 0.1 })).toBeNull();
    expect(detector.evaluatePosition({ ...base, nowMs: 25000, speedMps: 0.1 })).toBeNull();
    expect(detector.evaluatePosition({ ...base, nowMs: 27100, speedMps: 0.1 })).toBe('auto_pause');
    expect(detector.isAutoPaused).toBe(true);

    // While auto-paused, slow drift does not resume
    expect(
      detector.evaluatePosition({
        ...base,
        isRecording: false,
        isPaused: true,
        nowMs: 30000,
        speedMps: 0.3,
      })
    ).toBeNull();

    // Moving fast resumes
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
