import { calculateHaversineMeters } from '@/engines/gps-math';
import { buildRouteGpxXml } from '@/engines/gpx-exporter';
import type { GuideRoutePoint, ImportedGpxRoute } from '@/engines/gpx-importer';
import {
  extractKmMarkers,
  metersPerPixel,
  projectToWorldPx,
  simplifyGeoPointsRDP,
  simplifyScreenPointsRDP,
  tracePolylinePath,
} from '@/lib/route-geometry';
import { formatDistanceKm } from '@/lib/formatters';

export interface SavedCustomRoute {
  id: string;
  name: string;
  points: GuideRoutePoint[];
  distanceMeters: number;
  createdAtMs: number;
}

const CUSTOM_ROUTES_KEY = 'paceline_custom_routes_v1';
const MAX_URL_POINTS = 600;
const MAX_SAVED_ROUTES = 20;

export function computeRouteDistanceMeters(points: ReadonlyArray<GuideRoutePoint>): number {
  if (points.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += calculateHaversineMeters(
      points[i - 1].lat,
      points[i - 1].lng,
      points[i].lat,
      points[i].lng
    );
  }
  return total;
}

export function buildPointsWithCumulative(
  points: ReadonlyArray<GuideRoutePoint>
): Array<{ lat: number; lng: number; cumulativeDistanceMeters: number }> {
  const out: Array<{ lat: number; lng: number; cumulativeDistanceMeters: number }> = [];
  let acc = 0;
  for (let i = 0; i < points.length; i += 1) {
    if (i > 0) {
      acc += calculateHaversineMeters(
        points[i - 1].lat,
        points[i - 1].lng,
        points[i].lat,
        points[i].lng
      );
    }
    out.push({ lat: points[i].lat, lng: points[i].lng, cumulativeDistanceMeters: acc });
  }
  return out;
}

export function buildLoopPoints(points: ReadonlyArray<GuideRoutePoint>): GuideRoutePoint[] {
  if (points.length < 2) return [...points];
  const first = points[0];
  const last = points[points.length - 1];
  const gap = calculateHaversineMeters(first.lat, first.lng, last.lat, last.lng);
  if (gap < 8) return [...points];
  return [...points, { lat: first.lat, lng: first.lng }];
}

export function buildOutAndBackPoints(points: ReadonlyArray<GuideRoutePoint>): GuideRoutePoint[] {
  if (points.length < 2) return [...points];
  const reversed = points.slice(0, -1).reverse().map((p) => ({ lat: p.lat, lng: p.lng }));
  return [...points, ...reversed];
}

export function toGuideRoute(name: string, points: ReadonlyArray<GuideRoutePoint>): ImportedGpxRoute {
  return {
    name: name.trim() || 'Custom Route',
    points: points.map((p) => ({ lat: p.lat, lng: p.lng })),
    distanceMeters: computeRouteDistanceMeters(points),
    rawPointCount: points.length,
  };
}

export function downloadRouteGpxFile(
  name: string,
  points: ReadonlyArray<GuideRoutePoint>
): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined' || points.length < 2) {
    return false;
  }
  const distKm = (computeRouteDistanceMeters(points) / 1000).toFixed(1);
  const label = name.trim() || `PACELINE Route ${distKm}K`;
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || `paceline-route-${distKm}km`;
  const xml = buildRouteGpxXml(label, points);
  const blob = new Blob([xml], { type: 'application/gpx+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug}.gpx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64: string): Uint8Array {
  const norm = b64.replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
  const bin = atob(norm + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function fromBase64Url(b64: string): string {
  return new TextDecoder().decode(base64UrlToBytes(b64));
}

function encodeCoordsCompact(points: ReadonlyArray<GuideRoutePoint>): string {
  const out: number[] = [];
  let prevLat = 0;
  let prevLng = 0;
  const pushSignedVarint = (val: number) => {
    let u = ((val << 1) ^ (val >> 31)) >>> 0;
    while (u >= 0x80) {
      out.push((u & 0x7f) | 0x80);
      u >>>= 7;
    }
    out.push(u);
  };
  for (const pt of points) {
    const latI = Math.round(pt.lat * 1e5);
    const lngI = Math.round(pt.lng * 1e5);
    pushSignedVarint(latI - prevLat);
    pushSignedVarint(lngI - prevLng);
    prevLat = latI;
    prevLng = lngI;
  }
  return bytesToBase64Url(new Uint8Array(out));
}

function decodeCoordsCompact(encoded: string): GuideRoutePoint[] | null {
  const bytes = base64UrlToBytes(encoded);
  const values: number[] = [];
  let idx = 0;
  while (idx < bytes.length) {
    let shift = 0;
    let result = 0;
    while (idx < bytes.length) {
      const b = bytes[idx++];
      result |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) break;
      shift += 7;
      if (shift > 35) return null;
    }
    const signed = (result >>> 1) ^ -(result & 1);
    values.push(signed);
  }
  if (values.length < 4 || values.length % 2 !== 0) return null;
  const points: GuideRoutePoint[] = [];
  let latI = 0;
  let lngI = 0;
  for (let i = 0; i < values.length; i += 2) {
    latI += values[i];
    lngI += values[i + 1];
    const lat = latI / 1e5;
    const lng = lngI / 1e5;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return null;
    }
    points.push({ lat, lng });
  }
  return points;
}

function toReadableRouteSlug(name: string, distanceMeters: number): string {
  const cleaned = name
    .trim()
    .replace(/[^\p{L}\p{N}.-]+/gu, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  if (cleaned) return cleaned;
  return `PACELINE_${(distanceMeters / 1000).toFixed(1)}K`;
}

export function encodeSharedRouteUrl(
  name: string,
  points: ReadonlyArray<GuideRoutePoint>,
  originUrl: string
): string | null {
  if (points.length < 2) return null;

  // Preserve full start/end & exact road geometry (no 200m trim; light RDP only if > 600 points)
  let sampled: GuideRoutePoint[] = [...points];
  if (sampled.length > MAX_URL_POINTS) {
    for (const eps of [1.0, 2.0, 4.0, 8.0, 16.0]) {
      const candidate = simplifyGeoPointsRDP(sampled, eps);
      sampled = candidate;
      if (sampled.length <= MAX_URL_POINTS) break;
    }
    if (sampled.length > MAX_URL_POINTS) {
      const reduced: GuideRoutePoint[] = [];
      const stride = (sampled.length - 1) / (MAX_URL_POINTS - 1);
      for (let i = 0; i < MAX_URL_POINTS - 1; i += 1) {
        reduced.push(sampled[Math.round(i * stride)]);
      }
      reduced.push(sampled[sampled.length - 1]);
      sampled = reduced;
    }
  }

  const distMeters = computeRouteDistanceMeters(points);
  const slug = toReadableRouteSlug(name, distMeters);
  const encodedCoords = encodeCoordsCompact(sampled);
  const base = originUrl.split('?')[0].split('#')[0];
  return `${base}?route=${encodeURIComponent(slug)}&d=${encodedCoords}`;
}

export function decodeSharedRouteFromSearch(search: string): ImportedGpxRoute | null {
  try {
    const params = new URLSearchParams(search);
    const rawRoute = params.get('route');
    const compactData = params.get('d');

    // New readable format: ?route=Nama_Route&d=<compact_varint_coords>
    if (compactData) {
      if (compactData.length > 16000) return null;
      const points = decodeCoordsCompact(compactData);
      if (!points) return null;
      const displayName = rawRoute
        ? rawRoute.replace(/_/g, ' ').trim().slice(0, 40) || 'Shared Route'
        : 'Shared Route';
      return toGuideRoute(displayName, points);
    }

    // Legacy Base64Url JSON format: ?route=<base64url>
    if (!rawRoute || rawRoute.length > 8000) return null;
    const parsed = JSON.parse(fromBase64Url(rawRoute)) as { n?: unknown; c?: unknown };
    if (!Array.isArray(parsed.c) || parsed.c.length < 4 || parsed.c.length % 2 !== 0) return null;
    const points: GuideRoutePoint[] = [];
    let latI = 0;
    let lngI = 0;
    for (let i = 0; i < parsed.c.length; i += 2) {
      const dLat = Number(parsed.c[i]);
      const dLng = Number(parsed.c[i + 1]);
      if (!Number.isFinite(dLat) || !Number.isFinite(dLng)) return null;
      latI += dLat;
      lngI += dLng;
      const lat = latI / 1e5;
      const lng = lngI / 1e5;
      if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
      points.push({ lat, lng });
    }
    const name = typeof parsed.n === 'string' && parsed.n.trim() ? parsed.n.trim().slice(0, 40) : 'Shared Route';
    return toGuideRoute(name, points);
  } catch {
    return null;
  }
}

export function loadSavedCustomRoutes(): SavedCustomRoute[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_ROUTES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedCustomRoute[];
    return Array.isArray(parsed) ? parsed.filter((r) => r && Array.isArray(r.points) && r.points.length >= 2) : [];
  } catch {
    return [];
  }
}

export function saveCustomRoute(name: string, points: ReadonlyArray<GuideRoutePoint>): SavedCustomRoute[] {
  const existing = loadSavedCustomRoutes();
  const next: SavedCustomRoute = {
    id: `rt-${Date.now()}`,
    name: name.trim() || `Route ${(computeRouteDistanceMeters(points) / 1000).toFixed(1)}K`,
    points: points.map((p) => ({ lat: p.lat, lng: p.lng })),
    distanceMeters: computeRouteDistanceMeters(points),
    createdAtMs: Date.now(),
  };
  const updated = [next, ...existing].slice(0, MAX_SAVED_ROUTES);
  try {
    window.localStorage.setItem(CUSTOM_ROUTES_KEY, JSON.stringify(updated));
  } catch {
    // ignore quota errors
  }
  return updated;
}

export function deleteCustomRoute(id: string): SavedCustomRoute[] {
  const updated = loadSavedCustomRoutes().filter((r) => r.id !== id);
  try {
    window.localStorage.setItem(CUSTOM_ROUTES_KEY, JSON.stringify(updated));
  } catch {
    // ignore
  }
  return updated;
}

export function renderRouteSharePngCanvas(
  canvas: HTMLCanvasElement,
  name: string,
  points: ReadonlyArray<GuideRoutePoint>,
  distanceMeters: number
): void {
  const W = 1080;
  const H = 1920;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, '#080b10');
  grad.addColorStop(1, '#121b26');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  const font = '-apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#00dc82';
  ctx.font = `800 30px ${font}`;
  ctx.fillText('PACELINE  •  RUNNING ROUTE', 80, 128);

  ctx.fillStyle = '#f8fafc';
  ctx.font = `900 74px ${font}`;
  ctx.fillText((name || 'Custom Route').slice(0, 28), 80, 218, W - 160);

  ctx.fillStyle = '#00dc82';
  ctx.font = `900 132px ${font}`;
  ctx.fillText(`${formatDistanceKm(distanceMeters)} KM`, 80, 356);

  // Route box
  const box = { x: 72, y: 420, w: W - 144, h: 1260 };
  ctx.fillStyle = '#0e131b';
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(box.x, box.y, box.w, box.h, 38);
  } else {
    ctx.rect(box.x, box.y, box.w, box.h);
  }
  ctx.fill();

  if (points.length >= 2) {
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
    const nw = projectToWorldPx(maxLat, minLng, 16);
    const se = projectToWorldPx(minLat, maxLng, 16);
    const minSpan = 60 / Math.max(0.1, metersPerPixel((minLat + maxLat) / 2, 16));
    const spanX = Math.max(minSpan, Math.abs(se.x - nw.x));
    const spanY = Math.max(minSpan, Math.abs(se.y - nw.y));
    const scale = Math.min((box.w - 160) / spanX, (box.h - 160) / spanY);
    const midX = (nw.x + se.x) / 2;
    const midY = (nw.y + se.y) / 2;
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    const toPt = (pt: GuideRoutePoint) => {
      const wp = projectToWorldPx(pt.lat, pt.lng, 16);
      return { x: cx + (wp.x - midX) * scale, y: cy + (wp.y - midY) * scale };
    };

    const scr = points.map(toPt);
    const smoothScr = simplifyScreenPointsRDP(scr, 1.0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(0, 220, 130, 0.28)';
    ctx.lineWidth = 28;
    tracePolylinePath(ctx, smoothScr);
    ctx.stroke();

    ctx.strokeStyle = '#00dc82';
    ctx.lineWidth = 12;
    ctx.stroke();

    // KM Pins
    const withCum = buildPointsWithCumulative(points);
    const kmPins = extractKmMarkers([{ points: withCum }]);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 26px ${font}`;
    for (const pin of kmPins) {
      const s = toPt(pin);
      ctx.beginPath();
      ctx.arc(s.x, s.y, 26, 0, Math.PI * 2);
      ctx.fillStyle = '#0b0d10';
      ctx.fill();
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#00dc82';
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(`${pin.km}K`, s.x, s.y + 1);
    }

    // Clear Start (S) & Finish (F) badges
    const drawEndpoint = (pt: { x: number; y: number }, label: string, bg: string, fg: string) => {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 32, 0, Math.PI * 2);
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#0b0d10';
      ctx.stroke();
      ctx.fillStyle = fg;
      ctx.font = `900 30px ${font}`;
      ctx.fillText(label, pt.x, pt.y + 1);
    };
    drawEndpoint(scr[0], 'S', '#00dc82', '#05120c');
    drawEndpoint(scr[scr.length - 1], 'F', '#ef4444', '#ffffff');
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = 'rgba(248, 250, 252, 0.6)';
  ctx.font = `600 28px ${font}`;
  ctx.fillText('Open this route link in PACELINE to run it live', W / 2, H - 96);
}
