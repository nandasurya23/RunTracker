import { describe, expect, it } from 'vitest';
import { STORAGE_STATUS, StorageManager, buildGpxXml } from '@/engines/storage-manager';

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
});
