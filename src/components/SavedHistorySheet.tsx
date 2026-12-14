'use client';

import { useEffect, useMemo, useState } from 'react';
import { ACTIVITY_MODES } from '@/engines/interval-guide';
import type { SavedActivityRecord } from '@/engines/workout-manager';
import { loadShoes, type ShoeRecord } from '@/lib/shoe-tracker';
import { useI18n } from '@/lib/i18n';
import {
  formatDateTime,
  formatDistanceKm,
  formatDuration,
  formatPaceShort,
  getEffortLabel,
  getModeLabel,
} from '@/lib/formatters';
import { TrainingStatsTab } from '@/components/history/TrainingStatsTab';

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
  { id: 'copilot', label: 'Co-Pilot' },
];

export function SavedHistorySheet({
  open,
  onClose,
  activities,
  onSelectActivity,
  onRequestDelete,
}: SavedHistorySheetProps) {
  const { tr } = useI18n();
  const [activeTab, setActiveTab] = useState<'history' | 'stats'>('history');
  const [modeFilter, setModeFilter] = useState<string>('all');
  const [tagFilter, setTagFilter] = useState<'all' | 'pain' | 'hard'>('all');
  const [shoeFilter, setShoeFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [shoes, setShoes] = useState<ShoeRecord[]>([]);

  useEffect(() => {
    if (open) setShoes(loadShoes());
  }, [open]);

  const filteredActivities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activities.filter((a) => {
      if (modeFilter === 'copilot') {
        const isCoPilot = (a.distanceMeters || 0) < 10 && (a.movingTimeMs || 0) > 0;
        if (!isCoPilot) return false;
      } else if (modeFilter !== 'all' && (a.activityMode || ACTIVITY_MODES.RUN) !== modeFilter) {
        return false;
      }
      if (tagFilter === 'pain' && a.bodyFeel !== 'pain') return false;
      if (tagFilter === 'hard' && a.effortRating !== 'hard') return false;
      if (shoeFilter !== 'all' && (a.shoeId || '') !== shoeFilter) return false;
      if (q) {
        const noteMatch = (a.notes || '').toLowerCase().includes(q);
        const modeMatch = (a.activityMode || '').toLowerCase().includes(q);
        if (!noteMatch && !modeMatch) return false;
      }
      return true;
    });
  }, [activities, modeFilter, tagFilter, shoeFilter, searchQuery]);

  if (!open) return null;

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

        <div
          className="segmented-tabs"
          role="tablist"
          aria-label={tr('Activity sections', 'Bagian aktivitas')}
        >
          <button
            type="button"
            role="tab"
            className="segmented-tab"
            aria-selected={activeTab === 'history'}
            onClick={() => setActiveTab('history')}
          >
            <i className="ri-history-line" aria-hidden="true" />
            <span>{tr('History', 'Riwayat')}</span>
          </button>
          <button
            type="button"
            role="tab"
            className="segmented-tab"
            aria-selected={activeTab === 'stats'}
            onClick={() => setActiveTab('stats')}
          >
            <i className="ri-bar-chart-2-line" aria-hidden="true" />
            <span>{tr('Stats & Shoes', 'Statistik & Sepatu')}</span>
          </button>
        </div>

        <div className="history-scroll-body">
          {activeTab === 'stats' && (
            <TrainingStatsTab
              activities={activities}
              shoes={shoes}
              onShoesChange={setShoes}
              onSelectActivity={onSelectActivity}
            />
          )}

          {activeTab === 'history' && activities.length > 0 && (
            <>
              <div className={`history-search-row${shoes.length > 0 ? ' has-shoes' : ''}`}>
                <input
                  type="search"
                  className="text-input"
                  placeholder={tr('Search session notes...', 'Cari catatan sesi...')}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label={tr('Search session notes', 'Cari catatan sesi')}
                />
                {shoes.length > 0 && (
                  <select
                    aria-label={tr('Filter by shoe', 'Filter berdasarkan sepatu')}
                    className="rw-select-input"
                    value={shoeFilter}
                    onChange={(e) => setShoeFilter(e.target.value)}
                  >
                    <option value="all">{tr('All Shoes', 'Semua Sepatu')}</option>
                    {shoes.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                )}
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
                    {opt.id === 'all'
                      ? tr('All', 'Semua')
                      : opt.id === ACTIVITY_MODES.RUN
                        ? tr('Run', 'Lari')
                        : opt.id === ACTIVITY_MODES.WALK
                          ? tr('Walk', 'Jalan')
                          : opt.label}
                  </button>
                ))}
              </div>

              <div
                className="history-filter-row"
                role="group"
                aria-label={tr('Filter by feel', 'Filter kondisi')}
              >
                {(
                  [
                    ['all', tr('All Effort', 'Semua Kondisi')],
                    ['hard', tr('Hard', 'Berat')],
                    ['pain', tr('Discomfort', 'Nyeri')],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className="preset-pill"
                    aria-pressed={tagFilter === id}
                    onClick={() => setTagFilter(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </>
          )}

          {activeTab === 'history' && (
            <div className="history-list tabular-nums">
              {filteredActivities.length === 0 ? (
                <div className="empty-state">
                  {activities.length === 0
                    ? tr(
                        'No saved activities on this device yet.',
                        'Belum ada aktivitas tersimpan di HP ini.'
                      )
                    : tr(
                        'No activities match this filter.',
                        'Tidak ada aktivitas untuk filter ini.'
                      )}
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
                    <div key={act.id} className="history-row">
                      <div className="history-row-top">
                        <div>
                          <div className="history-row-title">
                            <span className="history-row-distance">
                              {formatDistanceKm(act.distanceMeters)} KM
                            </span>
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
                        <div className="history-row-actions">
                          <button
                            type="button"
                            className="chip-btn chip-btn-sm"
                            onClick={() => onSelectActivity(act)}
                          >
                            <span>{tr('Details', 'Detail')}</span>
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn-sm"
                            aria-label={tr('Delete', 'Hapus')}
                            onClick={() => onRequestDelete(act.id)}
                          >
                            <i className="ri-delete-bin-line" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      <div className="history-row-metrics">
                        <div>
                          <span className="metric-label">
                            {tr('AVG PACE', 'PACE RATA-RATA')}
                          </span>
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
          )}
        </div>
      </div>
    </div>
  );
}
