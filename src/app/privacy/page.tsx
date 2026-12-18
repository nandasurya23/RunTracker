import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Privacy Policy — PACELINE',
  description:
    'How PACELINE handles local workout data, optional Strava activity uploads, encrypted session cookies, and data deletion.',
};

const SECTION_STYLE: React.CSSProperties = {
  marginBottom: 24,
  padding: 20,
  borderRadius: 16,
  background: '#14171c',
  border: '1px solid rgba(255, 255, 255, 0.08)',
};

const HEADING_STYLE: React.CSSProperties = {
  fontSize: 17,
  fontWeight: 700,
  color: '#f8fafc',
  marginBottom: 10,
};

const BODY_STYLE: React.CSSProperties = {
  fontSize: 14,
  lineHeight: 1.65,
  color: '#cbd5e1',
  margin: 0,
};

const LIST_STYLE: React.CSSProperties = {
  fontSize: 14,
  lineHeight: 1.65,
  color: '#cbd5e1',
  margin: '8px 0 0 0',
  paddingLeft: 20,
};

export default function PrivacyPolicyPage() {
  return (
    <main
      style={{
        minHeight: '100dvh',
        background: '#0a0b0d',
        color: '#f8fafc',
        padding: '28px 16px 56px',
      }}
    >
      <div style={{ maxWidth: 720, margin: '0 auto' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            marginBottom: 24,
            flexWrap: 'wrap',
          }}
        >
          <Link
            href="/"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '8px 14px',
              borderRadius: 10,
              background: '#14171c',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              color: '#f8fafc',
              fontSize: 13,
              fontWeight: 600,
              textDecoration: 'none',
            }}
          >
            ← Back to PACELINE
          </Link>
          <span style={{ fontSize: 12, color: '#94a3b8' }}>Last updated: December 18, 2026</span>
        </div>

        <header style={{ marginBottom: 24 }}>
          <h1 style={{ fontSize: 28, fontWeight: 800, letterSpacing: '-0.02em', margin: '0 0 8px' }}>
            PACELINE Privacy Policy
          </h1>
          <p style={{ ...BODY_STYLE, color: '#94a3b8' }}>
            PACELINE is a free, zero-account running audio coach and GPS pacing companion PWA. Your
            workout history stays on your device by default.
          </p>
        </header>

        <section style={SECTION_STYLE}>
          <h2 style={HEADING_STYLE}>1. Local-First Workout Data (On Your Device)</h2>
          <p style={BODY_STYLE}>
            PACELINE does not require registration, login, or a cloud account. Your recorded GPS
            routes, splits, pace metrics, training plans, shoe rotation logs, and app preferences are
            stored locally in your browser&apos;s IndexedDB and localStorage. PACELINE does not run
            third-party advertising SDKs or behavioral analytics trackers.
          </p>
        </section>

        <section style={SECTION_STYLE}>
          <h2 style={HEADING_STYLE}>2. Optional Strava Integration</h2>
          <p style={BODY_STYLE}>
            Connecting your Strava account is completely optional. PACELINE acts as an{' '}
            <strong>upload-only companion</strong> for your own recorded workouts:
          </p>
          <ul style={LIST_STYLE}>
            <li>
              <strong>Minimal Permission Scope:</strong> PACELINE requests only the{' '}
              <code>activity:write</code> OAuth scope so it can upload your saved GPS workouts (TCX
              files with splits and elevation) to your own Strava account.
            </li>
            <li>
              <strong>No Reading or Sharing of Strava Data:</strong> PACELINE does not fetch, cache,
              aggregate, or display other athletes&apos; Strava activities, leaderboards, or profile
              data.
            </li>
            <li>
              <strong>Encrypted Stateless Session Cookie:</strong> Upon OAuth authorization, your
              Strava access token, refresh token, and basic athlete identifier/name are encrypted
              using <strong>AES-256-GCM</strong> and stored exclusively in an{' '}
              <code>HttpOnly</code>, <code>Secure</code>, <code>SameSite=Lax</code> cookie (
              <code>paceline_strava</code>) scoped to <code>/api/strava</code>. JavaScript in the
              browser cannot read your Strava tokens, and PACELINE stores{' '}
              <strong>zero Strava tokens or Strava data in any server database</strong>.
            </li>
            <li>
              <strong>No Selling Data &amp; No AI/ML Training:</strong> PACELINE never sells, rents,
              or distributes athlete data, and never uses any Strava data to train, fine-tune, or
              operate artificial intelligence or machine learning models.
            </li>
          </ul>
        </section>

        <section style={SECTION_STYLE}>
          <h2 style={HEADING_STYLE}>3. Disconnecting Strava &amp; Deleting Your Data</h2>
          <ul style={LIST_STYLE}>
            <li>
              <strong>Disconnect from PACELINE:</strong> Open <em>Settings → Device → Strava Companion
              Sync</em> and tap <strong>Disconnect Strava</strong>. PACELINE revokes your OAuth token
              directly with Strava (<code>POST https://www.strava.com/oauth/revoke</code>) and
              immediately clears your encrypted session cookie.
            </li>
            <li>
              <strong>Revoke from Strava:</strong> You may also revoke PACELINE at any time in your
              Strava account under <em>Settings → My Apps</em>.
            </li>
            <li>
              <strong>Delete Local Workout Data:</strong> You can delete individual saved runs in
              PACELINE&apos;s History screen or clear all local data at any time via your
              browser&apos;s site storage settings.
            </li>
          </ul>
        </section>

        <section style={SECTION_STYLE}>
          <h2 style={HEADING_STYLE}>4. Optional Route Shortlinks &amp; Map Services</h2>
          <ul style={LIST_STYLE}>
            <li>
              <strong>Shared Routes:</strong> If you explicitly share a custom route via a shortlink
              (<code>/r/[code]</code>), only the route name, distance, and compressed coordinates are
              stored to serve that link. Shared routes are private by default unless you opt in to
              list a route in the Nearby (10 km) directory. No Strava data or personal account
              identifiers are attached to shared routes.
            </li>
            <li>
              <strong>Maps &amp; Snap-to-Road:</strong> When online, map tiles are loaded directly
              from OpenStreetMap (<code>tile.openstreetmap.org</code>) and optional route snapping
              uses OSRM (<code>routing.openstreetmap.de</code>).
            </li>
          </ul>
        </section>

        <section style={SECTION_STYLE}>
          <h2 style={HEADING_STYLE}>5. Disclaimer &amp; Contact</h2>
          <p style={BODY_STYLE}>
            PACELINE is an independent running companion application and is not sponsored by,
            endorsed by, or officially affiliated with Strava, Inc. For privacy questions or data
            requests, please contact the PACELINE developer via the support channel listed on the
            application repository or Strava app directory.
          </p>
        </section>
      </div>
    </main>
  );
}
