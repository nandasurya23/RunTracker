import { calculateHaversineMeters } from './gps-math';
import { ACTIVITY_MODES } from './interval-presets';
import type { CompletedActivity, StoredRouteSegment } from './storage-types';

export interface GpxExportOptions {
  /** Optional privacy zone trim in meters removed from both start and end of the GPX track. */
  trimPrivacyMeters?: number;
}

function escapeXml(str: unknown): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function trimSegmentsForPrivacy(
  segments: ReadonlyArray<StoredRouteSegment>,
  trimMeters: number
): StoredRouteSegment[] {
  if (!Number.isFinite(trimMeters) || trimMeters <= 0) {
    return [...segments];
  }

  // Compute cumulative distance per point across segments
  let totalDist = 0;
  const annotated: Array<{ segIdx: number; pts: Array<{ pt: StoredRouteSegment['points'][number]; dist: number }> }> = [];
  for (let sIdx = 0; sIdx < segments.length; sIdx += 1) {
    const seg = segments[sIdx];
    const validPts = (Array.isArray(seg?.points) ? seg.points : []).filter(
      (pt) => Number.isFinite(pt.lat) && Number.isFinite(pt.lng)
    );
    const ptsWithDist: Array<{ pt: StoredRouteSegment['points'][number]; dist: number }> = [];
    for (let i = 0; i < validPts.length; i += 1) {
      if (i > 0) {
        totalDist += calculateHaversineMeters(
          validPts[i - 1].lat,
          validPts[i - 1].lng,
          validPts[i].lat,
          validPts[i].lng
        );
      }
      ptsWithDist.push({ pt: validPts[i], dist: totalDist });
    }
    if (ptsWithDist.length > 0) {
      annotated.push({ segIdx: seg.segmentIndex ?? sIdx, pts: ptsWithDist });
    }
  }

  // Do not wipe out very short tracks (require > 2.5x trimMeters total length)
  if (totalDist <= trimMeters * 2.5) {
    return [...segments];
  }

  const minDist = trimMeters;
  const maxDist = totalDist - trimMeters;
  const trimmed: StoredRouteSegment[] = [];
  for (const seg of annotated) {
    const kept = seg.pts.filter((item) => item.dist >= minDist && item.dist <= maxDist).map((i) => i.pt);
    if (kept.length > 0) {
      trimmed.push({ segmentIndex: seg.segIdx, points: kept });
    }
  }
  return trimmed.length > 0 ? trimmed : [...segments];
}

/**
 * Generates standard GPX 1.1 XML for client-side export with pause-separated track segments.
 */
export function buildGpxXml(
  activity?: Partial<CompletedActivity> | null,
  options?: GpxExportOptions
): string {
  const startedMs =
    typeof activity?.startedAtMs === 'number' && Number.isFinite(activity.startedAtMs)
      ? activity.startedAtMs
      : Date.now();
  const startedIso = new Date(startedMs).toISOString();
  const distKm = ((activity?.distanceMeters || 0) / 1000).toFixed(2);
  const isWalk = activity?.activityMode === ACTIVITY_MODES.WALK;
  const gpxTrackType = isWalk ? 'walking' : 'running';
  const modeLabel = isWalk
    ? 'Walk'
    : activity?.activityMode === ACTIVITY_MODES.RUN_WALK
      ? 'Run-Walk'
      : activity?.activityMode === ACTIVITY_MODES.INTERVAL
        ? 'Interval'
        : activity?.activityMode === ACTIVITY_MODES.TEMPO
          ? 'Tempo Run'
          : 'Run';
  const trackName = escapeXml(
    `PACELINE ${modeLabel} ${distKm} km (${startedIso.slice(0, 10)})`
  );

  const rawSegments = Array.isArray(activity?.segments) ? activity.segments : [];
  const exportSegments =
    options?.trimPrivacyMeters && options.trimPrivacyMeters > 0
      ? trimSegmentsForPrivacy(rawSegments, options.trimPrivacyMeters)
      : rawSegments;

  let lastEmittedTsMs: number | null = null;
  const segmentsXml = exportSegments
    .filter((seg) => Array.isArray(seg?.points) && seg.points.length > 0)
    .map((seg) => {
      const validPts = seg.points.filter(
        (pt) =>
          Number.isFinite(pt.lat) &&
          Number.isFinite(pt.lng) &&
          pt.lat >= -90 &&
          pt.lat <= 90 &&
          pt.lng >= -180 &&
          pt.lng <= 180
      );
      if (validPts.length === 0) return null;
      const ptsXml = validPts
        .map((pt) => {
          let ptTsMs =
            typeof pt.timestampMs === 'number' && Number.isFinite(pt.timestampMs)
              ? pt.timestampMs
              : lastEmittedTsMs !== null
                ? lastEmittedTsMs + 1000
                : startedMs;
          // Guarantee strictly monotonic timestamps for Strava / Garmin / COROS compatibility
          if (lastEmittedTsMs !== null && ptTsMs <= lastEmittedTsMs) {
            ptTsMs = lastEmittedTsMs + 1000;
          }
          lastEmittedTsMs = ptTsMs;
          const timeIso = new Date(ptTsMs).toISOString();
          const eleTag =
            typeof pt.altitudeMeters === 'number' && Number.isFinite(pt.altitudeMeters)
              ? `\n        <ele>${pt.altitudeMeters.toFixed(1)}</ele>`
              : '';
          return `      <trkpt lat="${pt.lat.toFixed(7)}" lon="${pt.lng.toFixed(7)}">${eleTag}\n        <time>${timeIso}</time>\n      </trkpt>`;
        })
        .join('\n');
      return `    <trkseg>\n${ptsXml}\n    </trkseg>`;
    })
    .filter((xml): xml is string => xml !== null)
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="PACELINE GPS Running Tracker" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">
  <metadata>
    <name>${trackName}</name>
    <time>${startedIso}</time>
  </metadata>
  <trk>
    <name>${trackName}</name>
    <type>${gpxTrackType}</type>
${segmentsXml}
  </trk>
</gpx>
`;
}

/**
 * Generates standard GPX 1.1 Route/Track XML from planned route points,
 * compatible with Strava Routes, Garmin Connect Courses, and COROS.
 */
export function buildRouteGpxXml(
  name: string,
  points: ReadonlyArray<{ lat: number; lng: number; elevationMeters?: number | null }>
): string {
  const createdIso = new Date().toISOString();
  const validPts = (Array.isArray(points) ? points : []).filter(
    (pt) =>
      Number.isFinite(pt.lat) &&
      Number.isFinite(pt.lng) &&
      pt.lat >= -90 &&
      pt.lat <= 90 &&
      pt.lng >= -180 &&
      pt.lng <= 180
  );
  const safeName = escapeXml((name || 'PACELINE Route').trim().slice(0, 60) || 'PACELINE Route');
  const ptsXml = validPts
    .map((pt) => {
      const eleTag =
        typeof pt.elevationMeters === 'number' && Number.isFinite(pt.elevationMeters)
          ? `<ele>${pt.elevationMeters.toFixed(1)}</ele>`
          : '';
      return eleTag
        ? `      <trkpt lat="${pt.lat.toFixed(7)}" lon="${pt.lng.toFixed(7)}">${eleTag}</trkpt>`
        : `      <trkpt lat="${pt.lat.toFixed(7)}" lon="${pt.lng.toFixed(7)}" />`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="PACELINE Route Builder" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">
  <metadata>
    <name>${safeName}</name>
    <time>${createdIso}</time>
  </metadata>
  <trk>
    <name>${safeName}</name>
    <type>running</type>
    <trkseg>
${ptsXml}
    </trkseg>
  </trk>
</gpx>
`;
}
