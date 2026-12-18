import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_SESSION_COOKIE,
  buildAdminSessionCookieOptions,
  encryptAdminSession,
  getAdminServerConfig,
  verifyAdminPassword,
  verifyAdminSlug,
} from '@/lib/server/admin-auth';
import { adminLoginRateLimiter, extractClientIp } from '@/lib/server/rate-limit';
import { assertSameOrigin, readBoundedJsonBody } from '@/lib/server/request-security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const originCheck = assertSameOrigin(request, { requireJsonContentType: true });
  if (!originCheck.ok) return originCheck.response;

  const clientIp = extractClientIp(request.headers);
  const limit = adminLoginRateLimiter.check(clientIp);
  if (!limit.allowed) {
    return NextResponse.json(
      { ok: false, code: 'RATE_LIMITED', message: 'Too many login attempts. Try again later.' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const configRes = getAdminServerConfig();
  if (!configRes.ok) {
    return NextResponse.json({ ok: false, code: 'NOT_FOUND', message: 'Not found.' }, { status: 404 });
  }

  const parsed = await readBoundedJsonBody(request, 4096);
  if (!parsed.ok) return parsed.response;

  const body = parsed.data && typeof parsed.data === 'object' ? (parsed.data as Record<string, unknown>) : {};
  const slug = typeof body.slug === 'string' ? body.slug : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!verifyAdminSlug(slug, configRes.config.pathSlug)) {
    return NextResponse.json({ ok: false, code: 'NOT_FOUND', message: 'Not found.' }, { status: 404 });
  }

  if (!verifyAdminPassword(password, configRes.config.password)) {
    return NextResponse.json(
      { ok: false, code: 'INVALID_CREDENTIALS', message: 'Invalid passphrase.' },
      { status: 401 }
    );
  }

  const token = encryptAdminSession(configRes.config.cookieSecret);
  const res = NextResponse.json({ ok: true }, { status: 200 });
  res.cookies.set(ADMIN_SESSION_COOKIE, token, buildAdminSessionCookieOptions());
  return res;
}
