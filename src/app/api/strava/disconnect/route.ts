import { NextRequest, NextResponse } from 'next/server';
import { deauthorizeStravaToken, getStravaServerConfig } from '@/lib/server/strava-client';
import {
  STRAVA_SESSION_COOKIE,
  STRAVA_STATE_COOKIE,
  buildClearCookieOptions,
  decryptStravaSession,
} from '@/lib/server/strava-crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const configRes = getStravaServerConfig();
  if (configRes.ok) {
    const rawCookie = request.cookies.get(STRAVA_SESSION_COOKIE)?.value;
    const session = decryptStravaSession(rawCookie, configRes.config.cookieSecret);
    if (session) {
      await deauthorizeStravaToken(session.accessToken);
    }
  }

  const res = NextResponse.json({ ok: true, connected: false }, { status: 200 });
  res.cookies.set(STRAVA_SESSION_COOKIE, '', buildClearCookieOptions());
  res.cookies.set(STRAVA_STATE_COOKIE, '', buildClearCookieOptions());
  return res;
}
