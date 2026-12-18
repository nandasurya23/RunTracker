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

function resolveRedirectBase(request: NextRequest, redirectUri?: string): string {
  if (redirectUri) {
    try {
      return new URL(redirectUri).origin;
    } catch {
      // Fall back to request.url if redirectUri is malformed
    }
  }
  return request.url;
}

function redirectWithStatus(
  request: NextRequest,
  status: string,
  redirectUri?: string
): NextResponse {
  const base = resolveRedirectBase(request, redirectUri);
  const res = NextResponse.redirect(new URL(`/?strava=${encodeURIComponent(status)}`, base));
  res.cookies.set(STRAVA_STATE_COOKIE, '', buildClearCookieOptions());
  return res;
}

export async function GET(request: NextRequest) {
  const configRes = getStravaServerConfig();
  if (!configRes.ok) {
    return redirectWithStatus(request, 'not_configured');
  }
  const safeRedirectUri = configRes.config.redirectUri;

  const { searchParams } = request.nextUrl;
  const oauthError = searchParams.get('error');
  if (oauthError) {
    return redirectWithStatus(
      request,
      oauthError === 'access_denied' ? 'denied' : 'oauth_error',
      safeRedirectUri
    );
  }

  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const expectedState = request.cookies.get(STRAVA_STATE_COOKIE)?.value;

  if (!code || !timingSafeEqualStrings(state, expectedState)) {
    return redirectWithStatus(request, 'invalid_state', safeRedirectUri);
  }

  const grantedScope = searchParams.get('scope') || '';
  const scopeList = grantedScope.split(',').map((s) => s.trim());
  if (!scopeList.includes(STRAVA_REQUIRED_SCOPE)) {
    return redirectWithStatus(request, 'missing_scope', safeRedirectUri);
  }

  const exchange = await exchangeStravaAuthCode(configRes.config, code, grantedScope);
  if (!exchange.ok) {
    return redirectWithStatus(
      request,
      exchange.code === 'RATE_LIMITED'
        ? 'rate_limited'
        : exchange.code === 'ATHLETE_LIMIT_REACHED'
          ? 'athlete_limit'
          : 'token_error',
      safeRedirectUri
    );
  }

  const encrypted = encryptStravaSession(exchange.session, configRes.config.cookieSecret);
  const res = redirectWithStatus(request, 'connected', safeRedirectUri);
  res.cookies.set(STRAVA_SESSION_COOKIE, encrypted, buildSessionCookieOptions());
  return res;
}
