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
    bodyFeel: overrides.bodyFeel ?? null,
    runContext: overrides.runContext ?? 'normal',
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
    expect(steady?.en).toContain('Very steady');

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

    // Hilly run should not scold late fade as a pacing mistake
    const hillyFade = computeActivityCoachingTakeaway({
      activityMode: 'run',
      distanceMeters: 4000,
      movingTimeMs: 1450_000,
      elevationGainMeters: 95,
      laps: [
        { splitPaceSecPerKm: 330 },
        { splitPaceSecPerKm: 335 },
        { splitPaceSecPerKm: 360 },
        { splitPaceSecPerKm: 375 },
      ],
    });
    expect(hillyFade?.tone).toBe('good');
    expect(hillyFade?.en).toContain('hilly');

    // Interval mode evaluates work reps, not 1 KM splits
    const intervalSharp = computeActivityCoachingTakeaway({
      activityMode: 'interval',
      distanceMeters: 4000,
      movingTimeMs: 1500_000,
      laps: [
        { splitPaceSecPerKm: 300 },
        { splitPaceSecPerKm: 340 },
        { splitPaceSecPerKm: 410 },
      ],
      intervalSplits: [
        { phase: 'work', paceSecPerKm: 250 },
        { phase: 'recovery', paceSecPerKm: 420 },
        { phase: 'work', paceSecPerKm: 255 },
        { phase: 'work', paceSecPerKm: 252 },
      ],
    });
    expect(intervalSharp?.tone).toBe('good');
    expect(intervalSharp?.en).toContain('interval');
  });

  it('excludes walks from volume spikes, flags grey-zone moderate mix, and catches unrated quality load', () => {
    const now = new Date('2026-12-09T12:00:00Z').getTime();
    const dayMs = 24 * 60 * 60 * 1000;

    // Walks should not trigger a running volume spike
    const walkHeavy = [
      makeActivity({ id: 'r-prev', activityMode: 'run', startedAtMs: now - 10 * dayMs, distanceMeters: 6000, effortRating: 'easy' }),
      makeActivity({ id: 'r-cur', activityMode: 'run', startedAtMs: now - 2 * dayMs, distanceMeters: 6000, effortRating: 'easy' }),
      makeActivity({ id: 'w-cur', activityMode: 'walk', startedAtMs: now - dayMs, distanceMeters: 15000, effortRating: 'easy' }),
    ];
    expect(computeRecoveryInsight(walkHeavy, now)?.tone).toBe('good');

    // 3 Moderate runs in 14d with steady volume -> grey zone caution
    const greyZone = [
      makeActivity({ id: 'm1', startedAtMs: now - 2 * dayMs, distanceMeters: 4000, effortRating: 'moderate' }),
      makeActivity({ id: 'm2', startedAtMs: now - 5 * dayMs, distanceMeters: 4000, effortRating: 'moderate' }),
      makeActivity({ id: 'm3', startedAtMs: now - 9 * dayMs, distanceMeters: 8000, effortRating: 'moderate' }),
    ];
    const gz = computeRecoveryInsight(greyZone, now);
    expect(gz?.tone).toBe('caution');
    expect(gz?.titleEn).toContain('Grey Zone');

    // 2 unrated Interval/Tempo sessions in 3 days -> rest recommended
    const unratedQuality = [
      makeActivity({ id: 'q1', activityMode: 'interval', startedAtMs: now - dayMs, effortRating: null }),
      makeActivity({ id: 'q2', activityMode: 'tempo', startedAtMs: now - 2 * dayMs, effortRating: null }),
    ];
    expect(computeRecoveryInsight(unratedQuality, now)?.tone).toBe('rest');

    // No runs in 14 days -> return-to-run message instead of "Training Load Balanced"
    const detrained = [
      makeActivity({ id: 'old1', startedAtMs: now - 20 * dayMs, effortRating: 'easy' }),
    ];
    expect(computeRecoveryInsight(detrained, now)?.titleEn).toBe('Ready to Ease Back In');

    // Pain / discomfort in last 3 days -> rest advised
    const painRun = [
      makeActivity({ id: 'pain1', startedAtMs: now - dayMs, effortRating: 'easy', bodyFeel: 'pain' }),
    ];
    expect(computeRecoveryInsight(painRun, now)?.tone).toBe('rest');
    expect(computeRecoveryInsight(painRun, now)?.titleEn).toContain('Discomfort');

    // Hot context + late fade -> supportive adjustment takeaway
    const hotFade = computeActivityCoachingTakeaway({
      activityMode: 'run',
      distanceMeters: 4000,
      movingTimeMs: 1450_000,
      runContext: 'hot',
      laps: [
        { splitPaceSecPerKm: 330 },
        { splitPaceSecPerKm: 335 },
        { splitPaceSecPerKm: 360 },
        { splitPaceSecPerKm: 375 },
      ],
    });
    expect(hotFade?.tone).toBe('good');
    expect(hotFade?.en).toContain('hot/humid');

    // Pain bodyFeel overrides pace takeaway with safety advice
    const painTakeaway = computeActivityCoachingTakeaway({
      activityMode: 'run',
      distanceMeters: 4000,
      movingTimeMs: 1400_000,
      bodyFeel: 'pain',
      laps: [
        { splitPaceSecPerKm: 360 },
        { splitPaceSecPerKm: 355 },
        { splitPaceSecPerKm: 345 },
      ],
    });
    expect(painTakeaway?.tone).toBe('caution');
    expect(painTakeaway?.en).toContain('discomfort');
  });
});
