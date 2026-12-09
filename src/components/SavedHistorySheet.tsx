'use client';

import { useMemo, useState } from 'react';
import { ACTIVITY_MODES } from '@/engines/interval-guide';
import type { SavedActivityRecord } from '@/engines/workout-manager';
import { computeTrainingStats } from '@/lib/activity-analytics';
import { useI18n } from '@/lib/i18n';
import {
  formatDateTime,
  formatDistanceKm,
  formatDuration,
  formatPaceShort,
  getEffortLabel,
  getModeLabel,
} from '@/lib/formatters';

interface SavedHistorySheetProps {
  open: boolean;
  onClose: () => void;
  activities: ReadonlyArray<SavedActivityRecord>;
  onSelectActivity: (activity: SavedActivityRecord) => void;
  onRequestDelete: (activityId: string) => void;
}

const FILTER_OPTIONS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'all', label: 'All' },
  { id: ACTIVITY_MODES.RUN, label: 'Run' },
  { id: ACTIVITY_MODES.WALK, label: 'Walk' },
  { id: ACTIVITY_MODES.RUN_WALK, label: 'Run-Walk' },
  { id: ACTIVITY_MODES.INTERVAL, label: 'Interval' },
  { id: ACTIVITY_MODES.TEMPO, label: 'Tempo' },
];

export function SavedHistorySheet({
  open,
  onClose,
  activities,
  onSelectActivity,
  onRequestDelete,
}: SavedHistorySheetProps) {
  const { tr } = useI18n();
  const [modeFilter, setModeFilter] = useState<string>('all');

  const stats = useMemo(() => computeTrainingStats(activities), [activities]);
  const filteredActivities = useMemo(() => {
    if (modeFilter === 'all') return activities;
    return activities.filter((a) => (a.activityMode || ACTIVITY_MODES.RUN) === modeFilter);
  }, [activities, modeFilter]);

  if (!open) return null;

  const maxWeekMeters = Math.max(
    1000,
    ...stats.weeklyBuckets.map((b) => b.distanceMeters)
  );

  const openById = (id: string | undefined) => {
    if (!id) return;
    const found = activities.find((a) => a.id === id);
    if (found) onSelectActivity(found);
  };

  return (
    <div
      className="bottom-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="history-title"
      hidden={!open}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bottom-sheet-card bottom-sheet-tall">
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="sheet-header">
          <h2 id="history-title" className="sheet-title">
            {tr('Activity', 'Aktivitas')}
          </h2>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            aria-label={tr('Close history', 'Tutup aktivitas')}
            onClick={onClose}
          >
            <i className="ri-close-line" aria-hidden="true" />
          </button>
        </div>

        <div className="history-scroll-body">
          {activities.length > 0 && (
            <>
              <div className="dashboard-kpi-grid tabular-nums">
                <div className="dashboard-kpi-card">
                  <span className="metric-label">{tr('THIS WEEK', 'MINGGU INI')}</span>
                  <span className="dashboard-kpi-val accent">
                    {formatDistanceKm(stats.thisWeekDistanceMeters)} km
                  </span>
                </div>
                <div className="dashboard-kpi-card">
                  <span className="metric-label">{tr('STREAK', 'STREAK')}</span>
                  <span className="dashboard-kpi-val">
                    {stats.weeklyStreak} {tr(stats.weeklyStreak === 1 ? 'wk' : 'wks', 'mgg')}
                  </span>
                </div>
                <div className="dashboard-kpi-card">
                  <span className="metric-label">{tr('MONTH KM', 'BULAN INI')}</span>
                  <span className="dashboard-kpi-val">
                    {formatDistanceKm(stats.thisMonthDistanceMeters)} km
                  </span>
                </div>
              </div>

              <div className="weekly-chart-card tabular-nums">
                <div className="weekly-chart-header">
                  <span className="metric-label">{tr('WEEKLY MILEAGE (6 WEEKS)', 'JARAK MINGGUAN (6 MINGGU)')}</span>
                  <span>
                    {stats.totalRuns} {tr(stats.totalRuns === 1 ? 'total run' : 'total runs', 'sesi')}
                  </span>
                </div>
                <div className="weekly-bars-grid" aria-label="Weekly mileage bar chart">
                  {stats.weeklyBuckets.map((b) => {
                    const pct =
                      b.distanceMeters > 0
                        ? Math.max(8, Math.round((b.distanceMeters / maxWeekMeters) * 100))
                        : 0;
                    const kmText =
                      b.distanceMeters >= 1000
                        ? (b.distanceMeters / 1000).toFixed(1)
                        : b.distanceMeters > 0
                          ? (b.distanceMeters / 1000).toFixed(1)
                          : '';
                    return (
                      <div
                        key={b.weekStartMs}
                        className={`weekly-bar-col${b.isCurrentWeek ? ' current' : ''}`}
                      >
                        <span className="weekly-bar-km">{kmText}</span>
                        <div className="weekly-bar-track">
                          <div className="weekly-bar-fill" style={{ height: `${pct}%` }} />
                        </div>
                        <span className="weekly-bar-label">{b.label}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pr-grid tabular-nums">
                <button
                  type="button"
                  className="pr-card"
                  disabled={!stats.prs.fastest1k}
                  onClick={() => openById(stats.prs.fastest1k?.activityId)}
                >
                  <div className="pr-card-top">
                    <span>Best 1K</span>
                    <i className="ri-trophy-line" aria-hidden="true" />
                  </div>
                  <strong className="pr-card-val">{stats.prs.fastest1k?.valueLabel || '--'}</strong>
                  <span className="pr-card-sub">
                    {stats.prs.fastest1k?.subLabel || 'Run ≥ 1 km'}
                  </span>
                </button>

                <button
                  type="button"
                  className="pr-card"
                  disabled={!stats.prs.fastest5k}
                  onClick={() => openById(stats.prs.fastest5k?.activityId)}
                >
                  <div className="pr-card-top">
                    <span>Best 5K</span>
                    <i className="ri-medal-line" aria-hidden="true" />
                  </div>
                  <strong className="pr-card-val">{stats.prs.fastest5k?.valueLabel || '--'}</strong>
                  <span className="pr-card-sub">
                    {stats.prs.fastest5k?.subLabel || 'Run ≥ 5 km'}
                  </span>
                </button>

                <button
                  type="button"
                  className="pr-card"
                  disabled={!stats.prs.fastest10k}
                  onClick={() => openById(stats.prs.fastest10k?.activityId)}
                >
                  <div className="pr-card-top">
                    <span>Best 10K</span>
                    <i className="ri-award-line" aria-hidden="true" />
                  </div>
                  <strong className="pr-card-val">
                    {stats.prs.fastest10k?.valueLabel || '--'}
                  </strong>
                  <span className="pr-card-sub">
                    {stats.prs.fastest10k?.subLabel || 'Run ≥ 10 km'}
                  </span>
                </button>

                <button
                  type="button"
                  className="pr-card"
                  disabled={!stats.prs.longestRun}
                  onClick={() => openById(stats.prs.longestRun?.activityId)}
                >
                  <div className="pr-card-top">
                    <span>{tr('Longest', 'Terjauh')}</span>
                    <i className="ri-route-line" aria-hidden="true" />
                  </div>
                  <strong className="pr-card-val">
                    {stats.prs.longestRun?.valueLabel || '--'}
                  </strong>
                  <span className="pr-card-sub">
                    {stats.prs.longestRun?.subLabel || tr('No runs yet', 'Belum ada lari')}
                  </span>
                </button>
              </div>

              <div className="history-filter-row" role="group" aria-label="Filter activities">
                {FILTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className="preset-pill"
                    aria-pressed={modeFilter === opt.id}
                    onClick={() => setModeFilter(opt.id)}
                  >
                    {opt.id === 'all' ? tr('All', 'Semua') : opt.id === ACTIVITY_MODES.RUN ? tr('Run', 'Lari') : opt.id === ACTIVITY_MODES.WALK ? tr('Walk', 'Jalan') : opt.label}
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="history-list tabular-nums">
            {filteredActivities.length === 0 ? (
              <div className="empty-state">
                {activities.length === 0
                  ? tr('No saved activities on this device yet.', 'Belum ada aktivitas tersimpan di HP ini.')
                  : tr('No activities match this filter.', 'Tidak ada aktivitas untuk filter ini.')}
              </div>
            ) : (
              filteredActivities.map((act) => {
                const actMode = act.activityMode || ACTIVITY_MODES.RUN;
                const effortTag = getEffortLabel(act.effortRating);
                const lapsCount = Array.isArray(act.laps) ? act.laps.length : 0;
                const lapWord = lapsCount === 1 ? 'lap' : 'laps';
                const extraMeta =
                  actMode === ACTIVITY_MODES.WALK &&
                  typeof act.steps === 'number' &&
                  Number.isFinite(act.steps)
                    ? ` • ${act.steps.toLocaleString('en-US')} steps`
                    : (actMode === ACTIVITY_MODES.RUN_WALK ||
                          actMode === ACTIVITY_MODES.INTERVAL ||
                          actMode === ACTIVITY_MODES.TEMPO) &&
                        Array.isArray(act.intervalSplits)
                      ? ` • ${act.intervalSplits.length} intervals`
                      : ` • ${lapsCount} ${lapWord}`;

                return (
                  <div key={act.id} className="history-card">
                    <div className="history-card-top">
                      <div>
                        <div className="summary-title-row">
                          <strong>{formatDistanceKm(act.distanceMeters)} KM</strong>
                          <span className="pill pill-mode pill-compact" data-mode={actMode}>
                            {getModeLabel(actMode)}
                          </span>
                          {effortTag && <span className="pill pill-compact">{effortTag}</span>}
                        </div>
                        <div className="setting-desc">
                          {formatDateTime(act.startedAtMs)}
                          {extraMeta}
                        </div>
                      </div>
                      <div className="history-card-actions">
                        <button
                          type="button"
                          className="history-view-btn"
                          onClick={() => onSelectActivity(act)}
                        >
                          <i className="ri-eye-line" aria-hidden="true" />
                          <span>{tr('Details', 'Detail')}</span>
                        </button>
                        <button
                          type="button"
                          className="history-delete-btn"
                          onClick={() => onRequestDelete(act.id)}
                        >
                          <i className="ri-delete-bin-line" aria-hidden="true" />
                          <span>{tr('Delete', 'Hapus')}</span>
                        </button>
                      </div>
                    </div>
                    <div className="history-card-metrics">
                      <div>
                        <span className="metric-label">{tr('AVG PACE', 'PACE RATA-RATA')}</span>
                        <strong>{formatPaceShort(act.averagePaceSecPerKm)} /km</strong>
                      </div>
                      <div>
                        <span className="metric-label">{tr('MOVING', 'GERAK')}</span>
                        <strong>{formatDuration(act.movingTimeMs)}</strong>
                      </div>
                      <div>
                        <span className="metric-label">{tr('ELAPSED', 'TOTAL')}</span>
                        <strong>{formatDuration(act.elapsedTimeMs)}</strong>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
