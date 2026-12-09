export const TILE_SIZE = 256;

export interface ScreenPoint {
  x: number;
  y: number;
}

export function projectToWorldPx(lat: number, lng: number, zoom: number): ScreenPoint {
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const x = ((lng + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

export function unprojectWorldPxToLatLng(
  x: number,
  y: number,
  zoom: number
): { lat: number; lng: number } {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const lng = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lat: Math.max(-85.0511, Math.min(85.0511, lat)), lng };
}

export interface KmRouteMarker {
  km: number;
  lat: number;
  lng: number;
}

export function extractKmMarkers(
  segments: ReadonlyArray<{
    points?: ReadonlyArray<{ lat: number; lng: number; cumulativeDistanceMeters?: number }>;
  }>
): KmRouteMarker[] {
  const markers: KmRouteMarker[] = [];
  let nextKm = 1;
  for (const seg of segments) {
    for (const pt of seg.points || []) {
      const dist = pt.cumulativeDistanceMeters;
      if (typeof dist === 'number' && Number.isFinite(dist) && dist >= nextKm * 1000) {
        markers.push({ km: nextKm, lat: pt.lat, lng: pt.lng });
        nextKm = Math.floor(dist / 1000) + 1;
      }
    }
  }
  return markers;
}

export function metersPerPixel(lat: number, zoom: number): number {
  return (156543.03392 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom);
}

/**
 * Display-only Ramer-Douglas-Peucker simplification on projected screen pixels
 * to strip sub-pixel handheld vibration without altering stored GPS distance/GPX.
 */
export function simplifyScreenPointsRDP(pts: ScreenPoint[], epsilonPx = 1.8): ScreenPoint[] {
  if (!Array.isArray(pts) || pts.length <= 2) return pts || [];

  const perpDistSq = (p: ScreenPoint, a: ScreenPoint, b: ScreenPoint): number => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return (p.x - a.x) ** 2 + (p.y - a.y) ** 2;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
    const projX = a.x + t * dx;
    const projY = a.y + t * dy;
    return (p.x - projX) ** 2 + (p.y - projY) ** 2;
  };

  const epsSq = epsilonPx * epsilonPx;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, pts.length - 1]];

  while (stack.length > 0) {
    const pair = stack.pop();
    if (!pair) break;
    const [start, end] = pair;
    if (end - start <= 1) continue;
    let maxDistSq = -1;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i += 1) {
      const d = perpDistSq(pts[i], pts[start], pts[end]);
      if (d > maxDistSq) {
        maxDistSq = d;
        maxIdx = i;
      }
    }
    if (maxDistSq > epsSq && maxIdx !== -1) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const out: ScreenPoint[] = [];
  for (let i = 0; i < pts.length; i += 1) {
    if (keep[i]) out.push(pts[i]);
  }
  return out;
}

export function traceSmoothPath(ctx: CanvasRenderingContext2D, pts: ScreenPoint[]): void {
  if (!pts || pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 2) {
    ctx.lineTo(pts[1].x, pts[1].y);
    return;
  }
  for (let i = 1; i < pts.length - 1; i += 1) {
    const midX = (pts[i].x + pts[i + 1].x) / 2;
    const midY = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
}
