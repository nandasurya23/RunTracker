import { NextRequest, NextResponse } from 'next/server';
import { getDbPool } from '@/lib/server/db';
import {
  extractClientIp,
  routeReadRateLimiter,
  routeViewCooldownLimiter,
} from '@/lib/server/rate-limit';
import { getSharedRouteByCode, SHORT_CODE_REGEX } from '@/lib/server/route-shortlink';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  const clientIp = extractClientIp(request.headers);
  const limit = routeReadRateLimiter.check(clientIp);
  if (!limit.allowed) {
    return NextResponse.json(
      { ok: false, code: 'RATE_LIMITED', message: 'Too many requests. Please wait a moment.' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const { code } = await context.params;
  if (!SHORT_CODE_REGEX.test(code)) {
    return NextResponse.json(
      { ok: false, code: 'INVALID_CODE', message: 'Invalid route short code.' },
      { status: 400 }
    );
  }

  const pool = getDbPool();
  if (!pool) {
    return NextResponse.json(
      {
        ok: false,
        code: 'DB_NOT_CONFIGURED',
        message: 'Shortlink database is not configured on this server.',
      },
      { status: 503 }
    );
  }

  try {
    // Only write view_count once per IP+code every 5 minutes to prevent write amplification & row lock contention
    const shouldIncrementView = routeViewCooldownLimiter.check(`${clientIp}:${code}`).allowed;
    const route = await getSharedRouteByCode(pool, code, { incrementView: shouldIncrementView });
    if (!route) {
      return NextResponse.json(
        { ok: false, code: 'NOT_FOUND', message: 'Shared route not found or expired.' },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        route: {
          code: route.code,
          name: route.name,
          distanceMeters: route.distanceMeters,
          rawPointCount: route.pointCount,
          points: route.points,
          viewCount: route.viewCount,
          createdAt: route.createdAt,
        },
      },
      {
        status: 200,
        headers: {
          'Cache-Control': 'private, max-age=60',
        },
      }
    );
  } catch (err) {
    console.error('[GET /api/routes/[code]] Database error:', err);
    return NextResponse.json(
      { ok: false, code: 'DB_ERROR', message: 'Failed to load shared route.' },
      { status: 500 }
    );
  }
}
