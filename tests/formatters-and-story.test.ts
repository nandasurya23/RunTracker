import { describe, expect, it } from 'vitest';
import {
  buildRunWalkSummaryText,
  buildStravaCaption,
  formatDistanceKm,
  formatDuration,
  getEffortLabel,
  getModeLabel,
} from '@/lib/formatters';
import { computeShoeMileage, createShoeRecord } from '@/lib/shoe-tracker';
import { buildThirdMetric } from '@/lib/story-templates';
import type { StoryCardData } from '@/lib/story-card';

function baseStoryData(overrides: Partial<StoryCardData> = {}): StoryCardData {
  return {
    activityMode: 'run',
    startedAtMs: 1_700_000_000_000,
    distanceMeters: 5000,
    averagePaceSecPerKm: 330,
    movingTimeMs: 1_650_000,
    laps: [],
    segments: [],
    ...overrides,
  };
}

describe('formatters', () => {
  it('formats durations across sub-hour, hour+, and invalid inputs', () => {
    expect(formatDuration(0)).toBe('00:00');
    expect(formatDuration(65_000)).toBe('01:05');
    expect(formatDuration(3_661_000)).toBe('01:01:01');
    expect(formatDuration(-100)).toBe('00:00');
    expect(formatDuration(null)).toBe('00:00');
  });

  it('formats distances, mode labels, effort labels, and Run-Walk summary cleanly', () => {
    expect(formatDistanceKm(5123)).toBe('5.12');
    expect(formatDistanceKm(undefined)).toBe('0.00');
    expect(getModeLabel('interval')).toBe('INTERVAL');
    expect(getModeLabel('tempo')).toBe('TEMPO');
    expect(getEffortLabel('moderate')).toBe('Moderate');
    expect(
      buildRunWalkSummaryText({
        presetId: 'custom',
        runDurationSec: 120,
        walkDurationSec: 60,
        cooldownDurationSec: 180,
        targetRounds: 5,
        startWith: 'walk',
      })
    ).toBe('Walk first • Run 2m • Walk 1m • Cool Down 3m • 5 Rounds');
  });
});

describe('story-templates buildThirdMetric', () => {
  it('formats BEST KM with /km unit and skips zero elevation gain cleanly', () => {
    expect(buildThirdMetric(baseStoryData({ bestLapPaceSecPerKm: 295 }))).toEqual({
      label: 'BEST KM',
      val: '04:55/km',
    });

    expect(buildThirdMetric(baseStoryData({ elevationGainMeters: 64 }))).toEqual({
      label: 'ELEV GAIN',
      val: '+64 m',
    });

    // Zero elevation gain falls back to MODE instead of showing "+0 m"
    expect(buildThirdMetric(baseStoryData({ elevationGainMeters: 0 }))).toEqual({
      label: 'MODE',
      val: 'RUN',
    });

    expect(buildThirdMetric(baseStoryData({ activityMode: 'walk', steps: 4200 }))).toEqual({
      label: 'STEPS',
      val: '4,200',
    });
  });

  it('builds Strava-ready workout captions and tracks local shoe mileage accurately', () => {
    const shoe = createShoeRecord('Pegasus 41', 600, 500)!;
    const summaries = computeShoeMileage(
      [shoe],
      [
        { shoeId: shoe.id, distanceMeters: 50000 },
        { shoeId: 'other', distanceMeters: 10000 },
      ]
    );
    expect(summaries[0].totalKm).toBe(550);
    expect(summaries[0].pct).toBe(92);
    expect(summaries[0].status).toBe('warn');

    const caption = buildStravaCaption({
      activityMode: 'run',
      distanceMeters: 5000,
      movingTimeMs: 1500000,
      averagePaceSecPerKm: 300,
      bestLapPaceSecPerKm: 285,
      pacingVerdict: 'negative_split',
      effortRating: 'easy',
      shoeName: shoe.name,
    });
    expect(caption).toContain('PACELINE RUN · 5.00 km in 25:00 (05:00/km)');
    expect(caption).toContain('Negative Split');
    expect(caption).toContain('Effort: Easy (Talk Test)');
    expect(caption).toContain('Shoe: Pegasus 41');
  });
});
