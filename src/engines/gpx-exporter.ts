import { ACTIVITY_MODES } from './interval-presets';
import type { CompletedActivity } from './storage-types';

function escapeXml(str: unknown): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Generates standard GPX 1.1 XML for client-side export with pause-separated track segments.
 */
export function buildGpxXml(activity?: Partial<CompletedActivity> | null): string {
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

  let lastEmittedTsMs: number | null = null;
  const segmentsXml = (Array.isArray(activity?.segments) ? activity.segments : [])
    .filter((seg) => Array.isArray(seg?.points) && seg.points.length > 0)
    .map((seg) => {
      const ptsXml = seg.points
        .filter((pt) => Number.isFinite(pt.lat) && Number.isFinite(pt.lng))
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
