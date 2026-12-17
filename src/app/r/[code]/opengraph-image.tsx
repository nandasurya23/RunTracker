import { ImageResponse } from 'next/og';
import { getDbPool } from '@/lib/server/db';
import { getSharedRouteByCode, SHORT_CODE_REGEX } from '@/lib/server/route-shortlink';

export const runtime = 'nodejs';
export const contentType = 'image/png';
export const size = { width: 1200, height: 630 };
export const alt = 'PACELINE Shared Running Route';

interface OgProps {
  params: Promise<{ code: string }>;
}

function projectRouteToSvgPoints(
  points: ReadonlyArray<{ lat: number; lng: number }>,
  boxW: number,
  boxH: number,
  pad: number
): { pathD: string; start: { x: number; y: number }; end: { x: number; y: number } } | null {
  if (points.length < 2) return null;

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const p of points) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
  }

  const midLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;
  const cosLat = Math.max(0.2, Math.cos(midLatRad));
  const spanX = Math.max(1e-5, (maxLng - minLng) * cosLat);
  const spanY = Math.max(1e-5, maxLat - minLat);

  const innerW = boxW - pad * 2;
  const innerH = boxH - pad * 2;
  const scale = Math.min(innerW / spanX, innerH / spanY);
  const drawnW = spanX * scale;
  const drawnH = spanY * scale;
  const offsetX = pad + (innerW - drawnW) / 2;
  const offsetY = pad + (innerH - drawnH) / 2;

  // Downsample visually to <= 180 points for fast SVG rendering in OG image
  const step = Math.max(1, Math.floor(points.length / 180));
  const coords: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < points.length; i += step) {
    const p = points[i];
    coords.push({
      x: Math.round((offsetX + (p.lng - minLng) * cosLat * scale) * 10) / 10,
      y: Math.round((offsetY + (maxLat - p.lat) * scale) * 10) / 10,
    });
  }
  const last = points[points.length - 1];
  const lastPt = {
    x: Math.round((offsetX + (last.lng - minLng) * cosLat * scale) * 10) / 10,
    y: Math.round((offsetY + (maxLat - last.lat) * scale) * 10) / 10,
  };
  if (
    coords[coords.length - 1].x !== lastPt.x ||
    coords[coords.length - 1].y !== lastPt.y
  ) {
    coords.push(lastPt);
  }

  const pathD = coords
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${pt.x} ${pt.y}`)
    .join(' ');

  return { pathD, start: coords[0], end: coords[coords.length - 1] };
}

export default async function RouteOpenGraphImage({ params }: OgProps) {
  const { code } = await params;
  const pool = SHORT_CODE_REGEX.test(code) ? getDbPool() : null;
  const route = pool
    ? await getSharedRouteByCode(pool, code, { incrementView: false }).catch(() => null)
    : null;

  const title = route ? route.name : 'PACELINE Running Route';
  const distKm = route ? (Math.max(0, route.distanceMeters) / 1000).toFixed(2) : null;
  const svgRoute = route ? projectRouteToSvgPoints(route.points, 540, 490, 44) : null;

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
          background: 'linear-gradient(135deg, #080b10 0%, #111923 100%)',
          color: '#f8fafc',
          padding: 52,
          fontFamily: 'sans-serif',
        }}
      >
        {/* Left column: Brand + Route Title + Distance */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            width: 520,
            paddingRight: 28,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                background: '#0b0d10',
                border: '2px solid #1f2937',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#00dc82',
                fontSize: 22,
                fontWeight: 900,
              }}
            >
              P
            </div>
            <div
              style={{
                fontSize: 22,
                fontWeight: 800,
                letterSpacing: '0.14em',
                color: '#00dc82',
              }}
            >
              PACELINE ROUTE
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div
              style={{
                fontSize: 48,
                fontWeight: 900,
                lineHeight: 1.12,
                color: '#f8fafc',
                overflow: 'hidden',
              }}
            >
              {title}
            </div>
            {distKm && (
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
                <span style={{ fontSize: 82, fontWeight: 900, color: '#00dc82', lineHeight: 1 }}>
                  {distKm}
                </span>
                <span style={{ fontSize: 32, fontWeight: 800, color: '#94a3b8' }}>KM</span>
              </div>
            )}
          </div>

          <div style={{ fontSize: 20, color: '#94a3b8', fontWeight: 600 }}>
            Open in PACELINE to view map, export GPX, or run live
          </div>
        </div>

        {/* Right column: Neon Route Silhouette Card */}
        <div
          style={{
            width: 540,
            height: 526,
            borderRadius: 28,
            background: '#0d131c',
            border: '2px solid #1e293b',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {svgRoute ? (
            <svg width="540" height="490" viewBox="0 0 540 490">
              <path
                d={svgRoute.pathD}
                fill="none"
                stroke="rgba(0, 220, 130, 0.25)"
                strokeWidth="16"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d={svgRoute.pathD}
                fill="none"
                stroke="#00dc82"
                strokeWidth="7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle
                cx={svgRoute.start.x}
                cy={svgRoute.start.y}
                r="11"
                fill="#00dc82"
                stroke="#0a0b0d"
                strokeWidth="4"
              />
              <circle
                cx={svgRoute.end.x}
                cy={svgRoute.end.y}
                r="11"
                fill="#ef4444"
                stroke="#0a0b0d"
                strokeWidth="4"
              />
            </svg>
          ) : (
            <div style={{ fontSize: 26, fontWeight: 700, color: '#475569' }}>PACELINE</div>
          )}
        </div>
      </div>
    ),
    { ...size }
  );
}
