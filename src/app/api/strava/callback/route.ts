import { NextRequest, NextResponse } from 'next/server';
import {
  STRAVA_REQUIRED_SCOPE,
  exchangeStravaAuthCode,
  getStravaServerConfig,
} from '@/lib/server/strava-client';
import {
  STRAVA_SESSION_COOKIE,
  STRAVA_STATE_COOKIE,
  buildClearCookieOptions,
  buildSessionCookieOptions,
  encryptStravaSession,
  timingSafeEqualStrings,
} from '@/lib/server/strava-crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function redirectWithStatus(request: NextRequest, status: string): NextResponse {
  const res = NextResponse.redirect(new URL(`/?strava=${encodeURIComponent(status)}`, request.url));
  res.cookies.set(STRAVA_STATE_COOKIE, '', buildClearCookieOptions());
  return res;
}

export async function GET(request: NextRequest) {
  const configRes = getStravaServerConfig();
  if (!configRes.ok) {
    return redirectWithStatus(request, 'not_configured');
  }

  const { searchParams } = request.nextUrl;
  const oauthError = searchParams.get('error');
  if (oauthError) {
    return redirectWithStatus(request, oauthError === 'access_denied' ? 'denied' : 'oauth_error');
  }

  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const expectedState = request.cookies.get(STRAVA_STATE_COOKIE)?.value;

  if (!code || !timingSafeEqualStrings(state, expectedState)) {
    return redirectWithStatus(request, 'invalid_state');
  }

  const grantedScope = searchParams.get('scope') || '';
  const scopeList = grantedScope.split(',').map((s) => s.trim());
  if (!scopeList.includes(STRAVA_REQUIRED_SCOPE)) {
    return redirectWithStatus(request, 'missing_scope');
  }

  const exchange = await exchangeStravaAuthCode(configRes.config, code, grantedScope);
  if (!exchange.ok) {
    return redirectWithStatus(request, exchange.code === 'RATE_LIMITED' ? 'rate_limited' : 'token_error');
  }

  const encrypted = encryptStravaSession(exchange.session, configRes.config.cookieSecret);
  const res = redirectWithStatus(request, 'connected');
  res.cookies.set(STRAVA_SESSION_COOKIE, encrypted, buildSessionCookieOptions());
  return res;
}
