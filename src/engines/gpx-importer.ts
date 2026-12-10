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
    lng <= 180 &&
    !(Math.abs(lat) < 1e-7 && Math.abs(lng) < 1e-7)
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
  segments: GuideRoutePoint[][];
} {
  const nameMatch = xmlText.match(/<name>([\s\S]*?)<\/name>/i);
  const name = nameMatch ? nameMatch[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim() : null;

  const segments: GuideRoutePoint[][] = [];
  let totalPoints = 0;

  const parsePointsInChunk = (chunk: string): GuideRoutePoint[] => {
    const pts: GuideRoutePoint[] = [];
    const tagRegex = /<(?:trkpt|rtept)\b([^>]*)>/gi;
    let match: RegExpExecArray | null;
    while ((match = tagRegex.exec(chunk)) !== null) {
      if (totalPoints >= MAX_RAW_POINTS) break;
      const attrs = match[1];
      const latMatch = attrs.match(/\blat=["']([^"']+)["']/i);
      const lonMatch = attrs.match(/\blon=["']([^"']+)["']/i);
      if (!latMatch || !lonMatch) continue;
      const lat = Number.parseFloat(latMatch[1]);
      const lng = Number.parseFloat(lonMatch[1]);
      if (isValidLatLng(lat, lng)) {
        pts.push({ lat, lng });
        totalPoints += 1;
      }
    }
    return pts;
  };

  const trksegRegex = /<trkseg\b[^>]*>([\s\S]*?)<\/trkseg>/gi;
  let segMatch: RegExpExecArray | null;
  while ((segMatch = trksegRegex.exec(xmlText)) !== null) {
    if (totalPoints >= MAX_RAW_POINTS) break;
    const pts = parsePointsInChunk(segMatch[1]);
    if (pts.length > 0) segments.push(pts);
  }

  if (segments.length === 0) {
    const pts = parsePointsInChunk(xmlText);
    if (pts.length > 0) segments.push(pts);
  }

  return { name, segments };
}

function extractPointsViaDom(xmlText: string): {
  name: string | null;
  segments: GuideRoutePoint[][];
} | null {
  if (typeof DOMParser === 'undefined') return null;
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'application/xml');
    if (doc.querySelector('parsererror')) return null;

    const nameEl = doc.querySelector('trk > name, rte > name, metadata > name, name');
    const name = nameEl?.textContent?.trim() || null;

    const segments: GuideRoutePoint[][] = [];
    let totalPoints = 0;

    const extractNodes = (nodes: Element[]): GuideRoutePoint[] => {
      const pts: GuideRoutePoint[] = [];
      for (const node of nodes) {
        if (totalPoints >= MAX_RAW_POINTS) break;
        const lat = Number.parseFloat(node.getAttribute('lat') || '');
        const lng = Number.parseFloat(node.getAttribute('lon') || '');
        if (isValidLatLng(lat, lng)) {
          pts.push({ lat, lng });
          totalPoints += 1;
        }
      }
      return pts;
    };

    const trksegs = Array.from(doc.getElementsByTagName('trkseg'));
    if (trksegs.length > 0) {
      for (const seg of trksegs) {
        if (totalPoints >= MAX_RAW_POINTS) break;
        const pts = extractNodes(Array.from(seg.getElementsByTagName('trkpt')));
        if (pts.length > 0) segments.push(pts);
      }
    }

    if (segments.length === 0) {
      let nodes = Array.from(doc.getElementsByTagName('trkpt'));
      if (nodes.length === 0) {
        nodes = Array.from(doc.getElementsByTagName('rtept'));
      }
      const pts = extractNodes(nodes);
      if (pts.length > 0) segments.push(pts);
    }

    return { name, segments };
  } catch {
    return null;
  }
}

/**
 * Parses a standard GPX 1.0/1.1 file (<trkpt> or <rtept>) into a lightweight
 * route guide polyline for overlay on the live running map.
 * Computes distance strictly within each <trkseg> so pause gaps never overcount.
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
  const allPoints: GuideRoutePoint[] = [];
  let distanceMeters = 0;

  for (const seg of parsed.segments) {
    for (let i = 0; i < seg.length; i += 1) {
      allPoints.push(seg[i]);
      if (i > 0) {
        distanceMeters += calculateHaversineMeters(
          seg[i - 1].lat,
          seg[i - 1].lng,
          seg[i].lat,
          seg[i].lng
        );
      }
    }
  }

  if (allPoints.length < 2) {
    return {
      ok: false,
      error: 'GPX file needs at least 2 valid GPS route points (<trkpt> or <rtept>).',
    };
  }

  const cleanFallback = sanitizeRouteName(fallbackName.replace(/\.gpx$/i, '')) || 'GPX Route';
  const cleanName = sanitizeRouteName(parsed.name || '') || cleanFallback;
  return {
    ok: true,
    route: {
      name: cleanName,
      points: downsampleUniform(allPoints, MAX_GUIDE_POINTS),
      distanceMeters,
      rawPointCount: allPoints.length,
    },
  };
}
