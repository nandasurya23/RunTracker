import { NextRequest, NextResponse } from 'next/server';
import { extractClientIp, stravaDisconnectRateLimiter } from '@/lib/server/rate-limit';
import { assertSameOrigin } from '@/lib/server/request-security';
import { getStravaServerConfig, revokeStravaSession } from '@/lib/server/strava-client';
import {
  STRAVA_SESSION_COOKIE,
  STRAVA_STATE_COOKIE,
  buildClearCookieOptions,
  decryptStravaSession,
} from '@/lib/server/strava-crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const originCheck = assertSameOrigin(request);
  if (!originCheck.ok) return originCheck.response;

  const clientIp = extractClientIp(request.headers);
  const limit = stravaDisconnectRateLimiter.check(clientIp);
  if (!limit.allowed) {
    return NextResponse.json(
      { ok: false, code: 'RATE_LIMITED', message: 'Too many requests. Please wait a moment.' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const configRes = getStravaServerConfig();
  if (configRes.ok) {
    const rawCookie = request.cookies.get(STRAVA_SESSION_COOKIE)?.value;
    const session = decryptStravaSession(rawCookie, configRes.config.cookieSecret);
    if (session) {
      await revokeStravaSession(configRes.config, session);
    }
  }

  const res = NextResponse.json({ ok: true, connected: false }, { status: 200 });
  res.cookies.set(STRAVA_SESSION_COOKIE, '', buildClearCookieOptions());
  res.cookies.set(STRAVA_STATE_COOKIE, '', buildClearCookieOptions());
  return res;
}
