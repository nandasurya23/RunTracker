import { calculateHaversineMeters } from './gps-math';

export interface GuideRoutePoint {
  lat: number;
  lng: number;
  elevationMeters?: number | null;
  timestampMs?: number | null;
}

export interface ImportedGpxRoute {
  name: string;
  points: GuideRoutePoint[];
  segments?: GuideRoutePoint[][];
  distanceMeters: number;
  elevationGainMeters?: number | null;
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
const MAX_SEGMENT_JUMP_METERS = 5000;
const ELEVATION_GAIN_DEADBAND_METERS = 3.0;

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

function simplifyGeoRdp(pts: GuideRoutePoint[], epsilonMeters: number): GuideRoutePoint[] {
  if (pts.length <= 2) return pts;
  const refLat = pts[0].lat;
  const mPerDegLat = 111320;
  const mPerDegLng = Math.max(1000, mPerDegLat * Math.cos((refLat * Math.PI) / 180));
  const toX = (p: GuideRoutePoint) => p.lng * mPerDegLng;
  const toY = (p: GuideRoutePoint) => p.lat * mPerDegLat;

  const perpDistSq = (p: GuideRoutePoint, a: GuideRoutePoint, b: GuideRoutePoint): number => {
    const ax = toX(a);
    const ay = toY(a);
    const dx = toX(b) - ax;
    const dy = toY(b) - ay;
    const px = toX(p);
    const py = toY(p);
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return (px - ax) ** 2 + (py - ay) ** 2;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
    const projX = ax + t * dx;
    const projY = ay + t * dy;
    return (px - projX) ** 2 + (py - projY) ** 2;
  };

  const epsSq = epsilonMeters * epsilonMeters;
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

  const out: GuideRoutePoint[] = [];
  for (let i = 0; i < pts.length; i += 1) {
    if (keep[i]) out.push(pts[i]);
  }
  return out;
}

function downsampleGeo(pts: GuideRoutePoint[], maxPoints: number): GuideRoutePoint[] {
  if (pts.length <= maxPoints) return pts;
  let simplified = simplifyGeoRdp(pts, 1.5);
  if (simplified.length <= maxPoints) return simplified;
  simplified = simplifyGeoRdp(simplified, 4.0);
  if (simplified.length <= maxPoints) return simplified;
  const out: GuideRoutePoint[] = [];
  const step = (simplified.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints - 1; i += 1) {
    out.push(simplified[Math.round(i * step)]);
  }
  out.push(simplified[simplified.length - 1]);
  return out;
}

function unescapeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function extractNameFromBlock(block: string): string | null {
  const m = block.match(/<(?:[\w-]+:)?name\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?name>/i);
  if (!m) return null;
  const cleaned = unescapeXmlEntities(m[1]).trim();
  return cleaned || null;
}

function extractPointsViaRegex(xmlText: string): {
  name: string | null;
  segments: GuideRoutePoint[][];
} {
  // Prefer <trk><name>, then <rte><name>, then <metadata><name> — skip <wpt><name> turn cues (COROS/Garmin)
  const trkBlock = xmlText.match(/<(?:[\w-]+:)?trk\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?trk>/i);
  const rteBlock = xmlText.match(/<(?:[\w-]+:)?rte\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?rte>/i);
  const metaBlock = xmlText.match(/<(?:[\w-]+:)?metadata\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?metadata>/i);
  const stripSubBlocks = (s: string) =>
    s
      .replace(/<(?:[\w-]+:)?(?:trkseg|rtept|author|wpt)\b[^>]*>[\s\S]*?<\/(?:[\w-]+:)?(?:trkseg|rtept|author|wpt)>/gi, '')
      .replace(/<(?:[\w-]+:)?(?:trkseg|rtept|author|wpt)\b[^>]*\/>/gi, '');

  const name =
    (trkBlock ? extractNameFromBlock(stripSubBlocks(trkBlock[1])) : null) ??
    (rteBlock ? extractNameFromBlock(stripSubBlocks(rteBlock[1])) : null) ??
    (metaBlock ? extractNameFromBlock(stripSubBlocks(metaBlock[1])) : null) ??
    extractNameFromBlock(stripSubBlocks(xmlText));

  const segments: GuideRoutePoint[][] = [];
  let totalPoints = 0;

  const parsePointsInChunk = (chunk: string, includeGarminRpt = false): GuideRoutePoint[] => {
    const pts: GuideRoutePoint[] = [];
    // Support standard <trkpt>, <rtept>, namespaced <gpx:trkpt>, and Garmin <gpxx:rpt> route extensions
    const tagPattern = includeGarminRpt
      ? /<((?:[\w-]+:)?(?:trkpt|rtept|rpt))\b([^>]*)(?:\/>|>([\s\S]*?)<\/\1>)/gi
      : /<((?:[\w-]+:)?(?:trkpt|rtept))\b([^>]*)(?:\/>|>([\s\S]*?)<\/\1>)/gi;

    const pushAttrPoint = (attrs: string, inner: string) => {
      if (totalPoints >= MAX_RAW_POINTS) return;
      const latMatch = attrs.match(/\blat=["']([^"']+)["']/i);
      const lonMatch = attrs.match(/\blon=["']([^"']+)["']/i);
      if (!latMatch || !lonMatch) return;
      const lat = Number.parseFloat(latMatch[1]);
      const lng = Number.parseFloat(lonMatch[1]);
      if (isValidLatLng(lat, lng)) {
        const eleMatch = inner.match(/<(?:[\w-]+:)?ele\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?ele>/i);
        const eleNum = eleMatch ? Number.parseFloat(eleMatch[1]) : NaN;
        const timeMatch = inner.match(/<(?:[\w-]+:)?time\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?time>/i);
        const tsNum = timeMatch ? Date.parse(timeMatch[1].trim()) : NaN;
        pts.push({
          lat,
          lng,
          ...(Number.isFinite(eleNum) ? { elevationMeters: eleNum } : {}),
          ...(Number.isFinite(tsNum) ? { timestampMs: tsNum } : {}),
        });
        totalPoints += 1;
      }
    };

    let match: RegExpExecArray | null;
    while ((match = tagPattern.exec(chunk)) !== null) {
      if (totalPoints >= MAX_RAW_POINTS) break;
      const tagName = match[1].toLowerCase();
      const attrs = match[2];
      const inner = match[3] || '';
      pushAttrPoint(attrs, inner);
      // If Garmin <rtept> embeds <gpxx:rpt> road-shaping points inside <extensions>, extract them in order
      if (tagName.endsWith('rtept') && inner.includes('rpt')) {
        const rptRegex = /<(?:[\w-]+:)?rpt\b([^>]*)(?:\/>|>([\s\S]*?)<\/(?:[\w-]+:)?rpt>)/gi;
        let rptMatch: RegExpExecArray | null;
        while ((rptMatch = rptRegex.exec(inner)) !== null) {
          if (totalPoints >= MAX_RAW_POINTS) break;
          pushAttrPoint(rptMatch[1], rptMatch[2] || '');
        }
      }
    }
    return pts;
  };

  const trksegRegex = /<(?:[\w-]+:)?trkseg\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?trkseg>/gi;
  let segMatch: RegExpExecArray | null;
  while ((segMatch = trksegRegex.exec(xmlText)) !== null) {
    if (totalPoints >= MAX_RAW_POINTS) break;
    const pts = parsePointsInChunk(segMatch[1]);
    if (pts.length > 0) segments.push(pts);
  }

  if (segments.length === 0) {
    const rteRegex = /<(?:[\w-]+:)?rte\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?rte>/gi;
    let rteMatch: RegExpExecArray | null;
    while ((rteMatch = rteRegex.exec(xmlText)) !== null) {
      if (totalPoints >= MAX_RAW_POINTS) break;
      const pts = parsePointsInChunk(rteMatch[1], false);
      if (pts.length > 0) segments.push(pts);
    }
  }

  if (segments.length === 0) {
    const pts = parsePointsInChunk(xmlText, true);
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

    const getByLocal = (parent: Document | Element, local: string): Element[] => {
      const direct = Array.from(parent.getElementsByTagName(local));
      if (direct.length > 0) return direct;
      return typeof parent.getElementsByTagNameNS === 'function'
        ? Array.from(parent.getElementsByTagNameNS('*', local))
        : [];
    };

    const getDirectChildText = (parent: Element | undefined, local: string): string | null => {
      if (!parent) return null;
      for (const child of Array.from(parent.children)) {
        if (child.localName?.toLowerCase() === local) {
          const text = child.textContent?.trim();
          if (text) return text;
        }
      }
      return null;
    };

    const name =
      getDirectChildText(getByLocal(doc, 'trk')[0], 'name') ??
      getDirectChildText(getByLocal(doc, 'rte')[0], 'name') ??
      getDirectChildText(getByLocal(doc, 'metadata')[0], 'name') ??
      null;

    const segments: GuideRoutePoint[][] = [];
    let totalPoints = 0;

    const extractNodes = (nodes: Element[], includeGarminRpt = false): GuideRoutePoint[] => {
      const pts: GuideRoutePoint[] = [];
      const pushNode = (node: Element) => {
        if (totalPoints >= MAX_RAW_POINTS) return;
        const lat = Number.parseFloat(node.getAttribute('lat') || '');
        const lng = Number.parseFloat(node.getAttribute('lon') || '');
        if (isValidLatLng(lat, lng)) {
          const eleEl = getByLocal(node, 'ele')[0];
          const eleNum = eleEl?.textContent ? Number.parseFloat(eleEl.textContent) : NaN;
          const timeEl = getByLocal(node, 'time')[0];
          const tsNum = timeEl?.textContent ? Date.parse(timeEl.textContent.trim()) : NaN;
          pts.push({
            lat,
            lng,
            ...(Number.isFinite(eleNum) ? { elevationMeters: eleNum } : {}),
            ...(Number.isFinite(tsNum) ? { timestampMs: tsNum } : {}),
          });
          totalPoints += 1;
        }
      };

      for (const node of nodes) {
        if (totalPoints >= MAX_RAW_POINTS) break;
        pushNode(node);
        if (includeGarminRpt) {
          for (const rpt of getByLocal(node, 'rpt')) {
            if (totalPoints >= MAX_RAW_POINTS) break;
            pushNode(rpt);
          }
        }
      }
      return pts;
    };

    const trksegs = getByLocal(doc, 'trkseg');
    if (trksegs.length > 0) {
      for (const seg of trksegs) {
        if (totalPoints >= MAX_RAW_POINTS) break;
        const pts = extractNodes(getByLocal(seg, 'trkpt'));
        if (pts.length > 0) segments.push(pts);
      }
    }

    if (segments.length === 0) {
      const rtes = getByLocal(doc, 'rte');
      for (const rte of rtes) {
        if (totalPoints >= MAX_RAW_POINTS) break;
        const pts = extractNodes(getByLocal(rte, 'rtept'), true);
        if (pts.length > 0) segments.push(pts);
      }
    }

    if (segments.length === 0) {
      let nodes = getByLocal(doc, 'trkpt');
      if (nodes.length === 0) {
        nodes = getByLocal(doc, 'rtept');
      }
      const pts = extractNodes(nodes, true);
      if (pts.length > 0) segments.push(pts);
    }

    return segments.length > 0 ? { name, segments } : null;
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
  const normalizedXml = xmlText.replace(/^\uFEFF/, '');
  if (normalizedXml.length > MAX_GPX_BYTES) {
    return { ok: false, error: 'GPX file is too large (max 5 MB).' };
  }
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(normalizedXml)) {
    return { ok: false, error: 'Blocked unsafe XML declarations in GPX file.' };
  }
  if (!/<(?:[\w-]+:)?gpx\b/i.test(normalizedXml)) {
    return { ok: false, error: 'Invalid GPX file: missing <gpx> root tag.' };
  }

  const parsed = extractPointsViaDom(normalizedXml) ?? extractPointsViaRegex(normalizedXml);
  const cleanSegments: GuideRoutePoint[][] = [];
  const allPoints: GuideRoutePoint[] = [];
  let distanceMeters = 0;
  let elevationGain = 0;
  let hasElevation = false;

  for (const seg of parsed.segments) {
    const cleanSeg: GuideRoutePoint[] = [];
    let refEle: number | null = null;
    for (let i = 0; i < seg.length; i += 1) {
      const cur = seg[i];
      if (cleanSeg.length > 0) {
        const prev = cleanSeg[cleanSeg.length - 1];
        const stepDist = calculateHaversineMeters(prev.lat, prev.lng, cur.lat, cur.lng);
        // Deduplicate identical consecutive points and reject corrupted >5km single-point spikes
        if (stepDist < 0.1 || stepDist > MAX_SEGMENT_JUMP_METERS) {
          continue;
        }
        distanceMeters += stepDist;
      }
      cleanSeg.push(cur);
      allPoints.push(cur);
      if (typeof cur.elevationMeters === 'number' && Number.isFinite(cur.elevationMeters)) {
        hasElevation = true;
        if (refEle === null) {
          refEle = cur.elevationMeters;
        } else {
          const dEle = cur.elevationMeters - refEle;
          if (dEle >= ELEVATION_GAIN_DEADBAND_METERS) {
            elevationGain += dEle;
            refEle = cur.elevationMeters;
          } else if (dEle <= -ELEVATION_GAIN_DEADBAND_METERS) {
            refEle = cur.elevationMeters;
          }
        }
      }
    }
    if (cleanSeg.length > 0) {
      cleanSegments.push(cleanSeg);
    }
  }

  if (allPoints.length < 2) {
    return {
      ok: false,
      error: 'GPX file needs at least 2 valid GPS route points (<trkpt> or <rtept>).',
    };
  }

  const perSegCap = Math.max(2, Math.floor(MAX_GUIDE_POINTS / Math.max(1, cleanSegments.length)));
  const simplifiedSegments = cleanSegments.map((seg) => downsampleGeo(seg, perSegCap));
  const flatSimplified = simplifiedSegments.flat();

  const cleanFallback = sanitizeRouteName(fallbackName.replace(/\.gpx$/i, '')) || 'GPX Route';
  const cleanName = sanitizeRouteName(parsed.name || '') || cleanFallback;
  return {
    ok: true,
    route: {
      name: cleanName,
      points: flatSimplified,
      segments: simplifiedSegments,
      distanceMeters,
      elevationGainMeters: hasElevation ? Math.round(elevationGain) : null,
      rawPointCount: allPoints.length,
    },
  };
}
