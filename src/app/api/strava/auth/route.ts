import { NextRequest, NextResponse } from 'next/server';
import { buildStravaAuthorizeUrl, getStravaServerConfig } from '@/lib/server/strava-client';
import {
  STRAVA_STATE_COOKIE,
  buildStateCookieOptions,
  generateOAuthState,
} from '@/lib/server/strava-crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const configRes = getStravaServerConfig();
  if (!configRes.ok) {
    return NextResponse.redirect(new URL('/?strava=not_configured', request.url));
  }

  const state = generateOAuthState();
  const authorizeUrl = buildStravaAuthorizeUrl(configRes.config, state);
  const response = NextResponse.redirect(authorizeUrl);
  response.cookies.set(STRAVA_STATE_COOKIE, state, buildStateCookieOptions());
  return response;
}
