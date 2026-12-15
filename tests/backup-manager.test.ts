import { describe, expect, it } from 'vitest';
import { buildBackupJson, parseAndValidateBackupJson } from '@/lib/backup-manager';
import { DEFAULT_HYDRATION_ALERT, normalizeHydrationConfig } from '@/engines/virtual-pacer';
import type { SavedActivityRecord } from '@/engines/workout-manager';

function makeActivity(id: string): SavedActivityRecord {
  return {
    id,
    schemaVersion: 3,
    activityMode: 'run',
    startedAtMs: 1_700_000_000_000,
    finishedAtMs: 1_700_001_800_000,
    savedAtMs: 1_700_001_800_000,
    elapsedTimeMs: 1_800_000,
    movingTimeMs: 1_800_000,
    distanceMeters: 5000,
    averagePaceSecPerKm: 360,
    laps: [],
    segments: [],
    steps: 0,
    stepSource: 'none',
    elevationGainMeters: 42,
    effortRating: 'moderate',
    runWalkConfig: null,
    intervalSplits: [],
    phaseSummary: null,
  };
}

describe('backup-manager', () => {
  it('round-trips valid PACELINE backup JSON', () => {
    const json = buildBackupJson([makeActivity('act-1'), makeActivity('act-2')]);
    const parsed = parseAndValidateBackupJson(json);
    expect(parsed.ok).toBe(true);
    expect(parsed.activities?.length).toBe(2);
    expect(parsed.activities?.[0]?.id).toBe('act-1');
  });

  it('rejects empty, malformed, or non-PACELINE JSON and filters corrupt records', () => {
    expect(parseAndValidateBackupJson('').ok).toBe(false);
    expect(parseAndValidateBackupJson('{broken').ok).toBe(false);
    expect(parseAndValidateBackupJson(JSON.stringify({ app: 'OTHER', activities: [] })).ok).toBe(false);

    const mixed = JSON.stringify({
      app: 'PACELINE',
      schemaVersion: 2,
      activities: [makeActivity('valid-1'), { id: '', distanceMeters: -5 }, null],
    });
    const res = parseAndValidateBackupJson(mixed);
    expect(res.ok).toBe(true);
    expect(res.activities?.length).toBe(1);
    expect(res.activities?.[0]?.id).toBe('valid-1');
  });
});

describe('normalizeHydrationConfig', () => {
  it('clamps intervalMinutes to 5..60 and falls back to defaults', () => {
    expect(normalizeHydrationConfig(undefined)).toEqual(DEFAULT_HYDRATION_ALERT);
    expect(normalizeHydrationConfig({ enabled: true, intervalMinutes: 2 })).toEqual({
      enabled: true,
      intervalMinutes: 5,
    });
    expect(normalizeHydrationConfig({ enabled: true, intervalMinutes: 120 })).toEqual({
      enabled: true,
      intervalMinutes: 60,
    });
    expect(normalizeHydrationConfig({ enabled: true, intervalMinutes: 20 })).toEqual({
      enabled: true,
      intervalMinutes: 20,
    });
  });

  it('exports and restores shoes & customRoutes alongside activities and reports skippedCount (P1-10)', () => {
    const json = buildBackupJson([], {
      shoes: [{ id: 'shoe-1', name: 'Pegasus 41', maxKm: 600, initialKm: 50 }],
      customRoutes: [
        {
          id: 'rt-1',
          name: 'GBK Loop',
          points: [
            { lat: -6.218, lng: 106.802 },
            { lat: -6.22, lng: 106.805 },
          ],
          distanceMeters: 420,
          createdAtMs: 1700000000000,
        },
      ],
      savedWorkouts: [
        {
          id: 'wk-1',
          name: '4x4m Norwegian',
          steps: [
            { phase: 'warmup', durationSec: 300 },
            { phase: 'work', durationSec: 240 },
            { phase: 'recovery', durationSec: 180 },
          ],
          createdAtMs: 1700000000000,
        },
      ],
      preferences: {
        experienceLevel: 'pro',
        reference5kSec: 1500,
        audioEnabled: true,
      },
    });
    const parsed = parseAndValidateBackupJson(json);
    expect(parsed.ok).toBe(true);
    expect(parsed.shoes).toHaveLength(1);
    expect(parsed.shoes?.[0].name).toBe('Pegasus 41');
    expect(parsed.customRoutes).toHaveLength(1);
    expect(parsed.customRoutes?.[0].name).toBe('GBK Loop');
    expect(parsed.savedWorkouts).toHaveLength(1);
    expect(parsed.savedWorkouts?.[0].name).toBe('4x4m Norwegian');
    expect(parsed.preferences?.experienceLevel).toBe('pro');
    expect(parsed.preferences?.reference5kSec).toBe(1500);
    expect(parsed.skippedCount).toBe(0);
  });
});
