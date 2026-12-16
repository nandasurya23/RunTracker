import { describe, expect, it } from 'vitest';
import { parseGpxRouteXml } from '@/engines/gpx-importer';
import { buildGpxXml } from '@/engines/gpx-exporter';

describe('gpx-importer', () => {
  it('parses GPX 1.1 <trkpt> tracks and computes accurate Haversine route distance', () => {
    const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="RunTracker">
  <trk>
    <name>GBK Morning 5K</name>
    <trkseg>
      <trkpt lat="-6.2185" lon="106.8025"></trkpt>
      <trkpt lat="-6.2195" lon="106.8025"></trkpt>
      <trkpt lat="-6.2205" lon="106.8025"></trkpt>
    </trkseg>
  </trk>
</gpx>`;

    const res = parseGpxRouteXml(gpx, 'fallback.gpx');
    expect(res.ok).toBe(true);
    expect(res.route?.name).toBe('GBK Morning 5K');
    expect(res.route?.points.length).toBe(3);
    expect(res.route?.distanceMeters).toBeGreaterThan(200);
    expect(res.route?.distanceMeters).toBeLessThan(240);
  });

  it('supports <rtept> routes and falls back to filename when <name> is absent', () => {
    const gpx = `<gpx version="1.1"><rte><rtept lat="-6.20" lon="106.80"/><rtept lat="-6.21" lon="106.80"/></rte></gpx>`;
    const res = parseGpxRouteXml(gpx, 'CFD_Sudirman.gpx');
    expect(res.ok).toBe(true);
    expect(res.route?.name).toBe('CFD_Sudirman');
    expect(res.route?.points.length).toBe(2);
  });

  it('rejects empty, non-GPX, or <2 valid point files honestly', () => {
    expect(parseGpxRouteXml('').ok).toBe(false);
    expect(parseGpxRouteXml('<html>not gpx</html>').ok).toBe(false);
    expect(parseGpxRouteXml('<gpx><trk><trkseg><trkpt lat="999" lon="106"/></trkseg></trk></gpx>').ok).toBe(false);
  });

  it('downsamples huge GPX files (> 2500 pts) via RDP while preserving first and last coordinates', () => {
    const pts = Array.from(
      { length: 3200 },
      (_, i) => `<trkpt lat="${(-6.2 + i * 0.00001).toFixed(6)}" lon="106.800000"/>`
    ).join('');
    const res = parseGpxRouteXml(`<gpx><trk><trkseg>${pts}</trkseg></trk></gpx>`, 'huge.gpx');
    expect(res.ok).toBe(true);
    expect(res.route?.rawPointCount).toBe(3200);
    expect(res.route!.points.length).toBeLessThanOrEqual(2500);
    expect(res.route?.points[0].lat).toBeCloseTo(-6.2, 5);
    expect(res.route?.points[res.route!.points.length - 1].lat).toBeCloseTo(-6.2 + 3199 * 0.00001, 5);
  });

  it('blocks unsafe DOCTYPE/ENTITY XML declarations and sanitizes route names', () => {
    const xxe = `<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><gpx><trk><trkseg><trkpt lat="-6.2" lon="106.8"/><trkpt lat="-6.201" lon="106.801"/></trkseg></trk></gpx>`;
    expect(parseGpxRouteXml(xxe).ok).toBe(false);

    const dirtyName = `<gpx><trk><name><script>alert(1)</script>Morning Run</name><trkseg><trkpt lat="-6.2" lon="106.8"/><trkpt lat="-6.201" lon="106.801"/></trkseg></trk></gpx>`;
    const res = parseGpxRouteXml(dirtyName);
    expect(res.ok).toBe(true);
    expect(res.route?.name).not.toContain('<');
    expect(res.route?.name).not.toContain('>');
  });

  it('V3 GPX 1.1 export includes <type>, xsi:schemaLocation, monotonic timestamps, and round-trips multi-segment + elevation', () => {
    const baseTs = 1_700_200_000_000;
    const walkXml = buildGpxXml({
      id: 'walk-1',
      activityMode: 'walk',
      startedAtMs: baseTs,
      distanceMeters: 222,
      segments: [
        {
          segmentIndex: 0,
          points: [
            { lat: -6.2, lng: 106.8, timestampMs: baseTs, altitudeMeters: 10 },
            // Out-of-order / duplicate timestamp must be enforced strictly monotonic
            { lat: -6.201, lng: 106.8, timestampMs: baseTs, altitudeMeters: 18 },
          ],
        },
        {
          segmentIndex: 1,
          points: [
            { lat: -6.205, lng: 106.8, timestampMs: baseTs + 60000, altitudeMeters: 20 },
            { lat: -6.206, lng: 106.8, timestampMs: baseTs + 70000, altitudeMeters: 26 },
          ],
        },
      ],
    });

    expect(walkXml).toContain('<type>walking</type>');
    expect(walkXml).toContain('xsi:schemaLocation="http://www.topografix.com/GPX/1/1');

    const imported = parseGpxRouteXml(walkXml);
    expect(imported.ok).toBe(true);
    expect(imported.route?.segments).toHaveLength(2);
    expect(imported.route?.elevationGainMeters).toBe(14); // (18-10) + (26-20) = 14m
    const seg0 = imported.route!.segments![0];
    expect(seg0[1].timestampMs!).toBeGreaterThan(seg0[0].timestampMs!);

    // Corrupted +50km single-point spike and duplicate coords are filtered cleanly
    const noisyGpx = `<gpx version="1.1"><trk><trkseg>
      <trkpt lat="-6.2000" lon="106.8000"/>
      <trkpt lat="-6.2000" lon="106.8000"/>
      <trkpt lat="-6.7000" lon="106.8000"/>
      <trkpt lat="-6.2010" lon="106.8000"/>
    </trkseg></trk></gpx>`;
    const cleaned = parseGpxRouteXml(noisyGpx);
    expect(cleaned.ok).toBe(true);
    expect(cleaned.route?.rawPointCount).toBe(2);
    expect(cleaned.route?.distanceMeters).toBeGreaterThan(95);
    expect(cleaned.route?.distanceMeters).toBeLessThan(130);
  });

  it('trims first and last 200m from GPX export when privacy zone trim is enabled', () => {
    // 10 points spaced ~111m apart (~1000m total track)
    const pts = Array.from({ length: 10 }, (_, idx) => ({
      lat: -6.2 + idx * 0.001,
      lng: 106.8,
      timestampMs: 1700000000000 + idx * 30000,
    }));
    const fullXml = buildGpxXml({
      startedAtMs: 1700000000000,
      distanceMeters: 1000,
      segments: [{ segmentIndex: 0, points: pts }],
    });
    const trimmedXml = buildGpxXml(
      {
        startedAtMs: 1700000000000,
        distanceMeters: 1000,
        segments: [{ segmentIndex: 0, points: pts }],
      },
      { trimPrivacyMeters: 200 }
    );
    const fullParsed = parseGpxRouteXml(fullXml);
    const trimmedParsed = parseGpxRouteXml(trimmedXml);
    expect(fullParsed.route?.rawPointCount).toBe(10);
    expect(trimmedParsed.ok).toBe(true);
    expect(trimmedParsed.route!.rawPointCount).toBeLessThan(10);
    expect(trimmedParsed.route!.distanceMeters).toBeLessThan(fullParsed.route!.distanceMeters - 300);
  });

  it('imports Strava GPX with gpxtpx TrackPointExtension and XML entities cleanly', () => {
    const stravaGpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx creator="StravaGPX" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" version="1.1" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
  <metadata><time>2026-05-01T05:30:00Z</time></metadata>
  <trk>
    <name>Sudirman &amp; Thamrin 10K</name>
    <type>running</type>
    <trkseg>
      <trkpt lat="-6.2185000" lon="106.8025000"><ele>12.0</ele><time>2026-05-01T05:30:00Z</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>145</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>
      <trkpt lat="-6.2155000" lon="106.8025000"><ele>16.0</ele><time>2026-05-01T05:32:00Z</time></trkpt>
    </trkseg>
  </trk>
</gpx>`;
    const res = parseGpxRouteXml(stravaGpx, 'strava.gpx');
    expect(res.ok).toBe(true);
    expect(res.route?.name).toBe('Sudirman & Thamrin 10K');
    expect(res.route?.points.length).toBe(2);
    expect(res.route?.elevationGainMeters).toBe(4);
  });

  it('imports Garmin GPX <rte> with embedded <gpxx:rpt> road-shaping points and ignores <wpt> names', () => {
    const garminGpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Garmin Connect" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxx="http://www.garmin.com/xmlschemas/GpxExtensions/v3">
  <wpt lat="-6.2185" lon="106.8025"><name>Turn Left</name></wpt>
  <rte>
    <name>Garmin Senayan Loop</name>
    <rtept lat="-6.2185" lon="106.8025">
      <extensions><gpxx:RoutePointExtension><gpxx:rpt lat="-6.2175" lon="106.8025"/><gpxx:rpt lat="-6.2165" lon="106.8035"/></gpxx:RoutePointExtension></extensions>
    </rtept>
    <rtept lat="-6.2155" lon="106.8035"/>
  </rte>
</gpx>`;
    const res = parseGpxRouteXml(garminGpx, 'garmin.gpx');
    expect(res.ok).toBe(true);
    expect(res.route?.name).toBe('Garmin Senayan Loop');
    expect(res.route?.points.length).toBe(4);
  });

  it('imports COROS GPX with UTF-8 BOM, <wpt> turn cues before <trk>, and namespace-prefixed tags', () => {
    const corosGpx = `\uFEFF<?xml version="1.0" encoding="UTF-8"?>
<gpx:gpx version="1.1" creator="COROS" xmlns:gpx="http://www.topografix.com/GPX/1/1">
  <gpx:metadata><gpx:author><gpx:name>COROS App</gpx:name></gpx:author></gpx:metadata>
  <gpx:wpt lat="-6.2185" lon="106.8025"><gpx:name>Start Cue</gpx:name></gpx:wpt>
  <gpx:trk>
    <gpx:name><![CDATA[COROS Tempo 5K]]></gpx:name>
    <gpx:trkseg>
      <gpx:trkpt lat="-6.2185" lon="106.8025"><gpx:ele>10</gpx:ele></gpx:trkpt>
      <gpx:trkpt lat="-6.2145" lon="106.8025"><gpx:ele>15</gpx:ele></gpx:trkpt>
    </gpx:trkseg>
  </gpx:trk>
</gpx:gpx>`;
    const res = parseGpxRouteXml(corosGpx, 'coros.gpx');
    expect(res.ok).toBe(true);
    expect(res.route?.name).toBe('COROS Tempo 5K');
    expect(res.route?.points.length).toBe(2);
    expect(res.route?.elevationGainMeters).toBe(5);
  });
});
