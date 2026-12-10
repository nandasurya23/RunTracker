import { calculateHaversineMeters } from '@/engines/gps-math';
import type { GuideRoutePoint } from '@/engines/gpx-importer';
import { computeRouteDistanceMeters } from '@/lib/route-builder-codec';

const OSRM_BASE = 'https://routing.openstreetmap.de';
const MAX_ENDPOINT_DRIFT_METERS = 55;

async function queryOsrmProfile(
  profile: 'foot' | 'bike',
  from: GuideRoutePoint,
  to: GuideRoutePoint,
  signal?: AbortSignal
): Promise<{ points: GuideRoutePoint[]; distanceMeters: number } | null> {
  const path =
    profile === 'foot'
      ? `${OSRM_BASE}/routed-foot/route/v1/foot`
      : `${OSRM_BASE}/routed-bike/route/v1/bike`;
  const url = `${path}/${from.lng.toFixed(6)},${from.lat.toFixed(6)};${to.lng.toFixed(6)},${to.lat.toFixed(6)}?overview=full&geometries=geojson`;

  if (signal?.aborted) return null;

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  const timeoutId = setTimeout(() => controller.abort(), 4500);
  if (signal) signal.addEventListener('abort', onAbort, { once: true });

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      routes?: Array<{ geometry?: { coordinates?: Array<[number, number]> } }>;
    };
    const coords = json?.routes?.[0]?.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) return null;

    const pts: GuideRoutePoint[] = [];
    for (const pair of coords) {
      const lng = Number(pair[0]);
      const lat = Number(pair[1]);
      if (Number.isFinite(lat) && Number.isFinite(lng)) pts.push({ lat, lng });
    }
    if (pts.length < 2) return null;

    // Reject if OSRM snapped either tap > 55m onto a completely different street
    const startDrift = calculateHaversineMeters(from.lat, from.lng, pts[0].lat, pts[0].lng);
    const endDrift = calculateHaversineMeters(to.lat, to.lng, pts[pts.length - 1].lat, pts[pts.length - 1].lng);
    if (startDrift > MAX_ENDPOINT_DRIFT_METERS || endDrift > MAX_ENDPOINT_DRIFT_METERS) {
      return null;
    }

    return { points: pts, distanceMeters: computeRouteDistanceMeters(pts) };
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

export function isReasonableRoadDetour(
  routedMeters: number,
  directMeters: number,
  maxRatio = 1.65,
  graceMeters = 90
): boolean {
  if (!Number.isFinite(routedMeters) || routedMeters <= 0) return false;
  return routedMeters <= Math.max(directMeters * maxRatio, directMeters + graceMeters);
}

/**
 * Snaps a route leg along OSM roads/footpaths with both endpoint-drift & detour protection:
 * 1) Queries `foot` (ignores car one-way restrictions) and `bike` (covers major roads without sidewalks).
 * 2) Rejects candidates that snap > 55m away from the tapped street or detour > 1.85x.
 * 3) Picks the shortest valid road path, or falls back cleanly to a direct segment.
 */
export async function fetchSnappedRoadLeg(
  from: GuideRoutePoint,
  to: GuideRoutePoint,
  signal?: AbortSignal
): Promise<{ points: GuideRoutePoint[]; snapped: boolean }> {
  const fallback = { points: [from, to], snapped: false };
  if (typeof fetch !== 'function') return fallback;

  const directMeters = calculateHaversineMeters(from.lat, from.lng, to.lat, to.lng);
  if (directMeters < 12) return fallback;

  const [foot, bike] = await Promise.all([
    queryOsrmProfile('foot', from, to, signal),
    queryOsrmProfile('bike', from, to, signal),
  ]);

  const candidates = [foot, bike].filter(
    (c): c is { points: GuideRoutePoint[]; distanceMeters: number } =>
      Boolean(c && isReasonableRoadDetour(c.distanceMeters, directMeters, 1.85, 110))
  );
  if (candidates.length === 0) return fallback;

  candidates.sort((a, b) => a.distanceMeters - b.distanceMeters);
  return { points: candidates[0].points, snapped: true };
}

export function flattenRouteLegs(
  anchor: GuideRoutePoint | null,
  legs: ReadonlyArray<ReadonlyArray<GuideRoutePoint>>
): GuideRoutePoint[] {
  if (!anchor) return [];
  if (legs.length === 0) return [anchor];
  const out: GuideRoutePoint[] = [];
  for (let i = 0; i < legs.length; i += 1) {
    const leg = legs[i];
    for (let j = i === 0 ? 0 : 1; j < leg.length; j += 1) {
      out.push(leg[j]);
    }
  }
  return out;
}
