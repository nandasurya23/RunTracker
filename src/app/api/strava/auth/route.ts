import { NextRequest, NextResponse } from 'next/server';
import { extractClientIp, stravaAuthRateLimiter } from '@/lib/server/rate-limit';
import { getRuntimeAppSettings } from '@/lib/server/app-settings';
import { buildStravaAuthorizeUrl, getStravaServerConfig } from '@/lib/server/strava-client';
import {
  STRAVA_STATE_COOKIE,
  buildStateCookieOptions,
  generateOAuthState,
} from '@/lib/server/strava-crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const clientIp = extractClientIp(request.headers);
  const limit = stravaAuthRateLimiter.check(clientIp);
  if (!limit.allowed) {
    return NextResponse.json(
      { ok: false, code: 'RATE_LIMITED', message: 'Too many OAuth attempts. Please wait a moment.' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const configRes = getStravaServerConfig();
  if (!configRes.ok) {
    return NextResponse.redirect(new URL('/?strava=not_configured', request.url));
  }
  const runtimeFlags = await getRuntimeAppSettings();
  if (runtimeFlags.stravaCapacityFull) {
    return NextResponse.redirect(new URL('/?strava=athlete_limit', request.url));
  }

  const state = generateOAuthState();
  const authorizeUrl = buildStravaAuthorizeUrl(configRes.config, state);
  const response = NextResponse.redirect(authorizeUrl);
  response.cookies.set(STRAVA_STATE_COOKIE, state, buildStateCookieOptions());
  return response;
}
