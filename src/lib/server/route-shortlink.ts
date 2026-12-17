import crypto from 'node:crypto';
import type { Pool } from 'pg';
import { calculateHaversineMeters } from '@/engines/gps-math';
import type { GuideRoutePoint } from '@/engines/gpx-importer';
import { simplifyGeoPointsRDP } from '@/lib/route-geometry';
import { stripControlChars } from './request-security';

export const SHORT_CODE_LENGTH = 7;
export const MAX_ROUTE_NAME_LENGTH = 60;
export const MIN_ROUTE_POINTS = 2;
export const MIN_ROUTE_DISTANCE_METERS = 10;
export const MAX_INPUT_ROUTE_POINTS = 5_000;
export const MAX_STORED_ROUTE_POINTS = 800;
export const MAX_POINTS_BIN_BYTES = 12_288; // 12 KB hard cap per route row
export const SHORT_CODE_REGEX = /^[a-zA-Z0-9]{4,12}$/;

const BASE62_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export interface ValidatedSharedRouteInput {
  name: string;
  points: GuideRoutePoint[];
  distanceMeters: number;
  pointsBin: Buffer;
  contentHash: string;
  isPublic: boolean;
}

export interface NearbyPublicRouteItem {
  code: string;
  name: string;
  distanceMeters: number;
  pointCount: number;
  startLat: number;
  startLng: number;
  distanceFromUserMeters: number;
  viewCount: number;
}

export interface SharedRouteRecord {
  code: string;
  name: string;
  distanceMeters: number;
  pointCount: number;
  startLat: number;
  startLng: number;
  points: GuideRoutePoint[];
  viewCount: number;
  createdAt: string;
}

export interface SharedRouteMeta {
  code: string;
  name: string;
  distanceMeters: number;
  pointCount: number;
  viewCount: number;
  createdAt: string;
}

/**
 * Encodes lat/lng points into ultra-compact binary (delta + zigzag varint @ 1e5 precision ≈ 1.1m).
 * Typically 1.0–1.8 KB for a 5K–21K route (~10x smaller than JSONB).
 */
export function encodePointsToBinary(points: ReadonlyArray<GuideRoutePoint>): Buffer {
  const out: number[] = [];
  let prevLat = 0;
  let prevLng = 0;

  const pushSignedVarint = (val: number) => {
    let u = ((val << 1) ^ (val >> 31)) >>> 0;
    while (u >= 0x80) {
      out.push((u & 0x7f) | 0x80);
      u >>>= 7;
    }
    out.push(u);
  };

  for (const pt of points) {
    const latI = Math.round(pt.lat * 1e5);
    const lngI = Math.round(pt.lng * 1e5);
    pushSignedVarint(latI - prevLat);
    pushSignedVarint(lngI - prevLng);
    prevLat = latI;
    prevLng = lngI;
  }

  return Buffer.from(out);
}

/**
 * Decodes delta + zigzag varint binary back into GuideRoutePoint[].
 */
export function decodePointsFromBinary(buf: Uint8Array): GuideRoutePoint[] | null {
  if (!buf || buf.length < 2) return null;
  const values: number[] = [];
  let idx = 0;

  while (idx < buf.length) {
    let shift = 0;
    let result = 0;
    while (idx < buf.length) {
      const b = buf[idx++];
      result |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) break;
      shift += 7;
      if (shift > 35) return null;
    }
    const signed = (result >>> 1) ^ -(result & 1);
    values.push(signed);
  }

  if (values.length < 4 || values.length % 2 !== 0) return null;

  const points: GuideRoutePoint[] = [];
  let latI = 0;
  let lngI = 0;
  for (let i = 0; i < values.length; i += 2) {
    latI += values[i];
    lngI += values[i + 1];
    const lat = latI / 1e5;
    const lng = lngI / 1e5;
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return null;
    }
    points.push({ lat, lng });
  }

  return points;
}

function compactPointsForStorage(rawPoints: ReadonlyArray<GuideRoutePoint>): GuideRoutePoint[] {
  // Always run gentle 1.2m RDP simplification to remove redundant collinear points & keep DB rows tiny
  let compacted: GuideRoutePoint[] =
    rawPoints.length > 10 ? simplifyGeoPointsRDP(rawPoints, 1.2) : [...rawPoints];

  if (compacted.length > MAX_STORED_ROUTE_POINTS) {
    for (const eps of [2.5, 5.0, 10.0, 20.0]) {
      compacted = simplifyGeoPointsRDP(compacted, eps);
      if (compacted.length <= MAX_STORED_ROUTE_POINTS) break;
    }
  }

  if (compacted.length > MAX_STORED_ROUTE_POINTS) {
    const reduced: GuideRoutePoint[] = [];
    const stride = (compacted.length - 1) / (MAX_STORED_ROUTE_POINTS - 1);
    for (let i = 0; i < MAX_STORED_ROUTE_POINTS - 1; i += 1) {
      reduced.push(compacted[Math.round(i * stride)]);
    }
    reduced.push(compacted[compacted.length - 1]);
    compacted = reduced;
  }

  return compacted;
}

function computeDistanceMeters(points: ReadonlyArray<GuideRoutePoint>): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += calculateHaversineMeters(
      points[i - 1].lat,
      points[i - 1].lng,
      points[i].lat,
      points[i].lng
    );
  }
  return Math.round(total);
}

export function generateShortCode(length = SHORT_CODE_LENGTH): string {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += BASE62_ALPHABET[bytes[i] % BASE62_ALPHABET.length];
  }
  return out;
}

export function computeRouteContentHash(pointsBin: Buffer): string {
  // Geometry-only hash so re-importing the same GPX under a different name reuses the existing shortlink
  return crypto
    .createHash('sha256')
    .update('geo:', 'utf8')
    .update(pointsBin)
    .digest('hex');
}

export function validateCreateSharedRouteInput(
  raw: unknown
): { ok: true; value: ValidatedSharedRouteInput } | { ok: false; message: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, message: 'Invalid JSON request body.' };
  }
  const obj = raw as Record<string, unknown>;

  if (!Array.isArray(obj.points)) {
    return { ok: false, message: 'points must be an array of coordinates.' };
  }
  if (obj.points.length < MIN_ROUTE_POINTS) {
    return { ok: false, message: 'Route must contain at least 2 points.' };
  }
  if (obj.points.length > MAX_INPUT_ROUTE_POINTS) {
    return { ok: false, message: `Route exceeds maximum ${MAX_INPUT_ROUTE_POINTS} points.` };
  }

  const parsedPoints: GuideRoutePoint[] = [];
  for (let i = 0; i < obj.points.length; i += 1) {
    const item = obj.points[i] as unknown;
    let lat: number;
    let lng: number;
    if (Array.isArray(item) && item.length >= 2) {
      lat = Number(item[0]);
      lng = Number(item[1]);
    } else if (item && typeof item === 'object') {
      const rec = item as { lat?: unknown; lng?: unknown };
      lat = Number(rec.lat);
      lng = Number(rec.lng);
    } else {
      return { ok: false, message: `Invalid coordinate at index ${i}.` };
    }

    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return { ok: false, message: `Coordinate out of bounds at index ${i}.` };
    }
    parsedPoints.push({ lat, lng });
  }

  const distanceMeters = computeDistanceMeters(parsedPoints);
  if (distanceMeters < MIN_ROUTE_DISTANCE_METERS) {
    return {
      ok: false,
      message: `Route is too short (minimum ${MIN_ROUTE_DISTANCE_METERS} meters).`,
    };
  }
  const rawName = typeof obj.name === 'string' ? stripControlChars(obj.name) : '';
  const name =
    (rawName || `PACELINE ${(distanceMeters / 1000).toFixed(1)}K Route`).slice(
      0,
      MAX_ROUTE_NAME_LENGTH
    );

  const compacted = compactPointsForStorage(parsedPoints);
  const pointsBin = encodePointsToBinary(compacted);
  if (pointsBin.length > MAX_POINTS_BIN_BYTES) {
    return { ok: false, message: 'Encoded route exceeds maximum allowed storage size.' };
  }

  const contentHash = computeRouteContentHash(pointsBin);
  const isPublic = obj.isPublic === true;

  return {
    ok: true,
    value: {
      name,
      points: compacted,
      distanceMeters,
      pointsBin,
      contentHash,
      isPublic,
    },
  };
}

export async function createOrFindSharedRoute(
  pool: Pool,
  input: ValidatedSharedRouteInput
): Promise<{ code: string; deduplicated: boolean }> {
  // Fast path: return existing short_code if exact same route geometry was already shared
  const existing = await pool.query<{ short_code: string; is_public: boolean }>(
    `SELECT short_code, is_public
     FROM public.shared_routes
     WHERE content_hash = $1
       AND (expires_at IS NULL OR expires_at > NOW())
     LIMIT 1`,
    [input.contentHash]
  );
  if (existing.rows.length > 0) {
    const row = existing.rows[0];
    if (input.isPublic && !row.is_public) {
      await pool.query(
        `UPDATE public.shared_routes
         SET is_public = TRUE, last_accessed_at = NOW()
         WHERE short_code = $1`,
        [row.short_code]
      );
    }
    return { code: row.short_code, deduplicated: true };
  }

  const start = input.points[0];
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generateShortCode();
    try {
      const inserted = await pool.query<{ short_code: string }>(
        `INSERT INTO public.shared_routes
           (short_code, content_hash, name, distance_meters, point_count, start_lat, start_lng, points_bin, is_public)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (content_hash) DO UPDATE
           SET is_public = public.shared_routes.is_public OR EXCLUDED.is_public,
               last_accessed_at = NOW()
         RETURNING short_code`,
        [
          code,
          input.contentHash,
          input.name,
          input.distanceMeters,
          input.points.length,
          start.lat,
          start.lng,
          input.pointsBin,
          input.isPublic,
        ]
      );
      const savedCode = inserted.rows[0]?.short_code;
      if (savedCode) {
        return { code: savedCode, deduplicated: savedCode !== code };
      }
    } catch (err) {
      const pgErr = err as { code?: string; constraint?: string };
      // Retry only on rare short_code collision (23505 unique_violation on short_code)
      if (pgErr?.code === '23505' && pgErr.constraint?.includes('short_code')) {
        continue;
      }
      throw err;
    }
  }

  throw new Error('Failed to allocate a unique route short code.');
}

export function computeGeoBoundingBox(lat: number, lng: number, radiusKm: number): {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
} {
  const safeRadius = Math.max(1, Math.min(25, radiusKm));
  const latDelta = safeRadius / 111.32;
  const cosLat = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
  const lngDelta = safeRadius / (111.32 * cosLat);
  return {
    minLat: Math.max(-90, lat - latDelta),
    maxLat: Math.min(90, lat + latDelta),
    minLng: Math.max(-180, lng - lngDelta),
    maxLng: Math.min(180, lng + lngDelta),
  };
}

/**
 * Finds lightweight metadata of public routes within `radiusKm` of the user's GPS position.
 * Never loads `points_bin` — full route geometry is fetched lazily only when tapped.
 */
export async function findNearbyPublicRoutes(
  pool: Pool,
  params: { lat: number; lng: number; radiusKm?: number; limit?: number }
): Promise<NearbyPublicRouteItem[]> {
  const radiusKm = Math.max(1, Math.min(25, params.radiusKm ?? 10));
  const limit = Math.max(1, Math.min(20, params.limit ?? 15));
  const box = computeGeoBoundingBox(params.lat, params.lng, radiusKm);

  const res = await pool.query<{
    short_code: string;
    name: string;
    distance_meters: number;
    point_count: number;
    start_lat: number;
    start_lng: number;
    view_count: number;
  }>(
    `SELECT short_code, name, distance_meters, point_count, start_lat, start_lng, view_count
     FROM public.shared_routes
     WHERE is_public = TRUE
       AND expires_at IS NULL
       AND distance_meters >= 500
       AND start_lat BETWEEN $1 AND $2
       AND start_lng BETWEEN $3 AND $4
     ORDER BY view_count DESC, created_at DESC
     LIMIT 60`,
    [box.minLat, box.maxLat, box.minLng, box.maxLng]
  );

  const radiusMeters = radiusKm * 1000;
  const matched: NearbyPublicRouteItem[] = [];
  for (const row of res.rows) {
    const startLat = Number(row.start_lat);
    const startLng = Number(row.start_lng);
    const distFromUser = Math.round(
      calculateHaversineMeters(params.lat, params.lng, startLat, startLng)
    );
    if (distFromUser <= radiusMeters) {
      matched.push({
        code: row.short_code,
        name: row.name,
        distanceMeters: Number(row.distance_meters),
        pointCount: Number(row.point_count),
        startLat,
        startLng,
        distanceFromUserMeters: distFromUser,
        viewCount: Number(row.view_count),
      });
    }
  }

  matched.sort((a, b) => {
    if (a.distanceFromUserMeters !== b.distanceFromUserMeters) {
      return a.distanceFromUserMeters - b.distanceFromUserMeters;
    }
    return b.viewCount - a.viewCount;
  });

  return matched.slice(0, limit);
}

interface DbSharedRouteRow {
  short_code: string;
  name: string;
  distance_meters: number;
  point_count: number;
  start_lat: number;
  start_lng: number;
  points_bin: Buffer;
  view_count: number;
  created_at: Date | string;
}

export async function getSharedRouteByCode(
  pool: Pool,
  code: string,
  options: { incrementView?: boolean } = {}
): Promise<SharedRouteRecord | null> {
  if (!SHORT_CODE_REGEX.test(code)) return null;

  const incrementView = options.incrementView ?? true;
  const res = incrementView
    ? await pool.query<DbSharedRouteRow>(
        `UPDATE public.shared_routes
         SET view_count = view_count + 1,
             last_accessed_at = NOW()
         WHERE short_code = $1
           AND (expires_at IS NULL OR expires_at > NOW())
         RETURNING short_code, name, distance_meters, point_count, start_lat, start_lng, points_bin, view_count, created_at`,
        [code]
      )
    : await pool.query<DbSharedRouteRow>(
        `SELECT short_code, name, distance_meters, point_count, start_lat, start_lng, points_bin, view_count, created_at
         FROM public.shared_routes
         WHERE short_code = $1
           AND (expires_at IS NULL OR expires_at > NOW())
         LIMIT 1`,
        [code]
      );

  const row = res.rows[0];
  if (!row) return null;

  const points = decodePointsFromBinary(row.points_bin);
  if (!points || points.length < 2) return null;

  return {
    code: row.short_code,
    name: row.name,
    distanceMeters: Number(row.distance_meters),
    pointCount: points.length,
    startLat: Number(row.start_lat),
    startLng: Number(row.start_lng),
    points,
    viewCount: Number(row.view_count),
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

export async function getSharedRouteMetaByCode(
  pool: Pool,
  code: string
): Promise<SharedRouteMeta | null> {
  if (!SHORT_CODE_REGEX.test(code)) return null;

  const res = await pool.query<{
    short_code: string;
    name: string;
    distance_meters: number;
    point_count: number;
    view_count: number;
    created_at: Date | string;
  }>(
    `SELECT short_code, name, distance_meters, point_count, view_count, created_at
     FROM public.shared_routes
     WHERE short_code = $1
       AND (expires_at IS NULL OR expires_at > NOW())
     LIMIT 1`,
    [code]
  );

  const row = res.rows[0];
  if (!row) return null;

  return {
    code: row.short_code,
    name: row.name,
    distanceMeters: Number(row.distance_meters),
    pointCount: Number(row.point_count),
    viewCount: Number(row.view_count),
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}
