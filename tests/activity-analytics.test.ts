import { describe, expect, it } from 'vitest';
import {
  computeActivityCoachingTakeaway,
  computeRecoveryInsight,
  computeTrainingStats,
} from '@/lib/activity-analytics';
import type { SavedActivityRecord } from '@/engines/workout-manager';

function makeActivity(overrides: Partial<SavedActivityRecord>): SavedActivityRecord {
  return {
    id: overrides.id || 'act-1',
    schemaVersion: 2,
    activityMode: overrides.activityMode || 'run',
    startedAtMs: overrides.startedAtMs ?? Date.now(),
    finishedAtMs: overrides.finishedAtMs ?? Date.now(),
    savedAtMs: overrides.savedAtMs ?? Date.now(),
    movingTimeMs: overrides.movingTimeMs ?? 1500000,
    elapsedTimeMs: overrides.elapsedTimeMs ?? 1500000,
    distanceMeters: overrides.distanceMeters ?? 5000,
    averagePaceSecPerKm: overrides.averagePaceSecPerKm ?? 300,
    steps: null,
    stepSource: 'unavailable',
    laps: overrides.laps ?? [],
    effortRating: overrides.effortRating ?? null,
    runWalkConfig: null,
    intervalSplits: [],
    phaseSummary: null,
    segments: [],
  };
}

describe('computeTrainingStats (Weekly Dashboard & Auto PRs)', () => {
  it('computes weekly mileage buckets, streak, and automatic PRs accurately', () => {
    const now = new Date('2026-12-09T12:00:00Z').getTime(); // Wednesday
    const weekMs = 7 * 24 * 60 * 60 * 1000;

    const activities: SavedActivityRecord[] = [
      makeActivity({
        id: 'run-5k',
        startedAtMs: now - 3600000,
        distanceMeters: 5000,
        movingTimeMs: 1450000, // 24:10
        laps: [
          {
            lapNumber: 1,
            targetDistanceMeters: 1000,
            lapDistanceMeters: 1000,
            splitDurationMs: 280000,
            splitPaceSecPerKm: 280,
            cumulativeMovingTimeMs: 280000,
            completedAtMs: now - 3320000,
          },
        ],
      }),
      makeActivity({
        id: 'run-10k',
        startedAtMs: now - weekMs,
        distanceMeters: 10200,
        movingTimeMs: 3180000, // ~51:57 for 10K
      }),
    ];

    const stats = computeTrainingStats(activities, now);
    expect(stats.totalRuns).toBe(2);
    expect(stats.weeklyStreak).toBe(2);
    expect(stats.weeklyBuckets).toHaveLength(6);
    expect(stats.thisWeekDistanceMeters).toBe(5000);
    expect(stats.prs.fastest1k?.valueLabel).toBe('04:40 /km');
    expect(stats.prs.fastest5k?.activityId).toBe('run-5k');
    expect(stats.prs.fastest10k?.activityId).toBe('run-10k');
    expect(stats.prs.longestRun?.valueLabel).toBe('10.20 km');
  });

  it('returns null PRs and 0 streak when history is empty', () => {
    const stats = computeTrainingStats([], Date.now());
    expect(stats.totalRuns).toBe(0);
    expect(stats.weeklyStreak).toBe(0);
    expect(stats.prs.fastest1k).toBeNull();
    expect(stats.prs.fastest5k).toBeNull();
    expect(stats.prs.fastest10k).toBeNull();
    expect(stats.prs.longestRun).toBeNull();
  });

  it('excludes Walk activities from running PRs and uses fastest 5-lap sliding window for 5K PR', () => {
    const now = new Date('2026-12-09T12:00:00Z').getTime();
    const walkAct = makeActivity({
      id: 'walk-10k',
      activityMode: 'walk',
      startedAtMs: now - 10000,
      distanceMeters: 10000,
      movingTimeMs: 4000000,
    });
    // 6 km run: KM 1 slow warmup (6:00), KM 2-6 fast 5K (5x 4:30 = 22:30 = 1350s)
    const lapPaces = [360, 270, 270, 270, 270, 270];
    const run6k = makeActivity({
      id: 'run-6k',
      activityMode: 'run',
      startedAtMs: now - 5000,
      distanceMeters: 6000,
      movingTimeMs: lapPaces.reduce((s, p) => s + p * 1000, 0),
      laps: lapPaces.map((p, idx) => ({
        lapNumber: idx + 1,
        targetDistanceMeters: (idx + 1) * 1000,
        lapDistanceMeters: 1000,
        splitDurationMs: p * 1000,
        splitPaceSecPerKm: p,
        cumulativeMovingTimeMs: (idx + 1) * p * 1000,
        completedAtMs: now - 5000 + (idx + 1) * p * 1000,
      })),
    });

    const stats = computeTrainingStats([walkAct, run6k], now);
    expect(stats.prs.longestRun?.activityId).toBe('run-6k');
    expect(stats.prs.fastest10k).toBeNull();
    expect(stats.prs.fastest5k?.activityId).toBe('run-6k');
    expect(stats.prs.fastest5k?.valueLabel).toBe('22:30');
  });

  it('computes honest RPE & mileage-based recovery insights', () => {
    const now = new Date('2026-12-09T12:00:00Z').getTime();
    const dayMs = 24 * 60 * 60 * 1000;

    // 2 hard sessions in 3 days -> rest recommended
    const hardRuns = [
      makeActivity({ id: 'h1', startedAtMs: now - dayMs, effortRating: 'hard' }),
      makeActivity({ id: 'h2', startedAtMs: now - 2 * dayMs, effortRating: 'hard' }),
    ];
    expect(computeRecoveryInsight(hardRuns, now)?.tone).toBe('rest');

    // Volume spike > 25% over previous week -> caution
    const spikeRuns = [
      makeActivity({ id: 'p1', startedAtMs: now - 10 * dayMs, distanceMeters: 8000, effortRating: 'easy' }),
      makeActivity({ id: 'c1', startedAtMs: now - dayMs, distanceMeters: 12000, effortRating: 'easy' }),
    ];
    expect(computeRecoveryInsight(spikeRuns, now)?.tone).toBe('caution');

    // Balanced easy load -> good
    const balancedRuns = [
      makeActivity({ id: 'e1', startedAtMs: now - 2 * dayMs, distanceMeters: 5000, effortRating: 'easy' }),
      makeActivity({ id: 'e2', startedAtMs: now - 5 * dayMs, distanceMeters: 5000, effortRating: 'moderate' }),
    ];
    expect(computeRecoveryInsight(balancedRuns, now)?.tone).toBe('good');
  });

  it('computes honest post-run coaching takeaways for negative split, steady pace, and fade', () => {
    const neg = computeActivityCoachingTakeaway({
      distanceMeters: 4000,
      movingTimeMs: 1400_000,
      laps: [
        { splitPaceSecPerKm: 360 },
        { splitPaceSecPerKm: 355 },
        { splitPaceSecPerKm: 345 },
        { splitPaceSecPerKm: 340 },
      ],
    });
    expect(neg?.tone).toBe('good');
    expect(neg?.en).toContain('negative split');

    const steady = computeActivityCoachingTakeaway({
      distanceMeters: 3000,
      movingTimeMs: 1050_000,
      laps: [
        { splitPaceSecPerKm: 350 },
        { splitPaceSecPerKm: 352 },
        { splitPaceSecPerKm: 348 },
      ],
    });
    expect(steady?.tone).toBe('good');
    expect(steady?.en).toContain('Rock-steady');

    const fade = computeActivityCoachingTakeaway({
      distanceMeters: 4000,
      movingTimeMs: 1450_000,
      laps: [
        { splitPaceSecPerKm: 330 },
        { splitPaceSecPerKm: 335 },
        { splitPaceSecPerKm: 360 },
        { splitPaceSecPerKm: 375 },
      ],
    });
    expect(fade?.tone).toBe('caution');
  });
});
