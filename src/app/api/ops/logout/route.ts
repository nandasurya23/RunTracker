import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_SESSION_COOKIE, buildClearAdminCookieOptions } from '@/lib/server/admin-auth';
import { assertSameOrigin } from '@/lib/server/request-security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const originCheck = assertSameOrigin(request);
  if (!originCheck.ok) return originCheck.response;

  const res = NextResponse.json({ ok: true }, { status: 200 });
  res.cookies.set(ADMIN_SESSION_COOKIE, '', buildClearAdminCookieOptions());
  return res;
}
