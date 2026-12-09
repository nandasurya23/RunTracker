import { describe, expect, it } from 'vitest';
import { computeTrainingStats } from '@/lib/activity-analytics';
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
    effortRating: null,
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
});
