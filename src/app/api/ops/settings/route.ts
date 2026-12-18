import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_SESSION_COOKIE,
  decryptAdminSession,
  getAdminServerConfig,
} from '@/lib/server/admin-auth';
import { saveRuntimeAppSettings } from '@/lib/server/app-settings';
import { adminApiRateLimiter, extractClientIp } from '@/lib/server/rate-limit';
import { assertSameOrigin, readBoundedJsonBody } from '@/lib/server/request-security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const originCheck = assertSameOrigin(request, { requireJsonContentType: true });
  if (!originCheck.ok) return originCheck.response;

  const clientIp = extractClientIp(request.headers);
  const limit = adminApiRateLimiter.check(clientIp);
  if (!limit.allowed) {
    return NextResponse.json(
      { ok: false, code: 'RATE_LIMITED', message: 'Too many requests.' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const configRes = getAdminServerConfig();
  if (!configRes.ok) {
    return NextResponse.json({ ok: false, code: 'NOT_FOUND' }, { status: 404 });
  }

  const rawCookie = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  const session = decryptAdminSession(rawCookie, configRes.config.cookieSecret);
  if (!session) {
    return NextResponse.json({ ok: false, code: 'UNAUTHORIZED' }, { status: 401 });
  }

  const parsed = await readBoundedJsonBody(request, 8192);
  if (!parsed.ok) return parsed.response;

  const body = parsed.data && typeof parsed.data === 'object' ? (parsed.data as Record<string, unknown>) : {};
  const saveRes = await saveRuntimeAppSettings({
    stravaCapacityFull: Boolean(body.stravaCapacityFull),
    stravaNoticeId: typeof body.stravaNoticeId === 'string' ? body.stravaNoticeId : '',
    stravaNoticeEn: typeof body.stravaNoticeEn === 'string' ? body.stravaNoticeEn : '',
    announcementEnabled: Boolean(body.announcementEnabled),
    announcementId: typeof body.announcementId === 'string' ? body.announcementId : '',
    announcementEn: typeof body.announcementEn === 'string' ? body.announcementEn : '',
  });

  if (!saveRes.ok) {
    return NextResponse.json(
      { ok: false, code: 'SAVE_FAILED', message: saveRes.message },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, settings: saveRes.settings }, { status: 200 });
}
