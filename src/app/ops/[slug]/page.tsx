import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import {
  ADMIN_SESSION_COOKIE,
  decryptAdminSession,
  getAdminServerConfig,
  verifyAdminSlug,
} from '@/lib/server/admin-auth';
import { AdminDashboardClient } from './AdminDashboardClient';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'PACELINE Ops',
  robots: { index: false, follow: false },
};

interface OpsPageProps {
  params: Promise<{ slug: string }>;
}

export default async function OpsPage({ params }: OpsPageProps) {
  const configRes = getAdminServerConfig();
  if (!configRes.ok) {
    notFound();
  }

  const { slug } = await params;
  if (!verifyAdminSlug(slug, configRes.config.pathSlug)) {
    notFound();
  }

  const cookieStore = await cookies();
  const rawCookie = cookieStore.get(ADMIN_SESSION_COOKIE)?.value;
  const session = decryptAdminSession(rawCookie, configRes.config.cookieSecret);

  return <AdminDashboardClient slug={slug} initialAuthenticated={Boolean(session)} />;
}
