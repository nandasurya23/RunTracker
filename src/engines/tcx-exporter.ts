import { calculateHaversineMeters } from './gps-math';
import { trimSegmentsForPrivacy, type GpxExportOptions } from './gpx-exporter';
import { ACTIVITY_MODES } from './interval-presets';
import type { CompletedActivity, StoredRouteSegment } from './storage-types';

export type TcxExportOptions = GpxExportOptions;

interface TcxLapSpec {
  startTimeMs: number;
  endTimeMs: number;
  durationSec: number;
  distanceMeters: number;
  intensity: 'Active' | 'Resting';
  trigger: 'Distance' | 'Time' | 'Manual';
}

interface FlatTrackPoint {
  lat: number;
  lng: number;
  altitudeMeters?: number | null;
  timestampMs: number;
  cumulativeDistanceMeters: number;
}

function escapeXml(str: unknown): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function flattenTrackPoints(
  segments: ReadonlyArray<StoredRouteSegment>,
  fallbackStartMs: number
): FlatTrackPoint[] {
  const flat: FlatTrackPoint[] = [];
  let cumDist = 0;
  let lastTs: number | null = null;

  for (const seg of segments) {
    const pts = Array.isArray(seg?.points) ? seg.points : [];
    let prevValid: { lat: number; lng: number } | null = null;
    for (const pt of pts) {
      if (
        !Number.isFinite(pt.lat) ||
        !Number.isFinite(pt.lng) ||
        pt.lat < -90 ||
        pt.lat > 90 ||
        pt.lng < -180 ||
        pt.lng > 180
      ) {
        continue;
      }
      if (prevValid) {
        cumDist += calculateHaversineMeters(prevValid.lat, prevValid.lng, pt.lat, pt.lng);
      }
      prevValid = { lat: pt.lat, lng: pt.lng };
      let ts: number =
        typeof pt.timestampMs === 'number' && Number.isFinite(pt.timestampMs)
          ? pt.timestampMs
          : lastTs !== null
            ? lastTs + 1000
            : fallbackStartMs;
      if (lastTs !== null && ts <= lastTs) {
        ts = lastTs + 1000;
      }
      lastTs = ts;
      const explicitDist =
        typeof pt.cumulativeDistanceMeters === 'number' &&
        Number.isFinite(pt.cumulativeDistanceMeters) &&
        pt.cumulativeDistanceMeters >= cumDist
          ? pt.cumulativeDistanceMeters
          : cumDist;
      cumDist = explicitDist;
      flat.push({
        lat: pt.lat,
        lng: pt.lng,
        altitudeMeters: pt.altitudeMeters,
        timestampMs: ts,
        cumulativeDistanceMeters: cumDist,
      });
    }
  }
  return flat;
}

function buildLapSpecs(
  activity: Partial<CompletedActivity>,
  startedMs: number,
  totalDurationSec: number,
  totalDistanceMeters: number
): TcxLapSpec[] {
  const mode = activity.activityMode || ACTIVITY_MODES.RUN;
  const isStructured =
    mode === ACTIVITY_MODES.RUN_WALK ||
    mode === ACTIVITY_MODES.INTERVAL ||
    mode === ACTIVITY_MODES.TEMPO;

  const rawIntervals = Array.isArray(activity.intervalSplits) ? activity.intervalSplits : [];
  if (isStructured && rawIntervals.length > 0) {
    const specs: TcxLapSpec[] = [];
    let cursorMs = startedMs;
    for (const item of rawIntervals) {
      const sp = item as {
        phase?: string;
        durationMs?: number;
        distanceMeters?: number;
      };
      const durSec = Math.max(1, (Number(sp.durationMs) || 0) / 1000);
      const distM = Math.max(0, Number(sp.distanceMeters) || 0);
      const phase = String(sp.phase || '').toLowerCase();
      const intensity: 'Active' | 'Resting' =
        phase === 'walk' || phase === 'recovery' || phase === 'cooldown' ? 'Resting' : 'Active';
      const endMs = cursorMs + Math.round(durSec * 1000);
      specs.push({
        startTimeMs: cursorMs,
        endTimeMs: endMs,
        durationSec: durSec,
        distanceMeters: distM,
        intensity,
        trigger: 'Time',
      });
      cursorMs = endMs;
    }
    if (specs.length > 0) return specs;
  }

  const rawLaps = Array.isArray(activity.laps) ? activity.laps : [];
  if (rawLaps.length > 0) {
    const specs: TcxLapSpec[] = [];
    let cursorMs = startedMs;
    let coveredDist = 0;
    let coveredSec = 0;
    for (const item of rawLaps) {
      const lp = item as {
        splitDurationMs?: number;
        lapDistanceMeters?: number;
        isManual?: boolean;
      };
      const durSec = Math.max(1, (Number(lp.splitDurationMs) || 0) / 1000);
      const distM = Math.max(0, Number(lp.lapDistanceMeters) || 1000);
      const endMs = cursorMs + Math.round(durSec * 1000);
      specs.push({
        startTimeMs: cursorMs,
        endTimeMs: endMs,
        durationSec: durSec,
        distanceMeters: distM,
        intensity: 'Active',
        trigger: lp.isManual ? 'Manual' : 'Distance',
      });
      cursorMs = endMs;
      coveredDist += distM;
      coveredSec += durSec;
    }
    const remDist = Math.max(0, totalDistanceMeters - coveredDist);
    const remSec = Math.max(0, totalDurationSec - coveredSec);
    if (remDist >= 10 || remSec >= 5) {
      const durSec = Math.max(1, remSec);
      specs.push({
        startTimeMs: cursorMs,
        endTimeMs: cursorMs + Math.round(durSec * 1000),
        durationSec: durSec,
        distanceMeters: remDist,
        intensity: 'Active',
        trigger: 'Manual',
      });
    }
    if (specs.length > 0) return specs;
  }

  const safeDur = Math.max(1, totalDurationSec);
  return [
    {
      startTimeMs: startedMs,
      endTimeMs: startedMs + Math.round(safeDur * 1000),
      durationSec: safeDur,
      distanceMeters: Math.max(0, totalDistanceMeters),
      intensity: 'Active',
      trigger: 'Manual',
    },
  ];
}

/**
 * Generates standard Garmin TCX v2 XML with full Lap / Interval Splits for Strava,
 * Garmin Connect, and Intervals.icu import.
 */
export function buildTcxXml(
  activity?: Partial<CompletedActivity> | null,
  options?: TcxExportOptions
): string {
  const safeAct = activity || {};
  const startedMs =
    typeof safeAct.startedAtMs === 'number' && Number.isFinite(safeAct.startedAtMs)
      ? safeAct.startedAtMs
      : Date.now();
  const startedIso = new Date(startedMs).toISOString();
  const totalDistanceMeters = Math.max(0, Number(safeAct.distanceMeters) || 0);
  const totalDurationSec = Math.max(
    1,
    (Number(safeAct.movingTimeMs) || Number(safeAct.elapsedTimeMs) || 1000) / 1000
  );
  const sport = safeAct.activityMode === ACTIVITY_MODES.WALK ? 'Other' : 'Running';

  const rawSegments = Array.isArray(safeAct.segments) ? safeAct.segments : [];
  const exportSegments =
    options?.trimPrivacyMeters && options.trimPrivacyMeters > 0
      ? trimSegmentsForPrivacy(rawSegments, options.trimPrivacyMeters)
      : rawSegments;
  const flatPts = flattenTrackPoints(exportSegments, startedMs);

  const lapSpecs = buildLapSpecs(safeAct, startedMs, totalDurationSec, totalDistanceMeters);

  // Partition trackpoints across laps sequentially by timestamp so every point belongs to exactly 1 lap
  let ptCursor = 0;
  const lapsXml = lapSpecs
    .map((lap, lapIdx) => {
      const isLast = lapIdx === lapSpecs.length - 1;
      const lapPts: FlatTrackPoint[] = [];
      while (ptCursor < flatPts.length) {
        const pt = flatPts[ptCursor];
        if (!isLast && pt.timestampMs > lap.endTimeMs) break;
        lapPts.push(pt);
        ptCursor += 1;
      }

      const trackXml =
        lapPts.length > 0
          ? [
              '        <Track>',
              ...lapPts.map((pt) => {
                const altXml =
                  typeof pt.altitudeMeters === 'number' && Number.isFinite(pt.altitudeMeters)
                    ? `\n            <AltitudeMeters>${pt.altitudeMeters.toFixed(1)}</AltitudeMeters>`
                    : '';
                return [
                  '          <Trackpoint>',
                  `            <Time>${new Date(pt.timestampMs).toISOString()}</Time>`,
                  '            <Position>',
                  `              <LatitudeDegrees>${pt.lat.toFixed(7)}</LatitudeDegrees>`,
                  `              <LongitudeDegrees>${pt.lng.toFixed(7)}</LongitudeDegrees>`,
                  '            </Position>' + altXml,
                  `            <DistanceMeters>${pt.cumulativeDistanceMeters.toFixed(1)}</DistanceMeters>`,
                  '          </Trackpoint>',
                ].join('\n');
              }),
              '        </Track>',
            ].join('\n')
          : '';

      return [
        `      <Lap StartTime="${new Date(lap.startTimeMs).toISOString()}">`,
        `        <TotalTimeSeconds>${lap.durationSec.toFixed(1)}</TotalTimeSeconds>`,
        `        <DistanceMeters>${lap.distanceMeters.toFixed(1)}</DistanceMeters>`,
        `        <Calories>0</Calories>`,
        `        <Intensity>${lap.intensity}</Intensity>`,
        `        <TriggerMethod>${lap.trigger}</TriggerMethod>`,
        ...(trackXml ? [trackXml] : []),
        '      </Lap>',
      ].join('\n');
    })
    .join('\n');

  const noteParts = [`PACELINE (${safeAct.activityMode || 'run'})`];
  if (safeAct.notes) noteParts.push(safeAct.notes);
  const notesXml = `      <Notes>${escapeXml(noteParts.join(' — '))}</Notes>`;

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">',
    '  <Activities>',
    `    <Activity Sport="${sport}">`,
    `      <Id>${startedIso}</Id>`,
    lapsXml,
    notesXml,
    '      <Creator xsi:type="Device_t">',
    '        <Name>PACELINE Web Audio Coach</Name>',
    '      </Creator>',
    '    </Activity>',
    '  </Activities>',
    '</TrainingCenterDatabase>',
    '',
  ].join('\n');
}
