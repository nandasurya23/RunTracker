import { ImageResponse } from 'next/og';

export const runtime = 'nodejs';
export const contentType = 'image/png';
export const size = { width: 1200, height: 630 };
export const alt = 'PACELINE — Running Audio Coach & Pacing Companion';

const HIGHLIGHTS = [
  'Offline Neural Voice (ID & EN)',
  'Race Day Pacing (5K–42K)',
  'Run-Walk, Intervals & Tempo',
  'Route Builder, GPX & Story Studio',
];

export default function RootOpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'stretch',
          justifyContent: 'space-between',
          background: 'linear-gradient(135deg, #070a0f 0%, #0f1722 58%, #091614 100%)',
          color: '#f8fafc',
          padding: 56,
          fontFamily: 'sans-serif',
        }}
      >
        {/* Left column: Brand, headline, feature pills, bottom tagline */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            width: 720,
            paddingRight: 32,
          }}
        >
          {/* Brand header */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <div
              style={{
                width: 56,
                height: 56,
                borderRadius: 16,
                background: 'linear-gradient(135deg, #11161d 0%, #07090c 100%)',
                border: '2px solid #1f2937',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <svg width="38" height="38" viewBox="0 0 512 512">
                <path
                  d="M84 368 L428 368"
                  fill="none"
                  stroke="#1e293b"
                  strokeWidth="18"
                  strokeLinecap="round"
                />
                <path
                  d="M112 368 L178 268 L244 312 L340 156 L396 196"
                  fill="none"
                  stroke="#00dc82"
                  strokeWidth="44"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="112" cy="368" r="24" fill="#f8fafc" />
                <circle cx="396" cy="196" r="28" fill="#00dc82" stroke="#f8fafc" strokeWidth="10" />
              </svg>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span
                style={{
                  fontSize: 28,
                  fontWeight: 800,
                  letterSpacing: '0.14em',
                  color: '#f8fafc',
                }}
              >
                PACELINE
              </span>
              <span
                style={{
                  fontSize: 15,
                  fontWeight: 600,
                  letterSpacing: '0.08em',
                  color: '#00dc82',
                }}
              >
                PHONE-ONLY RUNNING COACH PWA
              </span>
            </div>
          </div>

          {/* Main title & subtitle */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div
              style={{
                fontSize: 52,
                fontWeight: 800,
                lineHeight: 1.08,
                letterSpacing: '-0.02em',
                color: '#ffffff',
              }}
            >
              Running Audio Coach &amp; Pacing Companion
            </div>
            <div
              style={{
                fontSize: 22,
                lineHeight: 1.4,
                color: '#94a3b8',
              }}
            >
              Pelatih suara offline langsung dari HP — tanpa jam mahal, tanpa akun, gratis &amp; ringan.
            </div>
          </div>

          {/* Feature pills */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {HIGHLIGHTS.map((label) => (
              <div
                key={label}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  padding: '9px 16px',
                  borderRadius: 999,
                  background: 'rgba(0, 220, 130, 0.12)',
                  border: '1px solid rgba(0, 220, 130, 0.34)',
                  color: '#a7f3d0',
                  fontSize: 16,
                  fontWeight: 600,
                }}
              >
                {label}
              </div>
            ))}
          </div>

          {/* Footer badge */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, color: '#cbd5e1', fontSize: 17 }}>
            <span style={{ color: '#00dc82', fontWeight: 800 }}>●</span>
            <span>Zero Account · 100% Local Privacy · Offline-First PWA</span>
          </div>
        </div>

        {/* Right column: Minimal sportwatch HUD card preview */}
        <div
          style={{
            width: 348,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            borderRadius: 28,
            background: 'linear-gradient(180deg, #111827 0%, #0b0f17 100%)',
            border: '1.5px solid rgba(148, 163, 184, 0.22)',
            padding: 28,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span
              style={{
                fontSize: 14,
                fontWeight: 700,
                letterSpacing: '0.1em',
                color: '#00dc82',
              }}
            >
              ● GPS LOCKED
            </span>
            <span
              style={{
                fontSize: 13,
                fontWeight: 700,
                padding: '4px 10px',
                borderRadius: 999,
                background: 'rgba(0, 220, 130, 0.14)',
                color: '#6ee7b7',
              }}
            >
              PACE ON TARGET
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 15, letterSpacing: '0.12em', color: '#94a3b8', fontWeight: 700 }}>
              CURRENT PACE
            </span>
            <span
              style={{
                fontSize: 78,
                fontWeight: 800,
                letterSpacing: '-0.03em',
                color: '#ffffff',
                lineHeight: 1,
              }}
            >
              5:42
            </span>
            <span style={{ fontSize: 16, color: '#64748b', fontWeight: 600 }}>min / km</span>
          </div>

          {/* Kinetic route graphic */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 18,
              background: 'rgba(15, 23, 42, 0.85)',
              border: '1px solid rgba(51, 65, 85, 0.6)',
              padding: '16px 14px',
            }}
          >
            <svg width="260" height="92" viewBox="0 0 260 92">
              <path
                d="M14 74 L246 74"
                fill="none"
                stroke="#1e293b"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <path
                d="M22 70 C54 66, 62 36, 94 42 C126 48, 136 22, 174 28 C206 33, 218 16, 240 20"
                fill="none"
                stroke="#00dc82"
                strokeWidth="6"
                strokeLinecap="round"
              />
              <circle cx="22" cy="70" r="6" fill="#f8fafc" />
              <circle cx="240" cy="20" r="11" fill="#00dc82" fillOpacity="0.25" />
              <circle cx="240" cy="20" r="6" fill="#00dc82" stroke="#f8fafc" strokeWidth="2.5" />
            </svg>
          </div>

          {/* Bottom metrics row */}
          <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 4 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ fontSize: 12, color: '#94a3b8', letterSpacing: '0.08em' }}>DISTANCE</span>
              <span style={{ fontSize: 28, fontWeight: 800, color: '#f8fafc' }}>10.02 km</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
              <span style={{ fontSize: 12, color: '#94a3b8', letterSpacing: '0.08em' }}>MOVING TIME</span>
              <span style={{ fontSize: 28, fontWeight: 800, color: '#f8fafc' }}>57:08</span>
            </div>
          </div>
        </div>
      </div>
    ),
    { ...size }
  );
}
