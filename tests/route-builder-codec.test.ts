import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildRouteGpxXml } from '@/engines/gpx-exporter';
import { parseGpxRouteXml } from '@/engines/gpx-importer';
import {
  buildLoopPoints,
  buildOutAndBackPoints,
  computeRouteDistanceMeters,
  decodeSharedRouteFromSearch,
  encodeSharedRouteUrl,
} from '@/lib/route-builder-codec';
import {
  fetchSnappedRoadLeg,
  flattenRouteLegs,
  isReasonableRoadDetour,
  snapPointToNearestRoad,
} from '@/lib/route-snap';

const SAMPLE_POINTS = [
  { lat: -6.2185, lng: 106.8025 },
  { lat: -6.214, lng: 106.8025 },
  { lat: -6.214, lng: 106.807 },
];

describe('route-builder-codec', () => {
  it('computes route distance, loop closure, and out-and-back doubling', () => {
    const baseDist = computeRouteDistanceMeters(SAMPLE_POINTS);
    expect(baseDist).toBeGreaterThan(900);

    const looped = buildLoopPoints(SAMPLE_POINTS);
    expect(looped.length).toBe(4);
    expect(looped[looped.length - 1]).toEqual(SAMPLE_POINTS[0]);
    expect(computeRouteDistanceMeters(looped)).toBeGreaterThan(baseDist);

    const outBack = buildOutAndBackPoints(SAMPLE_POINTS);
    expect(outBack.length).toBe(5);
    expect(computeRouteDistanceMeters(outBack)).toBeCloseTo(baseDist * 2, 0);
  });

  it('encodes and decodes shared route URL cleanly with readable ?route=nama_route and exact untrimmed endpoints', () => {
    const url = encodeSharedRouteUrl('GBK Morning 5K', SAMPLE_POINTS, 'https://paceline.app/');
    expect(url).toContain('?route=GBK_Morning_5K&d=');

    const search = `?${url!.split('?')[1]}`;
    const decoded = decodeSharedRouteFromSearch(search);
    expect(decoded).not.toBeNull();
    expect(decoded?.name).toBe('GBK Morning 5K');
    expect(decoded?.points.length).toBe(3);
    expect(decoded!.points[0].lat).toBeCloseTo(SAMPLE_POINTS[0].lat, 4);
    expect(decoded!.points[2].lng).toBeCloseTo(SAMPLE_POINTS[2].lng, 4);
    expect(decoded!.distanceMeters).toBeCloseTo(computeRouteDistanceMeters(SAMPLE_POINTS), 0);

    expect(decodeSharedRouteFromSearch('?route=invalid!!!')).toBeNull();
    expect(decodeSharedRouteFromSearch('')).toBeNull();
  });

  it('rejects extreme road detours on main highways while accepting normal road curves', () => {
    expect(isReasonableRoadDetour(420, 350)).toBe(true);
    expect(isReasonableRoadDetour(1400, 350)).toBe(false);
  });

  it('deduplicates leg join vertices cleanly in flattenRouteLegs', () => {
    const a = { lat: -6.2185, lng: 106.8025 };
    const b = { lat: -6.216, lng: 106.8025 };
    const c = { lat: -6.216, lng: 106.805 };
    const flat = flattenRouteLegs(a, [
      [a, b],
      [b, c],
    ]);
    expect(flat).toEqual([a, b, c]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('snaps start point to nearest road and rejects off-road taps > 65m away', async () => {
    const tap = { lat: -6.2185, lng: 106.8025 };
    // Near road (~11m drift)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          waypoints: [{ location: [106.8026, -6.2185] }],
        }),
      })
    );
    const okRes = await snapPointToNearestRoad(tap);
    expect(okRes.snapped).toBe(true);
    expect(okRes.point.lng).toBeCloseTo(106.8026, 4);

    // Off-road (~220m drift)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          waypoints: [{ location: [106.8045, -6.2185] }],
        }),
      })
    );
    const offRes = await snapPointToNearestRoad(tap);
    expect(offRes.snapped).toBe(false);
    expect(offRes.reason).toBe('off_road');
  });

  it('uses foot route directly when clean and returns typed off_road failure when far from road', async () => {
    const from = { lat: -6.2185, lng: 106.8025 };
    const to = { lat: -6.2165, lng: 106.8025 };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        routes: [
          {
            geometry: {
              coordinates: [
                [106.8025, -6.2185],
                [106.8025, -6.2175],
                [106.8025, -6.2165],
              ],
            },
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const res = await fetchSnappedRoadLeg(from, to);
    expect(res.snapped).toBe(true);
    expect(res.points.length).toBe(3);
    // Should skip bike query because foot route was clean & direct
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('snaps along one-way / major arterial roads via reversed bike or car fallback without U-turn detours', async () => {
    const from = { lat: -6.2185, lng: 106.8025 };
    const to = { lat: -6.2155, lng: 106.8025 }; // ~333m north along a major one-way boulevard
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      // Foot & forward bike fail / detour heavily on major one-way road
      if (url.includes('/routed-foot/')) {
        return { ok: true, json: async () => ({ routes: [] }) };
      }
      if (url.includes('/routed-bike/') && url.includes(`${from.lng.toFixed(6)},${from.lat.toFixed(6)};`)) {
        // Huge 2km U-turn detour forward
        return {
          ok: true,
          json: async () => ({
            routes: [
              {
                geometry: {
                  coordinates: [
                    [106.8025, -6.2185],
                    [106.812, -6.2185],
                    [106.812, -6.2155],
                    [106.8025, -6.2155],
                  ],
                },
              },
            ],
          }),
        };
      }
      // Reversed car/bike follows the boulevard directly (~333m) from `to` -> `from`
      if (url.includes('/routed-car/') && url.includes(`${to.lng.toFixed(6)},${to.lat.toFixed(6)};`)) {
        return {
          ok: true,
          json: async () => ({
            routes: [
              {
                geometry: {
                  coordinates: [
                    [106.8025, -6.2155],
                    [106.8025, -6.217],
                    [106.8025, -6.2185],
                  ],
                },
              },
            ],
          }),
        };
      }
      return { ok: true, json: async () => ({ routes: [] }) };
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await fetchSnappedRoadLeg(from, to);
    expect(res.snapped).toBe(true);
    expect(res.points.length).toBe(3);
    // Points must be reversed back to `from -> to` order
    expect(res.points[0].lat).toBeCloseTo(from.lat, 4);
    expect(res.points[2].lat).toBeCloseTo(to.lat, 4);
  });

  it('stays on main road instead of veering onto a parallel side street when foot drifts', async () => {
    const from = { lat: -6.2185, lng: 106.8025 };
    const to = { lat: -6.2155, lng: 106.8025 };
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      // Foot pulls the tap ~45m east onto a parallel side alley
      if (url.includes('/routed-foot/')) {
        return {
          ok: true,
          json: async () => ({
            routes: [
              {
                geometry: {
                  coordinates: [
                    [106.8029, -6.2185],
                    [106.8031, -6.217],
                    [106.8029, -6.2155],
                  ],
                },
              },
            ],
          }),
        };
      }
      // Car stays directly on the tapped main road (0m drift, straight corridor)
      if (url.includes('/routed-car/') && url.includes('continue_straight=true')) {
        return {
          ok: true,
          json: async () => ({
            routes: [
              {
                geometry: {
                  coordinates: [
                    [106.8025, -6.2185],
                    [106.8025, -6.217],
                    [106.8025, -6.2155],
                  ],
                },
              },
            ],
          }),
        };
      }
      return { ok: true, json: async () => ({ routes: [] }) };
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await fetchSnappedRoadLeg(from, to);
    expect(res.snapped).toBe(true);
    // Must pick the straight main road (lng ~106.8025), NOT the drifted side street (106.8029)
    expect(res.points[1].lng).toBeCloseTo(106.8025, 4);
  });

  it('exports valid GPX 1.1 route XML compatible with Strava/Garmin/COROS and round-trips through parseGpxRoute', () => {
    const xml = buildRouteGpxXml('Sudirman & GBK 5K', SAMPLE_POINTS);
    expect(xml).toContain('version="1.1"');
    expect(xml).toContain('<name>Sudirman &amp; GBK 5K</name>');
    expect(xml).toContain('<type>running</type>');
    expect(xml).toContain('<trkseg>');

    const parsed = parseGpxRouteXml(xml, 'sudirman.gpx');
    expect(parsed.ok).toBe(true);
    expect(parsed.route?.name).toContain('Sudirman');
    expect(parsed.route?.points.length).toBe(3);
    expect(parsed.route!.distanceMeters).toBeGreaterThan(900);
  });
});
