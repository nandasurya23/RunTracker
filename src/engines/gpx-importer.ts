import { calculateHaversineMeters } from './gps-math';

export interface GuideRoutePoint {
  lat: number;
  lng: number;
}

export interface ImportedGpxRoute {
  name: string;
  points: GuideRoutePoint[];
  distanceMeters: number;
  rawPointCount: number;
}

export interface GpxParseResult {
  ok: boolean;
  route?: ImportedGpxRoute;
  error?: string;
}

const MAX_GUIDE_POINTS = 2500;
const MAX_RAW_POINTS = 50000;
const MAX_GPX_BYTES = 5 * 1024 * 1024;

function sanitizeRouteName(raw: string): string {
  return raw
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48);
}

function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

function downsampleUniform(
  pts: GuideRoutePoint[],
  maxPoints: number
): GuideRoutePoint[] {
  if (pts.length <= maxPoints) return pts;
  const out: GuideRoutePoint[] = [];
  const step = (pts.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints - 1; i += 1) {
    out.push(pts[Math.round(i * step)]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function extractPointsViaRegex(xmlText: string): {
  name: string | null;
  points: GuideRoutePoint[];
} {
  const nameMatch = xmlText.match(/<name>([\s\S]*?)<\/name>/i);
  const name = nameMatch ? nameMatch[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim() : null;

  const points: GuideRoutePoint[] = [];
  const tagRegex = /<(?:trkpt|rtept)\b([^>]*)>/gi;
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(xmlText)) !== null) {
    const attrs = match[1];
    const latMatch = attrs.match(/\blat=["']([^"']+)["']/i);
    const lonMatch = attrs.match(/\blon=["']([^"']+)["']/i);
    if (!latMatch || !lonMatch) continue;
    const lat = Number.parseFloat(latMatch[1]);
    const lng = Number.parseFloat(lonMatch[1]);
    if (isValidLatLng(lat, lng)) {
      points.push({ lat, lng });
      if (points.length >= MAX_RAW_POINTS) break;
    }
  }
  return { name, points };
}

function extractPointsViaDom(xmlText: string): {
  name: string | null;
  points: GuideRoutePoint[];
} | null {
  if (typeof DOMParser === 'undefined') return null;
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'application/xml');
    if (doc.querySelector('parsererror')) return null;

    const nameEl = doc.querySelector('trk > name, rte > name, metadata > name, name');
    const name = nameEl?.textContent?.trim() || null;

    let nodes = Array.from(doc.getElementsByTagName('trkpt'));
    if (nodes.length === 0) {
      nodes = Array.from(doc.getElementsByTagName('rtept'));
    }

    const points: GuideRoutePoint[] = [];
    for (const node of nodes) {
      const lat = Number.parseFloat(node.getAttribute('lat') || '');
      const lng = Number.parseFloat(node.getAttribute('lon') || '');
      if (isValidLatLng(lat, lng)) {
        points.push({ lat, lng });
      }
    }
    return { name, points };
  } catch {
    return null;
  }
}

/**
 * Parses a standard GPX 1.0/1.1 file (<trkpt> or <rtept>) into a lightweight
 * route guide polyline for overlay on the live running map.
 */
export function parseGpxRouteXml(
  xmlText: string,
  fallbackName = 'GPX Route'
): GpxParseResult {
  if (typeof xmlText !== 'string' || xmlText.trim().length === 0) {
    return { ok: false, error: 'GPX file is empty.' };
  }
  if (xmlText.length > MAX_GPX_BYTES) {
    return { ok: false, error: 'GPX file is too large (max 5 MB).' };
  }
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(xmlText)) {
    return { ok: false, error: 'Blocked unsafe XML declarations in GPX file.' };
  }
  if (!/<gpx\b/i.test(xmlText)) {
    return { ok: false, error: 'Invalid GPX file: missing <gpx> root tag.' };
  }

  const parsed = extractPointsViaDom(xmlText) ?? extractPointsViaRegex(xmlText);
  if (parsed.points.length < 2) {
    return {
      ok: false,
      error: 'GPX file needs at least 2 valid GPS route points (<trkpt> or <rtept>).',
    };
  }

  let distanceMeters = 0;
  for (let i = 1; i < parsed.points.length; i += 1) {
    const prev = parsed.points[i - 1];
    const curr = parsed.points[i];
    distanceMeters += calculateHaversineMeters(prev.lat, prev.lng, curr.lat, curr.lng);
  }

  const cleanFallback = sanitizeRouteName(fallbackName.replace(/\.gpx$/i, '')) || 'GPX Route';
  const cleanName = sanitizeRouteName(parsed.name || '') || cleanFallback;
  return {
    ok: true,
    route: {
      name: cleanName,
      points: downsampleUniform(parsed.points, MAX_GUIDE_POINTS),
      distanceMeters,
      rawPointCount: parsed.points.length,
    },
  };
}
