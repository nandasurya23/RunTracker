import { describe, expect, it } from 'vitest';
import { buildTcxXml } from '@/engines/tcx-exporter';

describe('tcx-exporter', () => {
  it('exports valid TCX v2 XML with multiple auto-laps and trackpoints', () => {
    const start = Date.UTC(2026, 0, 1, 6, 0, 0);
    const xml = buildTcxXml({
      id: 'run_tcx_1',
      activityMode: 'run',
      startedAtMs: start,
      movingTimeMs: 630_000,
      distanceMeters: 2100,
      laps: [
        { lapNumber: 1, splitDurationMs: 300_000, lapDistanceMeters: 1000 },
        { lapNumber: 2, splitDurationMs: 300_000, lapDistanceMeters: 1000 },
      ],
      segments: [
        {
          segmentIndex: 0,
          points: [
            { lat: -6.2, lng: 106.8, altitudeMeters: 12.4, timestampMs: start + 1000, cumulativeDistanceMeters: 10 },
            { lat: -6.205, lng: 106.8, altitudeMeters: 13.0, timestampMs: start + 350_000, cumulativeDistanceMeters: 1200 },
          ],
        },
      ],
    });

    expect(xml).toContain('TrainingCenterDatabase');
    expect(xml).toContain('xsi:schemaLocation=');
    expect(xml).toContain('<Activity Sport="Running">');
    // Strict Device_t XSD compliance required by COROS & Garmin Connect
    expect(xml).toContain('<UnitId>0</UnitId>');
    expect(xml).toContain('<ProductID>0</ProductID>');
    expect(xml).toContain('<VersionMajor>4</VersionMajor>');
    expect(xml).toContain('<Author xsi:type="Application_t">');
    // Clean ISO-8601 UTC timestamps without fractional milliseconds
    expect(xml).toContain('<Id>2026-01-01T06:00:00Z</Id>');
    expect(xml).not.toMatch(/\.\d{3}Z/);
    // 2 full laps + 1 trailing partial lap (100m)
    expect((xml.match(/<Lap StartTime=/g) || []).length).toBe(3);
    expect(xml).toContain('<AltitudeMeters>12.4</AltitudeMeters>');
    expect(xml).toContain('<DistanceMeters>1200.0</DistanceMeters>');
  });

  it('exports structured interval splits with Active and Resting intensities', () => {
    const start = Date.UTC(2026, 0, 1, 6, 0, 0);
    const xml = buildTcxXml({
      id: 'int_tcx_1',
      activityMode: 'interval',
      startedAtMs: start,
      movingTimeMs: 180_000,
      distanceMeters: 600,
      intervalSplits: [
        { phase: 'work', durationMs: 120_000, distanceMeters: 400 },
        { phase: 'recovery', durationMs: 60_000, distanceMeters: 200 },
      ],
      segments: [],
    });

    expect((xml.match(/<Lap StartTime=/g) || []).length).toBe(2);
    expect(xml).toContain('<Intensity>Active</Intensity>');
    expect(xml).toContain('<Intensity>Resting</Intensity>');
  });

  it('exports valid TCX for Co-Pilot 0-point sessions', () => {
    const start = Date.UTC(2026, 0, 1, 6, 0, 0);
    const xml = buildTcxXml({
      id: 'copilot_tcx_1',
      activityMode: 'run',
      startedAtMs: start,
      movingTimeMs: 1_200_000,
      distanceMeters: 0,
      segments: [],
    });

    expect((xml.match(/<Lap StartTime=/g) || []).length).toBe(1);
    expect(xml).toContain('<TotalTimeSeconds>1200.0</TotalTimeSeconds>');
  });
});
