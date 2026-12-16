import { NextRequest, NextResponse } from 'next/server';
import { getStravaServerConfig } from '@/lib/server/strava-client';
import { STRAVA_SESSION_COOKIE, decryptStravaSession } from '@/lib/server/strava-crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const configRes = getStravaServerConfig();
  if (!configRes.ok) {
    return NextResponse.json({ configured: false, connected: false }, { status: 200 });
  }

  const rawCookie = request.cookies.get(STRAVA_SESSION_COOKIE)?.value;
  const session = decryptStravaSession(rawCookie, configRes.config.cookieSecret);
  if (!session) {
    return NextResponse.json({ configured: true, connected: false }, { status: 200 });
  }

  return NextResponse.json(
    {
      configured: true,
      connected: true,
      athleteName: session.athleteName,
      scope: session.scope,
    },
    { status: 200 }
  );
}
