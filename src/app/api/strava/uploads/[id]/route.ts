import { NextRequest, NextResponse } from 'next/server';
import { extractClientIp, stravaStatusRateLimiter } from '@/lib/server/rate-limit';
import {
  ensureFreshStravaSession,
  fetchStravaUploadStatus,
  getStravaServerConfig,
} from '@/lib/server/strava-client';
import {
  STRAVA_SESSION_COOKIE,
  buildClearCookieOptions,
  buildSessionCookieOptions,
  decryptStravaSession,
  encryptStravaSession,
} from '@/lib/server/strava-crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const clientIp = extractClientIp(request.headers);
  const limit = stravaStatusRateLimiter.check(clientIp);
  if (!limit.allowed) {
    return NextResponse.json(
      { ok: false, code: 'RATE_LIMITED', message: 'Too many status requests. Please wait a moment.' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const configRes = getStravaServerConfig();
  if (!configRes.ok) {
    return NextResponse.json(
      { ok: false, code: 'NOT_CONFIGURED', message: 'Strava integration is not configured on the server.' },
      { status: 503 }
    );
  }

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) {
    return NextResponse.json(
      { ok: false, code: 'INVALID_PAYLOAD', message: 'Invalid upload id.' },
      { status: 400 }
    );
  }
  const uploadId = Number(id);
  if (!Number.isSafeInteger(uploadId) || uploadId <= 0) {
    return NextResponse.json(
      { ok: false, code: 'INVALID_PAYLOAD', message: 'Invalid upload id.' },
      { status: 400 }
    );
  }

  const rawCookie = request.cookies.get(STRAVA_SESSION_COOKIE)?.value;
  const session = decryptStravaSession(rawCookie, configRes.config.cookieSecret);
  if (!session) {
    return NextResponse.json(
      { ok: false, code: 'NOT_CONNECTED', message: 'Strava is not connected on this device.' },
      { status: 401 }
    );
  }

  const fresh = await ensureFreshStravaSession(configRes.config, session);
  if (!fresh.ok) {
    const status = fresh.code === 'RECONNECT_REQUIRED' ? 401 : fresh.code === 'RATE_LIMITED' ? 429 : 502;
    const res = NextResponse.json(
      { ok: false, code: fresh.code, message: fresh.message },
      { status }
    );
    if (fresh.code === 'RECONNECT_REQUIRED') {
      res.cookies.set(STRAVA_SESSION_COOKIE, '', buildClearCookieOptions());
    }
    return res;
  }

  const statusRes = await fetchStravaUploadStatus(fresh.session.accessToken, uploadId);
  if (!statusRes.ok) {
    const res = NextResponse.json(
      { ok: false, code: statusRes.code, message: statusRes.message },
      { status: statusRes.httpStatus }
    );
    if (statusRes.code === 'RECONNECT_REQUIRED') {
      res.cookies.set(STRAVA_SESSION_COOKIE, '', buildClearCookieOptions());
    } else if (fresh.refreshed) {
      res.cookies.set(
        STRAVA_SESSION_COOKIE,
        encryptStravaSession(fresh.session, configRes.config.cookieSecret),
        buildSessionCookieOptions()
      );
    }
    return res;
  }

  const res = NextResponse.json({ ok: true, upload: statusRes.upload }, { status: 200 });
  if (fresh.refreshed) {
    res.cookies.set(
      STRAVA_SESSION_COOKIE,
      encryptStravaSession(fresh.session, configRes.config.cookieSecret),
      buildSessionCookieOptions()
    );
  }
  return res;
}
