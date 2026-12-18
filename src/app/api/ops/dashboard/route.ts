import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_SESSION_COOKIE,
  decryptAdminSession,
  getAdminServerConfig,
} from '@/lib/server/admin-auth';
import { getRuntimeAppSettings } from '@/lib/server/app-settings';
import { getDbPool, isDatabaseConfigured } from '@/lib/server/db';
import { adminApiRateLimiter, extractClientIp } from '@/lib/server/rate-limit';
import { getStravaServerConfig, isStravaCapacityFull } from '@/lib/server/strava-client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const clientIp = extractClientIp(request.headers);
  const limit = adminApiRateLimiter.check(clientIp);
  if (!limit.allowed) {
    return NextResponse.json(
      { ok: false, code: 'RATE_LIMITED', message: 'Too many requests.' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const configRes = getAdminServerConfig();
  if (!configRes.ok) {
    return NextResponse.json({ ok: false, code: 'NOT_FOUND' }, { status: 404 });
  }

  const rawCookie = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  const session = decryptAdminSession(rawCookie, configRes.config.cookieSecret);
  if (!session) {
    return NextResponse.json({ ok: false, code: 'UNAUTHORIZED' }, { status: 401 });
  }

  const settings = await getRuntimeAppSettings({ bypassCache: true });
  const stravaConfig = getStravaServerConfig();
  const dbConfigured = isDatabaseConfigured();
  const pool = getDbPool();

  let dbConnected = false;
  let totalRoutes = 0;
  let publicRoutesCount = 0;
  let privateRoutesCount = 0;
  let routesLast7d = 0;
  let publicRoutes: Array<{
    shortCode: string;
    name: string;
    distanceMeters: number;
    viewCount: number;
    createdAt: string;
  }> = [];

  if (pool) {
    try {
      const statsRes = await pool.query<{
        total_count: string;
        public_count: string;
        recent_count: string;
      }>(
        `SELECT
           COUNT(*)::text AS total_count,
           COUNT(*) FILTER (WHERE is_public = TRUE)::text AS public_count,
           COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::text AS recent_count
         FROM public.shared_routes`
      );
      const row = statsRes.rows[0];
      dbConnected = true;
      totalRoutes = Number(row?.total_count || 0);
      publicRoutesCount = Number(row?.public_count || 0);
      privateRoutesCount = Math.max(0, totalRoutes - publicRoutesCount);
      routesLast7d = Number(row?.recent_count || 0);

      const listRes = await pool.query<{
        short_code: string;
        name: string;
        distance_meters: number;
        view_count: number;
        created_at: Date | string;
      }>(
        `SELECT short_code, name, distance_meters, view_count, created_at
         FROM public.shared_routes
         WHERE is_public = TRUE
         ORDER BY created_at DESC
         LIMIT 30`
      );
      publicRoutes = listRes.rows.map((r) => ({
        shortCode: r.short_code,
        name: r.name,
        distanceMeters: Number(r.distance_meters || 0),
        viewCount: Number(r.view_count || 0),
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
      }));
    } catch {
      dbConnected = false;
    }
  }

  return NextResponse.json(
    {
      ok: true,
      settings,
      envStravaCapacityOverride: isStravaCapacityFull(),
      health: {
        dbConfigured,
        dbConnected,
        stravaConfigured: stravaConfig.ok,
        totalRoutes,
        publicRoutesCount,
        privateRoutesCount,
        routesLast7d,
      },
      publicRoutes,
    },
    { status: 200 }
  );
}
