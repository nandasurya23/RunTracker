import { calculateHaversineMeters } from './gps-math';
import { trimSegmentsForPrivacy, type GpxExportOptions } from './gpx-exporter';
import { ACTIVITY_MODES } from './interval-presets';
import type { CompletedActivity, StoredRouteSegment } from './storage-types';

export type TcxExportOptions = GpxExportOptions;

interface TcxLapSpec {
  startTimeMs: number;
  endTimeMs: number;
  endDistanceMeters: number;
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

/**
 * Formats epoch ms as clean UTC ISO-8601 without fractional milliseconds (YYYY-MM-DDTHH:MM:SSZ),
 * matching strict TCX v2 parsers (COROS Training Hub, Garmin Connect, Strava).
 */
function formatTcxIso(ms: number): string {
  const safeMs = Number.isFinite(ms) ? ms : Date.now();
  return new Date(safeMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function flattenTrackPoints(
  segments: ReadonlyArray<StoredRouteSegment>,
  fallbackStartMs: number
): FlatTrackPoint[] {
  const flat: FlatTrackPoint[] = [];
  let cumDist = 0;
  let lastTsSec: number | null = null;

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
      const rawMs =
        typeof pt.timestampMs === 'number' && Number.isFinite(pt.timestampMs)
          ? pt.timestampMs
          : lastTsSec !== null
            ? (lastTsSec + 1) * 1000
            : fallbackStartMs;
      // Strict 1-second monotonic timestamps so no two Trackpoints share an identical <Time>
      let tsSec = Math.floor(rawMs / 1000);
      if (lastTsSec !== null && tsSec <= lastTsSec) {
        tsSec = lastTsSec + 1;
      }
      lastTsSec = tsSec;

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
        timestampMs: tsSec * 1000,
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
    let cumDist = 0;
    for (const item of rawIntervals) {
      const sp = item as {
        phase?: string;
        durationMs?: number;
        distanceMeters?: number;
      };
      const durSec = Math.max(1, (Number(sp.durationMs) || 0) / 1000);
      const distM = Math.max(0, Number(sp.distanceMeters) || 0);
      cumDist += distM;
      const phase = String(sp.phase || '').toLowerCase();
      const intensity: 'Active' | 'Resting' =
        phase === 'walk' || phase === 'recovery' || phase === 'cooldown' ? 'Resting' : 'Active';
      const endMs = cursorMs + Math.round(durSec * 1000);
      specs.push({
        startTimeMs: cursorMs,
        endTimeMs: endMs,
        endDistanceMeters: cumDist,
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
      coveredDist += distM;
      coveredSec += durSec;
      specs.push({
        startTimeMs: cursorMs,
        endTimeMs: endMs,
        endDistanceMeters: coveredDist,
        durationSec: durSec,
        distanceMeters: distM,
        intensity: 'Active',
        trigger: lp.isManual ? 'Manual' : 'Distance',
      });
      cursorMs = endMs;
    }
    const remDist = Math.max(0, totalDistanceMeters - coveredDist);
    const remSec = Math.max(0, totalDurationSec - coveredSec);
    if (remDist >= 10 || remSec >= 5) {
      const durSec = Math.max(1, remSec);
      specs.push({
        startTimeMs: cursorMs,
        endTimeMs: cursorMs + Math.round(durSec * 1000),
        endDistanceMeters: totalDistanceMeters,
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
      endDistanceMeters: Math.max(0, totalDistanceMeters),
      durationSec: safeDur,
      distanceMeters: Math.max(0, totalDistanceMeters),
      intensity: 'Active',
      trigger: 'Manual',
    },
  ];
}

/**
 * Generates strict Garmin TrainingCenterDatabase v2 (TCX) XML compatible with
 * COROS Training Hub, Garmin Connect, Strava, and Intervals.icu.
 */
export function buildTcxXml(
  activity?: Partial<CompletedActivity> | null,
  options?: TcxExportOptions
): string {
  const safeAct = activity || {};
  const rawStartedMs =
    typeof safeAct.startedAtMs === 'number' && Number.isFinite(safeAct.startedAtMs)
      ? safeAct.startedAtMs
      : Date.now();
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
  const flatPts = flattenTrackPoints(exportSegments, rawStartedMs);

  // Align Activity Id & first Lap StartTime with first actual trackpoint when available
  const startedMs = flatPts.length > 0 ? Math.min(rawStartedMs, flatPts[0].timestampMs) : rawStartedMs;
  const startedIso = formatTcxIso(startedMs);

  const lapSpecs = buildLapSpecs(safeAct, startedMs, totalDurationSec, totalDistanceMeters);
  const useDistancePartition =
    flatPts.length > 0 &&
    lapSpecs.length > 1 &&
    lapSpecs.every((l) => l.trigger === 'Distance' || l.trigger === 'Manual') &&
    flatPts[flatPts.length - 1].cumulativeDistanceMeters > 0;

  let ptCursor = 0;
  const lapsXml = lapSpecs
    .map((lap, lapIdx) => {
      const isLast = lapIdx === lapSpecs.length - 1;
      const lapPts: FlatTrackPoint[] = [];
      while (ptCursor < flatPts.length) {
        const pt = flatPts[ptCursor];
        if (!isLast) {
          if (useDistancePartition) {
            if (pt.cumulativeDistanceMeters > lap.endDistanceMeters) break;
          } else if (pt.timestampMs > lap.endTimeMs) {
            break;
          }
        }
        lapPts.push(pt);
        ptCursor += 1;
      }

      const lapStartMs = lapPts.length > 0 ? lapPts[0].timestampMs : lap.startTimeMs;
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
                  `            <Time>${formatTcxIso(pt.timestampMs)}</Time>`,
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
        `      <Lap StartTime="${formatTcxIso(lapStartMs)}">`,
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
    '<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2 http://www.garmin.com/xmlschemas/TrainingCenterDatabasev2.xsd">',
    '  <Activities>',
    `    <Activity Sport="${sport}">`,
    `      <Id>${startedIso}</Id>`,
    lapsXml,
    notesXml,
    '      <Creator xsi:type="Device_t">',
    '        <Name>PACELINE</Name>',
    '        <UnitId>0</UnitId>',
    '        <ProductID>0</ProductID>',
    '        <Version>',
    '          <VersionMajor>4</VersionMajor>',
    '          <VersionMinor>0</VersionMinor>',
    '          <BuildMajor>0</BuildMajor>',
    '          <BuildMinor>0</BuildMinor>',
    '        </Version>',
    '      </Creator>',
    '    </Activity>',
    '  </Activities>',
    '  <Author xsi:type="Application_t">',
    '    <Name>PACELINE</Name>',
    '    <Build>',
    '      <Version>',
    '        <VersionMajor>4</VersionMajor>',
    '        <VersionMinor>0</VersionMinor>',
    '        <BuildMajor>0</BuildMajor>',
    '        <BuildMinor>0</BuildMinor>',
    '      </Version>',
    '    </Build>',
    '    <LangID>en</LangID>',
    '    <PartNumber>000-00000-00</PartNumber>',
    '  </Author>',
    '</TrainingCenterDatabase>',
    '',
  ].join('\n');
}
