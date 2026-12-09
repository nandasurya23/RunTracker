import { describe, expect, it } from 'vitest';
import { parseGpxRouteXml } from '@/engines/gpx-importer';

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

  it('downsamples huge GPX files (> 2500 pts) while preserving first and last coordinates', () => {
    const pts = Array.from(
      { length: 3200 },
      (_, i) => `<trkpt lat="${(-6.2 + i * 0.00001).toFixed(6)}" lon="106.800000"/>`
    ).join('');
    const res = parseGpxRouteXml(`<gpx><trk><trkseg>${pts}</trkseg></trk></gpx>`, 'huge.gpx');
    expect(res.ok).toBe(true);
    expect(res.route?.rawPointCount).toBe(3200);
    expect(res.route?.points.length).toBe(2500);
    expect(res.route?.points[0].lat).toBeCloseTo(-6.2, 5);
    expect(res.route?.points[2499].lat).toBeCloseTo(-6.2 + 3199 * 0.00001, 5);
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
});
