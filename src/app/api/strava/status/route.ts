import { NextRequest, NextResponse } from 'next/server';
import { getRuntimeAppSettings } from '@/lib/server/app-settings';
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
    const runtimeFlags = await getRuntimeAppSettings();
    return NextResponse.json(
      {
        configured: true,
        connected: false,
        capacityFull: runtimeFlags.stravaCapacityFull,
        capacityNoticeId: runtimeFlags.stravaNoticeId || undefined,
        capacityNoticeEn: runtimeFlags.stravaNoticeEn || undefined,
      },
      { status: 200 }
    );
  }

  return NextResponse.json(
    {
      configured: true,
      connected: true,
      capacityFull: false,
      athleteName: session.athleteName,
      scope: session.scope,
    },
    { status: 200 }
  );
}
