import { describe, expect, it } from 'vitest';
import { STORAGE_STATUS, StorageManager, buildGpxXml } from '@/engines/storage-manager';
import { normalizeStoredPreferences } from '@/engines/storage-types';

describe('storage-manager', () => {
  it('generates valid GPX 1.1 XML with track segments and escaped metadata', () => {
    const xml = buildGpxXml({
      id: 'run_test_1',
      activityMode: 'run',
      startedAtMs: Date.UTC(2026, 0, 1, 6, 0, 0),
      distanceMeters: 1200,
      segments: [
        {
          segmentIndex: 0,
          points: [
            { lat: -6.2, lng: 106.8, timestampMs: Date.UTC(2026, 0, 1, 6, 0, 0) },
            { lat: -6.201, lng: 106.801, timestampMs: Date.UTC(2026, 0, 1, 6, 1, 0) },
          ],
        },
      ],
    });

    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('version="1.1"');
    expect(xml).toContain('<trkseg>');
    expect(xml).toContain('<trkpt lat="-6.2000000" lon="106.8000000">');
    expect(xml).toContain('<trkpt lat="-6.2010000" lon="106.8010000">');
    expect(xml).toContain('<time>2026-01-01T06:00:00.000Z</time>');
  });

  it('constructs and initializes gracefully in Node/SSR without IndexedDB', async () => {
    const sm = new StorageManager();
    const status = await sm.init();
    expect(status.available).toBe(false);
    expect(status.status).toBe(STORAGE_STATUS.UNAVAILABLE);
    expect(await sm.listCompletedActivities()).toEqual([]);
  });

  it('saves and discards Co-Pilot (0-point) sessions without missing IndexedDB tx.oncomplete', async () => {
    const sm = new StorageManager();
    const putRecords: unknown[] = [];

    // Mock an IndexedDB transaction that auto-commits synchronously when getAllKeys completes with []
    const mockDb = {
      transaction: () => {
        const tx: Record<string, unknown> = {
          oncomplete: null,
          onerror: null,
          onabort: null,
          objectStore: () => ({
            put: (rec: unknown) => {
              putRecords.push(rec);
            },
            delete: () => {},
            clear: () => {},
            index: () => ({
              getAllKeys: () => {
                const req: Record<string, unknown> = { result: [], onsuccess: null };
                queueMicrotask(() => {
                  (req.onsuccess as (() => void) | null)?.();
                  // Immediately fire tx.oncomplete right after the last request completes (real browser IDB behavior)
                  (tx.oncomplete as (() => void) | null)?.();
                });
                return req;
              },
            }),
          }),
        };
        return tx;
      },
    };

    // Inject mock DB to test transaction completion timing directly
    (sm as unknown as { db: unknown; available: boolean }).db = mockDb;
    (sm as unknown as { db: unknown; available: boolean }).available = true;

    const saveRes = await sm.saveCompletedActivity({
      id: 'copilot_1',
      activityMode: 'run_walk',
      startedAtMs: 1000,
      finishedAtMs: 61000,
      movingTimeMs: 60000,
      elapsedTimeMs: 60000,
      distanceMeters: 0,
      segments: [],
    });
    expect(saveRes.ok).toBe(true);
    expect(putRecords).toHaveLength(1);

    const discardRes = await sm.discardActiveSession('copilot_1');
    expect(discardRes).toBe(true);
  });

  it('reconnects and retries once when IndexedDB throws InvalidStateError on a closed connection', async () => {
    const sm = new StorageManager();
    const putRecords: unknown[] = [];

    const workingDb = {
      transaction: () => {
        const tx: Record<string, unknown> = {
          oncomplete: null,
          onerror: null,
          onabort: null,
          objectStore: () => ({
            put: (rec: unknown) => {
              putRecords.push(rec);
            },
            delete: () => {},
            index: () => ({
              getAllKeys: () => {
                const req: Record<string, unknown> = { result: [], onsuccess: null };
                queueMicrotask(() => {
                  (req.onsuccess as (() => void) | null)?.();
                  (tx.oncomplete as (() => void) | null)?.();
                });
                return req;
              },
            }),
          }),
        };
        return tx;
      },
    };

    const closedDb = {
      transaction: () => {
        const err = new Error('The database connection is closing.');
        err.name = 'InvalidStateError';
        throw err;
      },
    };

    (sm as unknown as { db: unknown; available: boolean }).db = closedDb;
    (sm as unknown as { db: unknown; available: boolean }).available = true;
    sm.init = async () => {
      (sm as unknown as { db: unknown; available: boolean }).db = workingDb;
      (sm as unknown as { db: unknown; available: boolean }).available = true;
      return sm.getStatus();
    };

    const res = await sm.saveCompletedActivity({
      id: 'copilot_reconnect_1',
      activityMode: 'run',
      startedAtMs: 1000,
      finishedAtMs: 31000,
      movingTimeMs: 30000,
      elapsedTimeMs: 30000,
      distanceMeters: 0,
      segments: [],
    });

    expect(res.ok).toBe(true);
    expect(putRecords).toHaveLength(1);
  });

  it('preserves experienceLevel, twsMode, and coachVolume across stored preference normalization', () => {
    expect(normalizeStoredPreferences({ experienceLevel: 'beginner' }).experienceLevel).toBe('beginner');
    expect(normalizeStoredPreferences({ experienceLevel: 'pro' }).experienceLevel).toBe('pro');
    expect(normalizeStoredPreferences(undefined).experienceLevel).toBe('standard');
    expect(normalizeStoredPreferences({ twsMode: 'hands_free', coachVolume: 'boost' }).twsMode).toBe('hands_free');
    expect(normalizeStoredPreferences({ twsMode: 'hands_free', coachVolume: 'boost' }).coachVolume).toBe('boost');
    expect(normalizeStoredPreferences(undefined).twsMode).toBe('with_music');
    expect(normalizeStoredPreferences(undefined).coachVolume).toBe('normal');
  });
});
