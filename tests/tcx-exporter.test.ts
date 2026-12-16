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
    // Clean ISO-8601 UTC timestamps without fractional milliseconds, aligned with first trackpoint
    expect(xml).toContain('<Id>2026-01-01T06:00:01Z</Id>');
    expect(xml).toContain('<Lap StartTime="2026-01-01T06:00:01Z">');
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

  it('preserves pause-separated segments as distinct <Track> blocks with strictly monotonic timestamps', () => {
    const start = Date.UTC(2026, 0, 1, 6, 0, 0);
    const xml = buildTcxXml({
      id: 'pause_tcx_1',
      activityMode: 'run',
      startedAtMs: start,
      movingTimeMs: 400_000,
      distanceMeters: 1200,
      segments: [
        {
          segmentIndex: 0,
          points: [
            { lat: -6.2, lng: 106.8, timestampMs: start, cumulativeDistanceMeters: 0 },
            { lat: -6.202, lng: 106.8, timestampMs: start + 100_000, cumulativeDistanceMeters: 222 },
          ],
        },
        {
          segmentIndex: 1,
          points: [
            // 5-minute pause gap
            { lat: -6.202, lng: 106.8, timestampMs: start + 400_000, cumulativeDistanceMeters: 222 },
            { lat: -6.205, lng: 106.8, timestampMs: start + 500_000, cumulativeDistanceMeters: 555 },
          ],
        },
      ],
    });

    // Two distinct <Track> blocks for the two pause-separated segments
    expect((xml.match(/<Track>/g) || []).length).toBe(2);

    // Strictly monotonic <Time> across all trackpoints
    const times = Array.from(xml.matchAll(/<Time>([^<]+)<\/Time>/g)).map((m) => Date.parse(m[1]));
    expect(times.length).toBe(4);
    for (let i = 1; i < times.length; i += 1) {
      expect(times[i]).toBeGreaterThan(times[i - 1]);
    }
  });

  it('re-zeros distance from 0.0 and aligns <Id> when 200m privacy trim is applied', () => {
    const start = Date.UTC(2026, 0, 1, 6, 0, 0);
    // ~1.1 km straight line (0.001 deg lat ≈ 111 m per step, 10 steps ≈ 1110 m)
    const points = Array.from({ length: 11 }, (_, i) => ({
      lat: -6.2 - i * 0.001,
      lng: 106.8,
      timestampMs: start + i * 30_000,
      cumulativeDistanceMeters: i * 111,
    }));

    const xml = buildTcxXml(
      {
        id: 'privacy_tcx_1',
        activityMode: 'run',
        startedAtMs: start,
        movingTimeMs: 300_000,
        distanceMeters: 1110,
        segments: [{ segmentIndex: 0, points }],
      },
      { trimPrivacyMeters: 200 }
    );

    const idMatch = xml.match(/<Id>([^<]+)<\/Id>/);
    const firstLapMatch = xml.match(/<Lap StartTime="([^"]+)">/);
    const firstTpTimeMatch = xml.match(/<Time>([^<]+)<\/Time>/);
    const firstTpDistMatch = xml.match(/<Trackpoint>[\s\S]*?<DistanceMeters>([^<]+)<\/DistanceMeters>/);

    expect(idMatch?.[1]).toBeTruthy();
    expect(idMatch?.[1]).toBe(firstLapMatch?.[1]);
    expect(idMatch?.[1]).toBe(firstTpTimeMatch?.[1]);
    // Must not start at 06:00:00Z (first 200m trimmed) and must start distance at 0.0
    expect(idMatch?.[1]).not.toBe('2026-01-01T06:00:00Z');
    expect(firstTpDistMatch?.[1]).toBe('0.0');
  });

  it('guarantees strictly increasing <Lap StartTime> across multiple laps', () => {
    const start = Date.UTC(2026, 0, 1, 6, 0, 0);
    const xml = buildTcxXml({
      id: 'monotonic_laps_1',
      activityMode: 'interval',
      startedAtMs: start,
      movingTimeMs: 10_000,
      distanceMeters: 100,
      intervalSplits: [
        { phase: 'work', durationMs: 500, distanceMeters: 20 },
        { phase: 'recovery', durationMs: 500, distanceMeters: 20 },
        { phase: 'work', durationMs: 500, distanceMeters: 20 },
      ],
      segments: [
        {
          segmentIndex: 0,
          points: [
            { lat: -6.2, lng: 106.8, timestampMs: start, cumulativeDistanceMeters: 0 },
            { lat: -6.2005, lng: 106.8, timestampMs: start + 1000, cumulativeDistanceMeters: 55 },
          ],
        },
      ],
    });

    const lapStarts = Array.from(xml.matchAll(/<Lap StartTime="([^"]+)">/g)).map((m) =>
      Date.parse(m[1])
    );
    expect(lapStarts.length).toBe(3);
    for (let i = 1; i < lapStarts.length; i += 1) {
      expect(lapStarts[i]).toBeGreaterThan(lapStarts[i - 1]);
    }
  });

  it('uses "with barometer" Creator and backfills null altitudes only when altitude data exists', () => {
    const start = Date.UTC(2026, 0, 1, 6, 0, 0);
    const withAltXml = buildTcxXml({
      id: 'alt_tcx_1',
      activityMode: 'run',
      startedAtMs: start,
      movingTimeMs: 60_000,
      distanceMeters: 200,
      segments: [
        {
          segmentIndex: 0,
          points: [
            { lat: -6.2, lng: 106.8, altitudeMeters: null, timestampMs: start, cumulativeDistanceMeters: 0 },
            { lat: -6.201, lng: 106.8, altitudeMeters: 42.5, timestampMs: start + 30_000, cumulativeDistanceMeters: 100 },
            { lat: -6.202, lng: 106.8, altitudeMeters: null, timestampMs: start + 60_000, cumulativeDistanceMeters: 200 },
          ],
        },
      ],
    });

    expect(withAltXml).toContain('<Name>PACELINE with barometer</Name>');
    // Author stays clean
    expect(withAltXml).toContain('<Author xsi:type="Application_t">\n    <Name>PACELINE</Name>');
    // All 3 trackpoints have backfilled <AltitudeMeters>
    expect((withAltXml.match(/<AltitudeMeters>42\.5<\/AltitudeMeters>/g) || []).length).toBe(3);

    const noAltXml = buildTcxXml({
      id: 'no_alt_tcx_1',
      activityMode: 'run',
      startedAtMs: start,
      movingTimeMs: 60_000,
      distanceMeters: 200,
      segments: [
        {
          segmentIndex: 0,
          points: [
            { lat: -6.2, lng: 106.8, altitudeMeters: null, timestampMs: start, cumulativeDistanceMeters: 0 },
            { lat: -6.201, lng: 106.8, altitudeMeters: null, timestampMs: start + 30_000, cumulativeDistanceMeters: 100 },
          ],
        },
      ],
    });

    expect(noAltXml).not.toContain('with barometer');
    expect(noAltXml).not.toContain('<AltitudeMeters>');
  });

  it('partitions structured interval laps by moving time so pauses do not empty middle laps', () => {
    const start = Date.UTC(2026, 0, 1, 6, 0, 0);
    // 3 intervals of 60s each; a 5-minute pause occurs right after interval 1
    const pauseMs = 5 * 60_000;
    const xml = buildTcxXml({
      id: 'interval_pause_1',
      activityMode: 'interval',
      startedAtMs: start,
      movingTimeMs: 180_000,
      distanceMeters: 600,
      intervalSplits: [
        { phase: 'work', durationMs: 60_000, distanceMeters: 250 },
        { phase: 'recovery', durationMs: 60_000, distanceMeters: 100 },
        { phase: 'work', durationMs: 60_000, distanceMeters: 250 },
      ],
      segments: [
        {
          segmentIndex: 0,
          points: [
            { lat: -6.2, lng: 106.8, timestampMs: start, cumulativeDistanceMeters: 0 },
            { lat: -6.202, lng: 106.8, timestampMs: start + 50_000, cumulativeDistanceMeters: 220 },
          ],
        },
        {
          segmentIndex: 1,
          points: [
            // Resumed 5 minutes later; moving time continues from 50s
            { lat: -6.202, lng: 106.8, timestampMs: start + 50_000 + pauseMs, cumulativeDistanceMeters: 220 },
            { lat: -6.203, lng: 106.8, timestampMs: start + 90_000 + pauseMs, cumulativeDistanceMeters: 330 },
            { lat: -6.205, lng: 106.8, timestampMs: start + 150_000 + pauseMs, cumulativeDistanceMeters: 550 },
          ],
        },
      ],
    });

    const laps = xml.split('<Lap StartTime=').slice(1);
    expect(laps.length).toBe(3);
    // Every single lap (including middle recovery lap after the 5-min pause) must contain a <Track>
    for (const lapBlock of laps) {
      expect(lapBlock).toContain('<Track>');
    }
  });
});
