'use client';

import { INTERVAL_PHASES } from '@/engines/interval-guide';
import type { IntervalSplit, LapRecord } from '@/engines/workout-manager';
import { formatDuration, formatPaceShort } from '@/lib/formatters';
import { useI18n } from '@/lib/i18n';

export type SplitsTabMode = 'intervals' | 'laps';

interface SplitsTableProps {
  mode: SplitsTabMode;
  laps: ReadonlyArray<LapRecord>;
  intervalSplits: ReadonlyArray<IntervalSplit>;
  totalDistanceMeters: number;
  movingTimeMs: number;
}

export function SplitsTable({
  mode,
  laps,
  intervalSplits,
  totalDistanceMeters,
  movingTimeMs,
}: SplitsTableProps) {
  const { tr } = useI18n();
  if (mode === 'intervals') {
    return (
      <>
        <div className="splits-table-header">
          <span>{tr('PHASE', 'FASE')}</span>
          <span>{tr('TIME', 'WAKTU')}</span>
          <span>{tr('DIST', 'JARAK')}</span>
          <span>PACE</span>
        </div>
        <div className="splits-list tabular-nums">
          {intervalSplits.length === 0 ? (
            <div className="empty-state">
              {tr('No completed interval phases yet.', 'Belum ada fase interval yang selesai.')}
            </div>
          ) : (
            intervalSplits.map((split, idx) => {
              const phase = split.phase || INTERVAL_PHASES.RUN;
              const badgeClass =
                phase === INTERVAL_PHASES.COOLDOWN || phase === INTERVAL_PHASES.WARMUP
                  ? 'phase-badge-cooldown'
                  : phase === INTERVAL_PHASES.WALK || phase === INTERVAL_PHASES.RECOVERY
                    ? 'phase-badge-walk'
                    : 'phase-badge-run';
              const phaseLabel =
                phase === INTERVAL_PHASES.COOLDOWN
                  ? tr('COOL', 'PENDINGINAN')
                  : phase === INTERVAL_PHASES.WARMUP
                    ? tr('WARM', 'PEMANASAN')
                    : phase === INTERVAL_PHASES.WALK
                      ? tr('WALK', 'JALAN')
                      : phase === INTERVAL_PHASES.RECOVERY
                        ? tr('REC', 'PULIH')
                        : phase === INTERVAL_PHASES.WORK
                          ? tr('WORK', 'KERJA')
                          : phase === INTERVAL_PHASES.TEMPO
                            ? 'TEMPO'
                            : tr('RUN', 'LARI');
              const label =
                phase === INTERVAL_PHASES.COOLDOWN || phase === INTERVAL_PHASES.WARMUP
                  ? phaseLabel
                  : `#${split.index ?? idx + 1} ${phaseLabel}`;
              const distText = `${(Math.max(0, split.distanceMeters || 0) / 1000).toFixed(2)} km`;
              const paceText =
                split.paceSecPerKm !== null ? `${formatPaceShort(split.paceSecPerKm)} /km` : '--:--';
              return (
                <div key={`${label}-${idx}`} className="split-row">
                  <div className="split-row-main">
                    <span className={`phase-badge ${badgeClass}`}>{label}</span>
                    <span>{formatDuration(split.durationMs)}</span>
                    <span>{distText}</span>
                    <span>{paceText}</span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </>
    );
  }

  const autoLaps = laps.filter((l) => !l.isManual);
  const lastAutoLap = autoLaps[autoLaps.length - 1];
  const coveredMeters =
    typeof lastAutoLap?.targetDistanceMeters === 'number' ? lastAutoLap.targetDistanceMeters : 0;
  const coveredMovingMs =
    typeof lastAutoLap?.cumulativeMovingTimeMs === 'number' ? lastAutoLap.cumulativeMovingTimeMs : 0;
  const remMeters = Math.max(0, totalDistanceMeters - coveredMeters);
  const remMovingMs = Math.max(0, movingTimeMs - coveredMovingMs);
  const hasPartial = remMeters >= 30 && remMovingMs > 0;

  const paces = laps
    .map((l) => l.splitPaceSecPerKm)
    .filter((p) => Number.isFinite(p) && p > 0);
  const partialPaceSecPerKm = hasPartial ? remMovingMs / 1000 / (remMeters / 1000) : null;
  if (partialPaceSecPerKm) paces.push(partialPaceSecPerKm);

  const autoPaces = autoLaps
    .map((l) => l.splitPaceSecPerKm)
    .filter((p) => Number.isFinite(p) && p > 0);
  const fastestAuto = autoPaces.length > 0 ? Math.min(...autoPaces) : 0;
  const fastest = paces.length > 0 ? Math.min(...paces) : 0;
  const slowest = paces.length > 0 ? Math.max(...paces) : 0;
  const span = Math.max(1, slowest - fastest);

  const calcBarWidth = (pace: number): number => {
    const ratio = paces.length > 1 ? 100 - ((pace - fastest) / span) * 55 : 100;
    return Math.max(30, Math.min(100, Math.round(ratio)));
  };

  return (
    <>
      <div className="splits-table-header">
        <span>LAP</span>
        <span>PACE</span>
        <span>{tr('SPLIT', 'WAKTU')}</span>
        <span>TOTAL</span>
      </div>
      <div className="splits-list tabular-nums">
        {laps.length === 0 && !hasPartial ? (
          <div className="empty-state">
            {tr('No full 1 KM auto laps yet.', 'Belum ada lap 1 KM yang selesai.')}
          </div>
        ) : (
          <>
            {laps.map((lap) => {
              const isFastest =
                !lap.isManual && autoLaps.length >= 2 && lap.splitPaceSecPerKm === fastestAuto;
              return (
                <div
                  key={`${lap.isManual ? 'm' : 'a'}-${lap.lapNumber}`}
                  className={`split-row${isFastest ? ' split-row-fastest' : ''}`}
                >
                  <div className="split-row-main">
                    <strong>
                      {lap.isManual ? `LAP ${lap.lapNumber}` : `KM ${lap.lapNumber}`}
                      {lap.isManual && <span className="split-partial-tag">{tr('MAN', 'MAN')}</span>}
                      {isFastest && <span className="split-fastest-tag">{tr('BEST', 'TERBAIK')}</span>}
                    </strong>
                    <span>{formatPaceShort(lap.splitPaceSecPerKm)} /km</span>
                    <span>{formatDuration(lap.splitDurationMs)}</span>
                    <span>{formatDuration(lap.cumulativeMovingTimeMs)}</span>
                  </div>
                  <div className="split-bar-track">
                    <div
                      className="split-bar-fill"
                      style={{ width: `${calcBarWidth(lap.splitPaceSecPerKm)}%` }}
                    />
                  </div>
                </div>
              );
            })}
            {hasPartial && partialPaceSecPerKm !== null && (
              <div className="split-row split-row-partial">
                <div className="split-row-main">
                  <strong>
                    KM {autoLaps.length + 1}
                    <span className="split-partial-tag">{(remMeters / 1000).toFixed(2)} km</span>
                  </strong>
                  <span>{formatPaceShort(partialPaceSecPerKm)} /km</span>
                  <span>{formatDuration(remMovingMs)}</span>
                  <span>{formatDuration(movingTimeMs)}</span>
                </div>
                <div className="split-bar-track">
                  <div
                    className="split-bar-fill"
                    style={{ width: `${calcBarWidth(partialPaceSecPerKm)}%` }}
                  />
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
