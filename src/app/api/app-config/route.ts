import { NextResponse } from 'next/server';
import { getRuntimeAppSettings } from '@/lib/server/app-settings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const settings = await getRuntimeAppSettings();
  const hasMessage = Boolean(settings.announcementId || settings.announcementEn);
  return NextResponse.json(
    {
      announcement: {
        enabled: settings.announcementEnabled && hasMessage,
        id: settings.announcementId,
        en: settings.announcementEn,
        updatedAt: settings.updatedAt,
      },
    },
    { status: 200 }
  );
}
