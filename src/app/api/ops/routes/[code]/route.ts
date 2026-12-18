import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_SESSION_COOKIE,
  decryptAdminSession,
  getAdminServerConfig,
} from '@/lib/server/admin-auth';
import { getDbPool } from '@/lib/server/db';
import { adminApiRateLimiter, extractClientIp } from '@/lib/server/rate-limit';
import { assertSameOrigin, readBoundedJsonBody } from '@/lib/server/request-security';
import { SHORT_CODE_REGEX } from '@/lib/server/route-shortlink';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  const originCheck = assertSameOrigin(request, { requireJsonContentType: true });
  if (!originCheck.ok) return originCheck.response;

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

  const { code } = await context.params;
  if (!SHORT_CODE_REGEX.test(code)) {
    return NextResponse.json(
      { ok: false, code: 'INVALID_CODE', message: 'Invalid route short code.' },
      { status: 400 }
    );
  }

  const parsed = await readBoundedJsonBody(request, 2048);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data && typeof parsed.data === 'object' ? (parsed.data as Record<string, unknown>) : {};
  const action = body.action === 'delete' ? 'delete' : body.action === 'unpublish' ? 'unpublish' : null;
  if (!action) {
    return NextResponse.json(
      { ok: false, code: 'INVALID_ACTION', message: 'Action must be "unpublish" or "delete".' },
      { status: 400 }
    );
  }

  const pool = getDbPool();
  if (!pool) {
    return NextResponse.json(
      { ok: false, code: 'DB_UNAVAILABLE', message: 'Database is not configured.' },
      { status: 503 }
    );
  }

  try {
    if (action === 'unpublish') {
      await pool.query(
        `UPDATE public.shared_routes SET is_public = FALSE WHERE short_code = $1`,
        [code]
      );
    } else {
      await pool.query(`DELETE FROM public.shared_routes WHERE short_code = $1`, [code]);
    }
    return NextResponse.json({ ok: true, code, action }, { status: 200 });
  } catch {
    return NextResponse.json(
      { ok: false, code: 'DB_ERROR', message: 'Failed to update route.' },
      { status: 500 }
    );
  }
}
