import { describe, expect, it } from 'vitest';
import {
  buildLoopPoints,
  buildOutAndBackPoints,
  computeRouteDistanceMeters,
  decodeSharedRouteFromSearch,
  encodeSharedRouteUrl,
} from '@/lib/route-builder-codec';
import { isReasonableRoadDetour } from '@/lib/route-snap';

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

  it('encodes and decodes shared route URL cleanly and rejects malformed payloads', () => {
    const url = encodeSharedRouteUrl('GBK Morning 5K', SAMPLE_POINTS, 'https://paceline.app/');
    expect(url).toContain('?route=');

    const search = `?${url!.split('?')[1]}`;
    const decoded = decodeSharedRouteFromSearch(search);
    expect(decoded).not.toBeNull();
    expect(decoded?.name).toBe('GBK Morning 5K');
    expect(decoded?.points.length).toBe(3);
    expect(decoded!.points[0].lat).toBeCloseTo(SAMPLE_POINTS[0].lat, 4);
    expect(decoded!.distanceMeters).toBeGreaterThan(900);

    expect(decodeSharedRouteFromSearch('?route=invalid!!!')).toBeNull();
    expect(decodeSharedRouteFromSearch('')).toBeNull();
  });

  it('rejects extreme road detours on main highways while accepting normal road curves', () => {
    expect(isReasonableRoadDetour(420, 350)).toBe(true);
    expect(isReasonableRoadDetour(1400, 350)).toBe(false);
  });
});
