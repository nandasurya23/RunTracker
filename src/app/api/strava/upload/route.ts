import { NextRequest, NextResponse } from 'next/server';
import {
  ensureFreshStravaSession,
  getStravaServerConfig,
  uploadActivityToStrava,
  validateStravaUploadInput,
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

export async function POST(request: NextRequest) {
  const configRes = getStravaServerConfig();
  if (!configRes.ok) {
    return NextResponse.json(
      { ok: false, code: 'NOT_CONFIGURED', message: 'Strava integration is not configured on the server.' },
      { status: 503 }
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, code: 'INVALID_PAYLOAD', message: 'Malformed JSON body.' },
      { status: 400 }
    );
  }

  const validated = validateStravaUploadInput(body);
  if (!validated.ok) {
    return NextResponse.json(
      { ok: false, code: 'INVALID_PAYLOAD', message: validated.message },
      { status: 400 }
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

  const uploadRes = await uploadActivityToStrava(fresh.session.accessToken, validated.value);
  if (!uploadRes.ok) {
    const res = NextResponse.json(
      { ok: false, code: uploadRes.code, message: uploadRes.message },
      { status: uploadRes.httpStatus }
    );
    if (uploadRes.code === 'RECONNECT_REQUIRED') {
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

  const res = NextResponse.json({ ok: true, upload: uploadRes.upload }, { status: 201 });
  if (fresh.refreshed) {
    res.cookies.set(
      STRAVA_SESSION_COOKIE,
      encryptStravaSession(fresh.session, configRes.config.cookieSecret),
      buildSessionCookieOptions()
    );
  }
  return res;
}
