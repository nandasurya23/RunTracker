import { calculateHaversineMeters } from './gps-math';
import { trimSegmentsForPrivacy, type GpxExportOptions } from './gpx-exporter';
import { ACTIVITY_MODES } from './interval-presets';
import type { CompletedActivity, StoredRouteSegment } from './storage-types';

export type TcxExportOptions = GpxExportOptions;

interface TcxLapSpec {
  startTimeMs: number;
  endTimeMs: number;
  endMovingMs: number;
  endDistanceMeters: number;
  durationSec: number;
  distanceMeters: number;
  intensity: 'Active' | 'Resting';
  trigger: 'Distance' | 'Time' | 'Manual';
}

interface FlatTrackPoint {
  segmentIndex: number;
  lat: number;
  lng: number;
  altitudeMeters?: number | null;
  timestampMs: number;
  cumulativeMovingMs: number;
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
  fallbackStartMs: number,
  recomputeDistanceFromZero = false
): FlatTrackPoint[] {
  const flat: FlatTrackPoint[] = [];
  let cumDist = 0;
  let cumMovingMs = 0;
  let lastTsSec: number | null = null;

  for (let segIdx = 0; segIdx < segments.length; segIdx += 1) {
    const seg = segments[segIdx];
    const pts = Array.isArray(seg?.points) ? seg.points : [];
    let prevValid: { lat: number; lng: number; tsMs: number } | null = null;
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
      const normalizedTsMs = tsSec * 1000;

      if (prevValid) {
        cumDist += calculateHaversineMeters(prevValid.lat, prevValid.lng, pt.lat, pt.lng);
        // Only accumulate moving time within the same continuous segment (excludes pause/gap time)
        cumMovingMs += Math.max(0, normalizedTsMs - prevValid.tsMs);
      }
      prevValid = { lat: pt.lat, lng: pt.lng, tsMs: normalizedTsMs };

      if (!recomputeDistanceFromZero) {
        const explicitDist =
          typeof pt.cumulativeDistanceMeters === 'number' &&
          Number.isFinite(pt.cumulativeDistanceMeters) &&
          pt.cumulativeDistanceMeters >= cumDist
            ? pt.cumulativeDistanceMeters
            : cumDist;
        cumDist = explicitDist;
      }
      flat.push({
        segmentIndex: seg.segmentIndex ?? segIdx,
        lat: pt.lat,
        lng: pt.lng,
        altitudeMeters: pt.altitudeMeters,
        timestampMs: normalizedTsMs,
        cumulativeMovingMs: cumMovingMs,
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
    let cumMovingMs = 0;
    let cumDist = 0;
    for (const item of rawIntervals) {
      const sp = item as {
        phase?: string;
        durationMs?: number;
        distanceMeters?: number;
      };
      const durSec = Math.max(1, (Number(sp.durationMs) || 0) / 1000);
      const durMs = Math.round(durSec * 1000);
      const distM = Math.max(0, Number(sp.distanceMeters) || 0);
      cumDist += distM;
      cumMovingMs += durMs;
      const phase = String(sp.phase || '').toLowerCase();
      const intensity: 'Active' | 'Resting' =
        phase === 'walk' || phase === 'recovery' || phase === 'cooldown' ? 'Resting' : 'Active';
      const endMs = cursorMs + durMs;
      specs.push({
        startTimeMs: cursorMs,
        endTimeMs: endMs,
        endMovingMs: cumMovingMs,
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
        endMovingMs: Math.round(coveredSec * 1000),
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
        endMovingMs: Math.round((coveredSec + durSec) * 1000),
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
      endMovingMs: Math.round(safeDur * 1000),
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
  const privacyTrimApplied = Boolean(options?.trimPrivacyMeters && options.trimPrivacyMeters > 0);
  const exportSegments = privacyTrimApplied
    ? trimSegmentsForPrivacy(rawSegments, options!.trimPrivacyMeters!)
    : rawSegments;
  const flatPts = flattenTrackPoints(exportSegments, rawStartedMs, privacyTrimApplied);

  // Backfill null altitudes if the session has valid altitude readings so Strava receives a continuous stream
  const firstValidAlt =
    flatPts.find((p) => typeof p.altitudeMeters === 'number' && Number.isFinite(p.altitudeMeters))
      ?.altitudeMeters ?? null;
  const hasAltitude = firstValidAlt !== null;
  if (hasAltitude) {
    let lastKnownAlt = firstValidAlt;
    for (const pt of flatPts) {
      if (typeof pt.altitudeMeters === 'number' && Number.isFinite(pt.altitudeMeters)) {
        lastKnownAlt = pt.altitudeMeters;
      } else {
        pt.altitudeMeters = lastKnownAlt;
      }
    }
  }

  // Align Activity Id & first Lap StartTime with first actual trackpoint when available
  // so Strava & Garmin always see <Id> === first <Lap StartTime>
  const startedMs = flatPts.length > 0 ? flatPts[0].timestampMs : rawStartedMs;
  const startedIso = formatTcxIso(startedMs);

  const effectiveTotalDist =
    privacyTrimApplied && flatPts.length > 0
      ? flatPts[flatPts.length - 1].cumulativeDistanceMeters
      : totalDistanceMeters;
  const effectiveTotalDurSec =
    privacyTrimApplied && flatPts.length >= 2
      ? Math.max(1, (flatPts[flatPts.length - 1].timestampMs - flatPts[0].timestampMs) / 1000)
      : totalDurationSec;

  const lapSpecs = buildLapSpecs(safeAct, startedMs, effectiveTotalDurSec, effectiveTotalDist);
  const useDistancePartition =
    flatPts.length > 0 &&
    lapSpecs.length > 1 &&
    lapSpecs.every((l) => l.trigger === 'Distance' || l.trigger === 'Manual') &&
    flatPts[flatPts.length - 1].cumulativeDistanceMeters > 0;

  let ptCursor = 0;
  let lastLapStartSec: number | null = null;
  const lapsXml = lapSpecs
    .map((lap, lapIdx) => {
      const isLast = lapIdx === lapSpecs.length - 1;
      const lapPts: FlatTrackPoint[] = [];
      while (ptCursor < flatPts.length) {
        const pt = flatPts[ptCursor];
        if (!isLast) {
          if (useDistancePartition) {
            if (pt.cumulativeDistanceMeters > lap.endDistanceMeters) break;
          } else if (pt.cumulativeMovingMs > lap.endMovingMs) {
            break;
          }
        }
        lapPts.push(pt);
        ptCursor += 1;
      }

      // Guarantee strictly increasing Lap StartTime (required by Strava TCX parser)
      const rawLapStartMs = lapPts.length > 0 ? lapPts[0].timestampMs : lap.startTimeMs;
      let lapStartSec = Math.floor(rawLapStartMs / 1000);
      if (lastLapStartSec !== null && lapStartSec <= lastLapStartSec) {
        lapStartSec = lastLapStartSec + 1;
      }
      lastLapStartSec = lapStartSec;

      // Group trackpoints by pause-separated segmentIndex into distinct <Track> blocks
      const trackGroups: FlatTrackPoint[][] = [];
      for (const pt of lapPts) {
        const prevGroup = trackGroups[trackGroups.length - 1];
        if (!prevGroup || prevGroup[0].segmentIndex !== pt.segmentIndex) {
          trackGroups.push([pt]);
        } else {
          prevGroup.push(pt);
        }
      }

      const tracksXml = trackGroups
        .map((group) =>
          [
            '        <Track>',
            ...group.map((pt) => {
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
        )
        .join('\n');

      const lapDistMeters =
        privacyTrimApplied && lapPts.length >= 2
          ? Math.max(
              0,
              lapPts[lapPts.length - 1].cumulativeDistanceMeters - lapPts[0].cumulativeDistanceMeters
            )
          : lap.distanceMeters;
      const lapDurationSec =
        privacyTrimApplied && lapPts.length >= 2
          ? Math.max(1, (lapPts[lapPts.length - 1].timestampMs - lapPts[0].timestampMs) / 1000)
          : lap.durationSec;

      return [
        `      <Lap StartTime="${formatTcxIso(lapStartSec * 1000)}">`,
        `        <TotalTimeSeconds>${lapDurationSec.toFixed(1)}</TotalTimeSeconds>`,
        `        <DistanceMeters>${lapDistMeters.toFixed(1)}</DistanceMeters>`,
        `        <Calories>0</Calories>`,
        `        <Intensity>${lap.intensity}</Intensity>`,
        `        <TriggerMethod>${lap.trigger}</TriggerMethod>`,
        ...(tracksXml ? [tracksXml] : []),
        '      </Lap>',
      ].join('\n');
    })
    .join('\n');

  const noteParts = [`PACELINE (${safeAct.activityMode || 'run'})`];
  if (safeAct.notes) noteParts.push(safeAct.notes);
  const notesXml = `      <Notes>${escapeXml(noteParts.join(' — '))}</Notes>`;

  const creatorDeviceName = hasAltitude ? 'PACELINE with barometer' : 'PACELINE';

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2 http://www.garmin.com/xmlschemas/TrainingCenterDatabasev2.xsd">',
    '  <Activities>',
    `    <Activity Sport="${sport}">`,
    `      <Id>${startedIso}</Id>`,
    lapsXml,
    notesXml,
    '      <Creator xsi:type="Device_t">',
    `        <Name>${creatorDeviceName}</Name>`,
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
