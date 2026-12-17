import { NextRequest, NextResponse } from 'next/server';
import { getDbPool } from '@/lib/server/db';
import { extractClientIp, routeCreateRateLimiter } from '@/lib/server/rate-limit';
import { assertSameOrigin, readBoundedJsonBody } from '@/lib/server/request-security';
import {
  createOrFindSharedRoute,
  validateCreateSharedRouteInput,
} from '@/lib/server/route-shortlink';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 256 * 1024; // 256 KB

export async function POST(request: NextRequest) {
  const originCheck = assertSameOrigin(request, { requireJsonContentType: true });
  if (!originCheck.ok) return originCheck.response;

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

  const clientIp = extractClientIp(request.headers);
  const limit = routeCreateRateLimiter.check(clientIp);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        ok: false,
        code: 'RATE_LIMITED',
        message: 'Too many route links created. Please wait a moment.',
      },
      {
        status: 429,
        headers: { 'Retry-After': String(limit.retryAfterSec) },
      }
    );
  }

  const parsedBody = await readBoundedJsonBody(request, MAX_BODY_BYTES);
  if (!parsedBody.ok) return parsedBody.response;

  const validated = validateCreateSharedRouteInput(parsedBody.data);
  if (!validated.ok) {
    return NextResponse.json(
      { ok: false, code: 'INVALID_PAYLOAD', message: validated.message },
      { status: 400 }
    );
  }

  try {
    const { code, deduplicated } = await createOrFindSharedRoute(pool, validated.value);
    const shortPath = `/r/${code}`;
    return NextResponse.json(
      {
        ok: true,
        code,
        shortPath,
        deduplicated,
        distanceMeters: validated.value.distanceMeters,
        pointCount: validated.value.points.length,
        storedBytes: validated.value.pointsBin.length,
      },
      { status: deduplicated ? 200 : 201 }
    );
  } catch (err) {
    console.error('[POST /api/routes] Database error:', err);
    return NextResponse.json(
      { ok: false, code: 'DB_ERROR', message: 'Failed to save shared route.' },
      { status: 500 }
    );
  }
}
