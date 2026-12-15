'use client';

import { ACTIVITY_MODES } from '@/engines/interval-guide';
import type { IntervalSplit, PhaseSummary, PhaseSummaryBucket } from '@/engines/workout-manager';
import { formatDuration, formatPaceShort } from '@/lib/formatters';
import { useI18n } from '@/lib/i18n';

function fmtPhaseSub(b: PhaseSummaryBucket | undefined): string {
  const dist = `${((b?.distanceMeters || 0) / 1000).toFixed(2)} km`;
  const pace =
    b && typeof b.paceSecPerKm === 'number' && Number.isFinite(b.paceSecPerKm)
      ? `${formatPaceShort(b.paceSecPerKm)}/km`
      : '--:--';
  return `${dist} • ${pace}`;
}

interface ActivityPhaseBreakdownProps {
  activeMode: string;
  phaseSummary: PhaseSummary | null;
  intervalSplits: ReadonlyArray<IntervalSplit>;
}

export function ActivityPhaseBreakdown({
  activeMode,
  phaseSummary,
  intervalSplits,
}: ActivityPhaseBreakdownProps) {
  const { tr } = useI18n();
  if (activeMode === ACTIVITY_MODES.RUN_WALK) {
    return (
      <div className="phase-breakdown-grid">
        <div className="phase-stat-item">
          <span className="phase-badge phase-badge-run">{tr('RUN', 'LARI')}</span>
          <strong className="phase-stat-main tabular-nums">
            {formatDuration(phaseSummary?.run?.durationMs || 0)}
          </strong>
          <span className="setting-desc tabular-nums">{fmtPhaseSub(phaseSummary?.run)}</span>
        </div>
        <div className="phase-stat-item">
          <span className="phase-badge phase-badge-walk">{tr('WALK', 'JALAN')}</span>
          <strong className="phase-stat-main tabular-nums">
            {formatDuration(phaseSummary?.walk?.durationMs || 0)}
          </strong>
          <span className="setting-desc tabular-nums">{fmtPhaseSub(phaseSummary?.walk)}</span>
        </div>
        <div className="phase-stat-item">
          <span className="phase-badge phase-badge-cooldown">{tr('COOL DOWN', 'PENDINGINAN')}</span>
          <strong className="phase-stat-main tabular-nums">
            {formatDuration(phaseSummary?.cooldown?.durationMs || 0)}
          </strong>
          <span className="setting-desc tabular-nums">{fmtPhaseSub(phaseSummary?.cooldown)}</span>
        </div>
      </div>
    );
  }

  if (
    (activeMode === ACTIVITY_MODES.INTERVAL || activeMode === ACTIVITY_MODES.TEMPO) &&
    intervalSplits.length > 0
  ) {
    const agg = (phaseKey: string) => {
      let durationMs = 0;
      let distanceMetersSum = 0;
      let count = 0;
      for (const s of intervalSplits) {
        if (s.phase === phaseKey) {
          durationMs += s.durationMs || 0;
          distanceMetersSum += s.distanceMeters || 0;
          count += 1;
        }
      }
      const paceSecPerKm =
        distanceMetersSum >= 15 ? durationMs / 1000 / (distanceMetersSum / 1000) : null;
      return { durationMs, distanceMeters: distanceMetersSum, paceSecPerKm, count };
    };
    const mainKey = activeMode === ACTIVITY_MODES.TEMPO ? 'tempo' : 'work';
    const mainStat = agg(mainKey);
    const recStat = agg(activeMode === ACTIVITY_MODES.TEMPO ? 'warmup' : 'recovery');
    const cdStat = agg('cooldown');

    return (
      <div className="phase-breakdown-grid">
        <div className="phase-stat-item">
          <span className="phase-badge phase-badge-run">
            {activeMode === ACTIVITY_MODES.TEMPO ? 'TEMPO' : tr('WORK', 'KERJA')}
          </span>
          <strong className="phase-stat-main tabular-nums">
            {formatDuration(mainStat.durationMs)}
          </strong>
          <span className="setting-desc tabular-nums">{fmtPhaseSub(mainStat)}</span>
        </div>
        <div className="phase-stat-item">
          <span className="phase-badge phase-badge-walk">
            {activeMode === ACTIVITY_MODES.TEMPO ? tr('WARM UP', 'PEMANASAN') : tr('RECOVERY', 'PEMULIHAN')}
          </span>
          <strong className="phase-stat-main tabular-nums">
            {formatDuration(recStat.durationMs)}
          </strong>
          <span className="setting-desc tabular-nums">{fmtPhaseSub(recStat)}</span>
        </div>
        <div className="phase-stat-item">
          <span className="phase-badge phase-badge-cooldown">{tr('COOL DOWN', 'PENDINGINAN')}</span>
          <strong className="phase-stat-main tabular-nums">
            {formatDuration(cdStat.durationMs)}
          </strong>
          <span className="setting-desc tabular-nums">{fmtPhaseSub(cdStat)}</span>
        </div>
      </div>
    );
  }

  return null;
}
