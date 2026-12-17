import { cache } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getDbPool } from '@/lib/server/db';
import { getSharedRouteMetaByCode, SHORT_CODE_REGEX } from '@/lib/server/route-shortlink';
import { ShortRouteRedirect } from './ShortRouteRedirect';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface ShortRoutePageProps {
  params: Promise<{ code: string }>;
}

const loadRouteMeta = cache(async (code: string) => {
  if (!SHORT_CODE_REGEX.test(code)) return null;
  const pool = getDbPool();
  if (!pool) return null;
  try {
    return await getSharedRouteMetaByCode(pool, code);
  } catch {
    return null;
  }
});

function formatKm(meters: number): string {
  return (Math.max(0, meters) / 1000).toFixed(2);
}

export async function generateMetadata({ params }: ShortRoutePageProps): Promise<Metadata> {
  const { code } = await params;
  const meta = await loadRouteMeta(code);
  if (!meta) {
    return {
      title: 'Route Not Found — PACELINE',
      robots: { index: false, follow: false },
    };
  }

  const km = formatKm(meta.distanceMeters);
  const title = `${meta.name} (${km} km) — PACELINE`;
  const description = `Open this ${km} km running route in PACELINE to view the map, export GPX, or run it live with Audio Coach.`;
  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: {
      title,
      description,
      type: 'website',
      images: [{ url: '/icon-512.png', width: 512, height: 512, alt: 'PACELINE' }],
    },
    twitter: {
      card: 'summary',
      title,
      description,
    },
  };
}

export default async function ShortRoutePage({ params }: ShortRoutePageProps) {
  const { code } = await params;
  const meta = await loadRouteMeta(code);

  if (!meta) {
    return (
      <main
        style={{
          minHeight: '100dvh',
          display: 'grid',
          placeItems: 'center',
          padding: 24,
          background: '#0a0b0d',
          color: '#f8fafc',
          textAlign: 'center',
        }}
      >
        <div style={{ maxWidth: 360 }}>
          <h1 style={{ fontSize: 22, fontWeight: 800, marginBottom: 8 }}>
            Route Not Found
          </h1>
          <p style={{ color: '#94a3b8', fontSize: 14, lineHeight: 1.5, marginBottom: 20 }}>
            This PACELINE route link is invalid or has expired.
          </p>
          <Link
            href="/"
            style={{
              display: 'inline-block',
              padding: '12px 20px',
              borderRadius: 12,
              background: '#00dc82',
              color: '#05120c',
              fontWeight: 700,
              textDecoration: 'none',
            }}
          >
            Open PACELINE
          </Link>
        </div>
      </main>
    );
  }

  const targetHref = `/?r=${encodeURIComponent(meta.code)}`;

  // Opsi A: Serve rich OpenGraph metadata to crawlers, then immediately open the route in PACELINE
  return (
    <main
      style={{
        minHeight: '100dvh',
        display: 'grid',
        placeItems: 'center',
        padding: 24,
        background: '#0a0b0d',
        color: '#f8fafc',
        textAlign: 'center',
      }}
    >
      <meta httpEquiv="refresh" content={`0;url=${targetHref}`} />
      <ShortRouteRedirect targetHref={targetHref} />
      <div style={{ maxWidth: 360 }}>
        <p style={{ color: '#00dc82', fontSize: 12, fontWeight: 800, letterSpacing: '0.08em' }}>
          PACELINE ROUTE · {formatKm(meta.distanceMeters)} KM
        </p>
        <h1 style={{ fontSize: 22, fontWeight: 800, margin: '8px 0 12px' }}>{meta.name}</h1>
        <p style={{ color: '#94a3b8', fontSize: 14, marginBottom: 20 }}>
          Opening route in PACELINE…
        </p>
        <a
          href={targetHref}
          style={{
            display: 'inline-block',
            padding: '12px 20px',
            borderRadius: 12,
            background: '#00dc82',
            color: '#05120c',
            fontWeight: 700,
            textDecoration: 'none',
          }}
        >
          Open Route Now
        </a>
      </div>
    </main>
  );
}
