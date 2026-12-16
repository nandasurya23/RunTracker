import { calculateHaversineMeters } from '@/engines/gps-math';
import type { GuideRoutePoint } from '@/engines/gpx-importer';
import { computeRouteDistanceMeters } from '@/lib/route-builder-codec';

const OSRM_BASE = 'https://routing.openstreetmap.de';
const MAX_ENDPOINT_DRIFT_METERS = 90;
const PRECISE_SNAP_DRIFT_METERS = 12;
const FAST_PATH_DRIFT_METERS = 15;
const REQUEST_TIMEOUT_MS = 5500;

export type SnapFailureReason =
  | 'off_road'
  | 'no_route'
  | 'detour_too_long'
  | 'network'
  | 'too_close'
  | 'aborted';

export interface NearestRoadResult {
  point: GuideRoutePoint;
  snapped: boolean;
  driftMeters?: number;
  reason?: SnapFailureReason;
}

export interface SnappedLegResult {
  points: GuideRoutePoint[];
  snapped: boolean;
  reason?: SnapFailureReason;
}

type OsrmProfile = 'foot' | 'bike' | 'car';

function buildProfilePaths(profile: OsrmProfile): { base: string; mode: string } {
  if (profile === 'foot') return { base: `${OSRM_BASE}/routed-foot`, mode: 'foot' };
  if (profile === 'bike') return { base: `${OSRM_BASE}/routed-bike`, mode: 'bike' };
  return { base: `${OSRM_BASE}/routed-car`, mode: 'driving' };
}

async function fetchJsonWithTimeout<T>(
  url: string,
  signal?: AbortSignal
): Promise<{ ok: true; data: T } | { ok: false; aborted: boolean }> {
  if (signal?.aborted) return { ok: false, aborted: true };

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  if (signal) signal.addEventListener('abort', onAbort, { once: true });

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return { ok: false, aborted: false };
    const data = (await res.json()) as T;
    return { ok: true, data };
  } catch {
    return { ok: false, aborted: Boolean(signal?.aborted) };
  } finally {
    clearTimeout(timeoutId);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

async function queryNearestProfile(
  profile: OsrmProfile,
  pt: GuideRoutePoint,
  signal?: AbortSignal
): Promise<{ point: GuideRoutePoint; driftMeters: number } | { aborted: boolean; failed: true }> {
  const { base, mode } = buildProfilePaths(profile);
  const url = `${base}/nearest/v1/${mode}/${pt.lng.toFixed(6)},${pt.lat.toFixed(6)}?number=1`;
  const res = await fetchJsonWithTimeout<{
    waypoints?: Array<{ location?: [number, number] }>;
  }>(url, signal);

  if (!res.ok) return { aborted: res.aborted, failed: true };
  const loc = res.data?.waypoints?.[0]?.location;
  if (!Array.isArray(loc) || loc.length < 2) return { aborted: false, failed: true };

  const lng = Number(loc[0]);
  const lat = Number(loc[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { aborted: false, failed: true };

  const snappedPt = { lat, lng };
  const driftMeters = calculateHaversineMeters(pt.lat, pt.lng, lat, lng);
  return { point: snappedPt, driftMeters };
}

/**
 * Strava-style start/waypoint road snap (nearest-first):
 * - If `foot` is already right on the tapped street (<= 12m), returns immediately.
 * - Otherwise queries `bike` and `car` too and picks whichever road is closest to the user's tap,
 *   preventing taps on major roads (jalan raya) from getting pulled onto nearby side alleys.
 */
export async function snapPointToNearestRoad(
  pt: GuideRoutePoint,
  signal?: AbortSignal
): Promise<NearestRoadResult> {
  if (typeof fetch !== 'function') {
    return { point: pt, snapped: false, reason: 'network' };
  }

  const candidates: Array<{ point: GuideRoutePoint; driftMeters: number }> = [];
  let anySucceeded = false;

  const foot = await queryNearestProfile('foot', pt, signal);
  if ('aborted' in foot && foot.aborted) {
    return { point: pt, snapped: false, reason: 'aborted' };
  }
  if (!('failed' in foot)) {
    anySucceeded = true;
    if (foot.driftMeters <= PRECISE_SNAP_DRIFT_METERS) {
      return { point: foot.point, snapped: true, driftMeters: foot.driftMeters };
    }
    if (foot.driftMeters <= MAX_ENDPOINT_DRIFT_METERS) {
      candidates.push(foot);
    }
  }

  const [bike, car] = await Promise.all([
    queryNearestProfile('bike', pt, signal),
    queryNearestProfile('car', pt, signal),
  ]);
  for (const res of [bike, car]) {
    if ('aborted' in res && res.aborted) {
      return { point: pt, snapped: false, reason: 'aborted' };
    }
    if (!('failed' in res)) {
      anySucceeded = true;
      if (res.driftMeters <= MAX_ENDPOINT_DRIFT_METERS) {
        candidates.push(res);
      }
    }
  }

  if (candidates.length > 0) {
    candidates.sort((a, b) => a.driftMeters - b.driftMeters);
    return {
      point: candidates[0].point,
      snapped: true,
      driftMeters: candidates[0].driftMeters,
    };
  }

  return {
    point: pt,
    snapped: false,
    reason: anySucceeded ? 'off_road' : 'network',
  };
}

interface OsrmRouteCandidate {
  points: GuideRoutePoint[];
  distanceMeters: number;
  startDrift: number;
  endDrift: number;
  maxCrossTrackMeters: number;
  score: number;
}

/**
 * Computes the maximum perpendicular distance (meters) of any route point from the
 * straight tap corridor `from -> to`, used to penalize routes that veer off onto side streets.
 */
function computeMaxCrossTrackMeters(
  pts: ReadonlyArray<GuideRoutePoint>,
  from: GuideRoutePoint,
  to: GuideRoutePoint
): number {
  if (pts.length <= 2) return 0;
  const refLat = (from.lat + to.lat) / 2;
  const mPerDegLat = 111320;
  const mPerDegLng = Math.max(1000, mPerDegLat * Math.cos((refLat * Math.PI) / 180));
  const ax = from.lng * mPerDegLng;
  const ay = from.lat * mPerDegLat;
  const dx = to.lng * mPerDegLng - ax;
  const dy = to.lat * mPerDegLat - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 0) return 0;

  let maxSq = 0;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const px = pts[i].lng * mPerDegLng;
    const py = pts[i].lat * mPerDegLat;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
    const projX = ax + t * dx;
    const projY = ay + t * dy;
    const dSq = (px - projX) ** 2 + (py - projY) ** 2;
    if (dSq > maxSq) maxSq = dSq;
  }
  return Math.sqrt(maxSq);
}

function scoreCandidate(
  distanceMeters: number,
  startDrift: number,
  endDrift: number,
  maxCrossTrackMeters: number
): number {
  return distanceMeters + (startDrift + endDrift) * 4.5 + maxCrossTrackMeters * 1.5;
}

async function queryOsrmProfile(
  profile: OsrmProfile,
  from: GuideRoutePoint,
  to: GuideRoutePoint,
  signal?: AbortSignal,
  reverseOrder = false
): Promise<{ ok: true; candidate: OsrmRouteCandidate } | { ok: false; aborted: boolean; reason: SnapFailureReason }> {
  const { base, mode } = buildProfilePaths(profile);
  const qFrom = reverseOrder ? to : from;
  const qTo = reverseOrder ? from : to;
  const url = `${base}/route/v1/${mode}/${qFrom.lng.toFixed(6)},${qFrom.lat.toFixed(6)};${qTo.lng.toFixed(6)},${qTo.lat.toFixed(6)}?overview=full&geometries=geojson&continue_straight=true`;
  const res = await fetchJsonWithTimeout<{
    code?: string;
    routes?: Array<{ geometry?: { coordinates?: Array<[number, number]> } }>;
  }>(url, signal);

  if (!res.ok) {
    return { ok: false, aborted: res.aborted, reason: res.aborted ? 'aborted' : 'network' };
  }

  const coords = res.data?.routes?.[0]?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) {
    return { ok: false, aborted: false, reason: 'no_route' };
  }

  const pts: GuideRoutePoint[] = [];
  for (const pair of coords) {
    const lng = Number(pair[0]);
    const lat = Number(pair[1]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) pts.push({ lat, lng });
  }
  if (pts.length < 2) {
    return { ok: false, aborted: false, reason: 'no_route' };
  }

  if (reverseOrder) {
    pts.reverse();
  }

  const startDrift = calculateHaversineMeters(from.lat, from.lng, pts[0].lat, pts[0].lng);
  const endDrift = calculateHaversineMeters(to.lat, to.lng, pts[pts.length - 1].lat, pts[pts.length - 1].lng);
  if (startDrift > MAX_ENDPOINT_DRIFT_METERS || endDrift > MAX_ENDPOINT_DRIFT_METERS) {
    return { ok: false, aborted: false, reason: 'off_road' };
  }

  const distanceMeters = computeRouteDistanceMeters(pts);
  const maxCrossTrackMeters = computeMaxCrossTrackMeters(pts, from, to);

  return {
    ok: true,
    candidate: {
      points: pts,
      distanceMeters,
      startDrift,
      endDrift,
      maxCrossTrackMeters,
      score: scoreCandidate(distanceMeters, startDrift, endDrift, maxCrossTrackMeters),
    },
  };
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
 * Strava-style road-snapped leg routing with corridor-precision scoring:
 * 1) Sends `continue_straight=true` so OSRM stays on the main road instead of veering into side streets.
 * 2) Fast-paths `foot` ONLY when endpoints are tightly snapped (<= 15m drift) and direct (<= 1.25x).
 * 3) If `foot` drifts onto a side street or detours, checks `bike` + `car` (forward & reversed)
 *    and picks the candidate with the best combined precision score (distance + endpoint drift + corridor deviation).
 */
export async function fetchSnappedRoadLeg(
  from: GuideRoutePoint,
  to: GuideRoutePoint,
  signal?: AbortSignal
): Promise<SnappedLegResult> {
  if (typeof fetch !== 'function') {
    return { points: [from, to], snapped: false, reason: 'network' };
  }

  const directMeters = calculateHaversineMeters(from.lat, from.lng, to.lat, to.lng);
  if (directMeters < 5) {
    return { points: [from, to], snapped: false, reason: 'too_close' };
  }

  const isTightFastPath = (c: OsrmRouteCandidate) =>
    c.startDrift <= FAST_PATH_DRIFT_METERS &&
    c.endDrift <= FAST_PATH_DRIFT_METERS &&
    c.distanceMeters <= Math.max(directMeters * 1.25, directMeters + 40);

  const isAcceptable = (dist: number) =>
    isReasonableRoadDetour(dist, directMeters, 8.0, 800);

  const validCandidates: OsrmRouteCandidate[] = [];
  const failureReasons: SnapFailureReason[] = [];

  const collect = (
    res: { ok: true; candidate: OsrmRouteCandidate } | { ok: false; aborted: boolean; reason: SnapFailureReason }
  ): 'aborted' | 'fast' | 'continue' => {
    if (!res.ok) {
      if (res.aborted) return 'aborted';
      failureReasons.push(res.reason);
      return 'continue';
    }
    if (isAcceptable(res.candidate.distanceMeters)) {
      validCandidates.push(res.candidate);
      if (isTightFastPath(res.candidate)) return 'fast';
    } else {
      failureReasons.push('detour_too_long');
    }
    return 'continue';
  };

  // Stage 1: foot (fast path ONLY if tightly on the tapped street)
  const footRes = await queryOsrmProfile('foot', from, to, signal, false);
  const s1 = collect(footRes);
  if (s1 === 'aborted') return { points: [from, to], snapped: false, reason: 'aborted' };
  if (s1 === 'fast') return { points: validCandidates[0].points, snapped: true };

  // Stage 2: bike forward + car forward (main road / arterial check)
  const [bikeFwdRes, carFwdRes] = await Promise.all([
    queryOsrmProfile('bike', from, to, signal, false),
    queryOsrmProfile('car', from, to, signal, false),
  ]);
  for (const r of [bikeFwdRes, carFwdRes]) {
    const outcome = collect(r);
    if (outcome === 'aborted') return { points: [from, to], snapped: false, reason: 'aborted' };
    if (outcome === 'fast') {
      validCandidates.sort((a, b) => a.score - b.score);
      return { points: validCandidates[0].points, snapped: true };
    }
  }

  // Stage 3: reversed bike & car for one-way boulevards / dual carriageways
  const [bikeRevRes, carRevRes] = await Promise.all([
    queryOsrmProfile('bike', from, to, signal, true),
    queryOsrmProfile('car', from, to, signal, true),
  ]);
  for (const r of [bikeRevRes, carRevRes]) {
    if (collect(r) === 'aborted') {
      return { points: [from, to], snapped: false, reason: 'aborted' };
    }
  }

  if (validCandidates.length > 0) {
    validCandidates.sort((a, b) => a.score - b.score);
    return { points: validCandidates[0].points, snapped: true };
  }

  let reason: SnapFailureReason = 'no_route';
  if (failureReasons.includes('detour_too_long')) {
    reason = 'detour_too_long';
  } else if (failureReasons.includes('off_road')) {
    reason = 'off_road';
  } else if (failureReasons.length > 0 && failureReasons.every((r) => r === 'network')) {
    reason = 'network';
  }

  return { points: [from, to], snapped: false, reason };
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
    for (let j = 0; j < leg.length; j += 1) {
      const pt = leg[j];
      const prev = out[out.length - 1];
      if (
        prev &&
        Math.abs(prev.lat - pt.lat) < 1e-6 &&
        Math.abs(prev.lng - pt.lng) < 1e-6
      ) {
        continue;
      }
      out.push(pt);
    }
  }
  return out;
}
