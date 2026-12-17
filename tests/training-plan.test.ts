import { describe, expect, it } from 'vitest';
import type { SavedActivityRecord } from '@/engines/workout-types';
import {
  computeNextRunRecommendation,
  type UserTrainingPlanConfig,
} from '@/lib/training-plan';

function makeAct(overrides: Partial<SavedActivityRecord>): SavedActivityRecord {
  return {
    id: `act_${Math.random()}`,
    schemaVersion: 2,
    activityMode: 'run',
    startedAtMs: Date.now() - 10_000,
    finishedAtMs: Date.now(),
    savedAtMs: Date.now(),
    movingTimeMs: 1_500_000,
    elapsedTimeMs: 1_500_000,
    distanceMeters: 4000,
    averagePaceSecPerKm: 375,
    steps: null,
    stepSource: 'unavailable',
    laps: [],
    elevationGainMeters: null,
    effortRating: null,
    runWalkConfig: null,
    intervalSplits: [],
    phaseSummary: null,
    segments: [],
    ...overrides,
  };
}

describe('training-plan', () => {
  const now = Date.UTC(2026, 5, 10, 7, 0, 0); // Wednesday

  it('prioritizes recovery when latest run flags pain', () => {
    const painRun = makeAct({
      startedAtMs: now - 12 * 60 * 60 * 1000,
      bodyFeel: 'pain',
    });
    const plan: UserTrainingPlanConfig = { planId: 'build_5k', daysPerWeek: 3, startedAtMs: now };
    const rec = computeNextRunRecommendation([painRun], plan, 'standard', now);
    expect(rec.tone).toBe('rest');
    expect(rec.applyAction?.activityMode).toBe('walk');
  });

  it('recommends an Easy recovery day within 36 hours of a Hard or Interval session', () => {
    const hardRun = makeAct({
      startedAtMs: now - 18 * 60 * 60 * 1000,
      activityMode: 'interval',
      effortRating: 'hard',
    });
    const plan: UserTrainingPlanConfig = { planId: 'build_5k', daysPerWeek: 3, startedAtMs: now };
    const rec = computeNextRunRecommendation([hardRun], plan, 'standard', now);
    expect(rec.tone).toBe('caution');
    expect(rec.applyAction?.activityMode).toBe('run');
  });

  it('advances through build_5k weekly slots and marks weekly goal done', () => {
    const plan: UserTrainingPlanConfig = {
      planId: 'build_5k',
      daysPerWeek: 3,
      startedAtMs: now - 2 * 24 * 60 * 60 * 1000,
    };

    const rec0 = computeNextRunRecommendation([], plan, 'standard', now);
    expect(rec0.applyAction?.activityMode).toBe('run');

    const monRun = makeAct({ startedAtMs: now - 48 * 60 * 60 * 1000, effortRating: 'easy' });
    const rec1 = computeNextRunRecommendation([monRun], plan, 'standard', now);
    expect(rec1.applyAction?.activityMode).toBe('interval');

    const threeRuns = [
      makeAct({ startedAtMs: now - 52 * 60 * 60 * 1000, effortRating: 'easy' }),
      makeAct({ startedAtMs: now - 48 * 60 * 60 * 1000, effortRating: 'easy' }),
      makeAct({ startedAtMs: now - 40 * 60 * 60 * 1000, effortRating: 'easy' }),
    ];
    const recDone = computeNextRunRecommendation(threeRuns, plan, 'standard', now);
    expect(recDone.badgeEn).toBe('Weekly Goal Done');
  });

  it('suggests Run-Walk stage 1 with walk warm-up for beginner users with no history', () => {
    const plan: UserTrainingPlanConfig = { planId: 'none', daysPerWeek: 3, startedAtMs: now };
    const rec = computeNextRunRecommendation([], plan, 'beginner', now);
    expect(rec.applyAction?.activityMode).toBe('run_walk');
    expect(rec.applyAction?.runWalkConfig?.presetId).toBe('1_1');
    expect(rec.applyAction?.runWalkConfig?.startWith).toBe('walk');
  });

  it('excludes walks from weekly run slots and preserves 36h hard-session guardrail after a walk', () => {
    const plan: UserTrainingPlanConfig = {
      planId: 'build_5k',
      daysPerWeek: 3,
      startedAtMs: now - 2 * 24 * 60 * 60 * 1000,
    };
    const walkOnly = makeAct({
      activityMode: 'walk',
      startedAtMs: now - 48 * 60 * 60 * 1000,
      movingTimeMs: 1200_000,
    });
    // Walk alone should not advance slot 0 (Easy Run) to slot 1 (Interval)
    expect(computeNextRunRecommendation([walkOnly], plan, 'standard', now).applyAction?.activityMode).toBe('run');

    // A walk logged after a hard interval within 36h must not bypass recovery caution
    const hardMorning = makeAct({
      activityMode: 'interval',
      effortRating: 'hard',
      startedAtMs: now - 18 * 60 * 60 * 1000,
    });
    const eveningWalk = makeAct({
      activityMode: 'walk',
      effortRating: 'easy',
      startedAtMs: now - 6 * 60 * 60 * 1000,
    });
    const rec = computeNextRunRecommendation([hardMorning, eveningWalk], plan, 'standard', now);
    expect(rec.tone).toBe('caution');
  });

  it('applies 4th-week Deload in build_5k by swapping intervals for Easy Run', () => {
    const week4Start = now - 23 * 24 * 60 * 60 * 1000; // Week 4
    const plan: UserTrainingPlanConfig = {
      planId: 'build_5k',
      daysPerWeek: 3,
      startedAtMs: week4Start,
    };
    const monRun = makeAct({ startedAtMs: now - 48 * 60 * 60 * 1000, effortRating: 'easy' });
    const rec = computeNextRunRecommendation([monRun], plan, 'standard', now);
    expect(rec.badgeEn).toContain('Deload');
    expect(rec.applyAction?.activityMode).toBe('run');
  });

  it('supports Half Marathon 21K 12-week plan with Taper Week 11 and Race Week 12', () => {
    const dayMs = 24 * 60 * 60 * 1000;
    const planTaper: UserTrainingPlanConfig = {
      planId: 'build_21k',
      daysPerWeek: 3,
      startedAtMs: now - 72 * dayMs, // Week 11 (Taper)
    };
    const twoEasyRuns = [
      makeAct({ id: 'hm1', startedAtMs: now - 24 * 60 * 60 * 1000, effortRating: 'easy' }),
      makeAct({ id: 'hm2', startedAtMs: now - 2 * 60 * 60 * 1000, effortRating: 'easy' }),
    ];
    const taperLong = computeNextRunRecommendation(twoEasyRuns, planTaper, 'pro', now);
    expect(taperLong.badgeEn).toContain('Taper');
    expect(taperLong.applyAction?.goalConfig?.targetDistanceMeters).toBe(12_000);

    const planRace: UserTrainingPlanConfig = {
      planId: 'build_21k',
      daysPerWeek: 3,
      startedAtMs: now - 79 * dayMs, // Week 12 (Race Week)
    };
    const raceDay = computeNextRunRecommendation(twoEasyRuns, planRace, 'pro', now);
    expect(raceDay.badgeEn).toContain('Race Day');
    expect(raceDay.applyAction?.goalConfig?.targetDistanceMeters).toBe(21_100);
  });
});
