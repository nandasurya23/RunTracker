import { NextRequest, NextResponse } from 'next/server';
import { getDbPool } from '@/lib/server/db';
import { extractClientIp, routeNearbyRateLimiter } from '@/lib/server/rate-limit';
import { findNearbyPublicRoutes } from '@/lib/server/route-shortlink';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const clientIp = extractClientIp(request.headers);
  const limit = routeNearbyRateLimiter.check(clientIp);
  if (!limit.allowed) {
    return NextResponse.json(
      { ok: false, code: 'RATE_LIMITED', message: 'Too many nearby route requests. Please wait.' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const { searchParams } = request.nextUrl;
  const lat = Number(searchParams.get('lat'));
  const lng = Number(searchParams.get('lng'));
  const rawRadius = searchParams.get('radiusKm');
  const radiusKm = rawRadius ? Number(rawRadius) : 10;

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180 ||
    !Number.isFinite(radiusKm) ||
    radiusKm < 1 ||
    radiusKm > 25
  ) {
    return NextResponse.json(
      { ok: false, code: 'INVALID_COORDS', message: 'Valid lat, lng, and radiusKm (1-25) are required.' },
      { status: 400 }
    );
  }

  const pool = getDbPool();
  if (!pool) {
    return NextResponse.json(
      { ok: false, code: 'DB_NOT_CONFIGURED', message: 'Database is not configured.' },
      { status: 503 }
    );
  }

  try {
    const routes = await findNearbyPublicRoutes(pool, { lat, lng, radiusKm, limit: 15 });
    return NextResponse.json(
      {
        ok: true,
        radiusKm,
        routes,
      },
      {
        status: 200,
        headers: { 'Cache-Control': 'private, max-age=30' },
      }
    );
  } catch (err) {
    console.error('[GET /api/routes/nearby] Database error:', err);
    return NextResponse.json(
      { ok: false, code: 'DB_ERROR', message: 'Failed to load nearby routes.' },
      { status: 500 }
    );
  }
}
