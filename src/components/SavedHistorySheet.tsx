'use client';

import { useEffect, useMemo, useState } from 'react';
import { ACTIVITY_MODES } from '@/engines/interval-guide';
import type { SavedActivityRecord } from '@/engines/workout-manager';
import { computeRecoveryInsight, computeTrainingStats } from '@/lib/activity-analytics';
import {
  computeShoeMileage,
  createShoeRecord,
  loadShoes,
  saveShoes,
  type ShoeRecord,
} from '@/lib/shoe-tracker';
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
  const [newShoeName, setNewShoeName] = useState('');
  const [newShoeMaxKm, setNewShoeMaxKm] = useState('600');
  const [newShoeInitialKm, setNewShoeInitialKm] = useState('0');
  const [addingShoe, setAddingShoe] = useState(false);

  useEffect(() => {
    if (open) setShoes(loadShoes());
  }, [open]);

  const stats = useMemo(() => computeTrainingStats(activities), [activities]);
  const recovery = useMemo(() => computeRecoveryInsight(activities), [activities]);
  const shoeSummaries = useMemo(() => computeShoeMileage(shoes, activities), [shoes, activities]);

  const handleAddShoe = () => {
    const maxKm = Number(newShoeMaxKm) || 600;
    const initialKm = Number(newShoeInitialKm) || 0;
    const created = createShoeRecord(newShoeName, maxKm, initialKm);
    if (!created) return;
    const next = [...shoes, created];
    setShoes(next);
    saveShoes(next);
    setNewShoeName('');
    setNewShoeMaxKm('600');
    setNewShoeInitialKm('0');
    setAddingShoe(false);
  };

  const handleToggleRetireShoe = (id: string) => {
    const next = shoes.map((s) => (s.id === id ? { ...s, retired: !s.retired } : s));
    setShoes(next);
    saveShoes(next);
  };

  const handleRemoveShoe = (id: string) => {
    const next = shoes.filter((s) => s.id !== id);
    setShoes(next);
    saveShoes(next);
    setConfirmDeleteShoeId(null);
  };
  const [confirmDeleteShoeId, setConfirmDeleteShoeId] = useState<string | null>(null);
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

        <div className="segmented-tabs" role="tablist" aria-label={tr('Activity sections', 'Bagian aktivitas')}>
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
          {activeTab === 'stats' && activities.length > 0 && (
            <>
              <div className="dashboard-kpi-strip tabular-nums">
                <div className="dashboard-kpi-item">
                  <span className="metric-label">{tr('THIS WEEK', 'MINGGU INI')}</span>
                  <span className="dashboard-kpi-val accent">
                    {formatDistanceKm(stats.thisWeekDistanceMeters)} km
                  </span>
                  <span className="setting-desc">
                    {stats.thisWeekCount} {tr(stats.thisWeekCount === 1 ? 'session' : 'sessions', 'sesi')}
                  </span>
                </div>
                <div className="dashboard-kpi-item">
                  <span className="metric-label">{tr('STREAK', 'STREAK')}</span>
                  <span className="dashboard-kpi-val">
                    {stats.weeklyStreak} {tr(stats.weeklyStreak === 1 ? 'wk' : 'wks', 'mgg')}
                  </span>
                </div>
                <div className="dashboard-kpi-item">
                  <span className="metric-label">{tr('MONTH KM', 'BULAN INI')}</span>
                  <span className="dashboard-kpi-val">
                    {formatDistanceKm(stats.thisMonthDistanceMeters)} km
                  </span>
                </div>
              </div>

              {recovery && (
                <div className={`recovery-insight-block tone-${recovery.tone}`}>
                  <div className="recovery-insight-top">
                    <i
                      className={
                        recovery.tone === 'rest'
                          ? 'ri-heart-pulse-line'
                          : recovery.tone === 'caution'
                            ? 'ri-alert-line'
                            : 'ri-shield-check-line'
                      }
                      aria-hidden="true"
                    />
                    <strong>{tr(recovery.titleEn, recovery.titleId)}</strong>
                  </div>
                  <p className="recovery-insight-desc">
                    {tr(recovery.detailEn, recovery.detailId)}
                  </p>
                  {(recovery.easyPct !== null || recovery.hardCountLast7d > 0) && (
                    <span className="recovery-insight-note tabular-nums">
                      {recovery.easyPct !== null
                        ? tr(`14d: ${recovery.easyPct}% Easy`, `14h: ${recovery.easyPct}% Santai`)
                        : ''}
                      {recovery.easyPct !== null && recovery.hardCountLast7d > 0 ? ' · ' : ''}
                      {recovery.hardCountLast7d > 0
                        ? tr(
                            `${recovery.hardCountLast7d} hard (7d)`,
                            `${recovery.hardCountLast7d} sesi berat (7h)`
                          )
                        : ''}
                    </span>
                  )}
                  <span className="recovery-insight-note">
                    {tr(
                      'Guide based on your Talk Test effort & mileage (no heart rate sensor).',
                      'Panduan berdasarkan Talk Test & jarak mingguanmu (tanpa sensor detak jantung).'
                    )}
                  </span>
                </div>
              )}
            </>
          )}

          <div className="dashboard-section tabular-nums">
            <div className="dashboard-section-header">
              <span className="metric-label">
                {tr('SHOE ROTATION', 'ROTASI SEPATU')}
              </span>
              <button
                type="button"
                className="setting-pill-btn"
                onClick={() => setAddingShoe((p) => !p)}
              >
                {addingShoe ? tr('Cancel', 'Batal') : tr('+ Add Shoe', '+ Sepatu')}
              </button>
            </div>
            {addingShoe && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="shoe-add-row">
                  <input
                    type="text"
                    className="text-input"
                    value={newShoeName}
                    placeholder={tr('e.g. Pegasus 41', 'mis. Pegasus 41')}
                    maxLength={40}
                    onChange={(e) => setNewShoeName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleAddShoe();
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-compact"
                    style={{ width: 'auto' }}
                    onClick={handleAddShoe}
                  >
                    {tr('Save', 'Simpan')}
                  </button>
                </div>
                <div className="shoe-add-row" style={{ fontSize: 12 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1 }}>
                    <span className="setting-desc">{tr('Max km', 'Maks km')}</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      className="text-input"
                      min={100}
                      max={2000}
                      step={50}
                      value={newShoeMaxKm}
                      onChange={(e) => setNewShoeMaxKm(e.target.value)}
                    />
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1 }}>
                    <span className="setting-desc">{tr('Used km', 'Sudah dipakai')}</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      className="text-input"
                      min={0}
                      max={2000}
                      step={10}
                      value={newShoeInitialKm}
                      onChange={(e) => setNewShoeInitialKm(e.target.value)}
                    />
                  </label>
                </div>
              </div>
            )}
            {shoeSummaries.length === 0 && !addingShoe ? (
              <div className="setting-desc">
                {tr(
                  'Track shoe mileage (600 km life) privately on this device.',
                  'Pantau jarak pakai sepatu (target 600 km) secara lokal di HP ini.'
                )}
              </div>
            ) : (
              <div className="shoe-list">
                {shoeSummaries.map(({ shoe, totalKm, runCount, pct, status }) => (
                  <div
                    key={shoe.id}
                    className="shoe-row"
                    style={shoe.retired ? { opacity: 0.6 } : undefined}
                  >
                    <div className="shoe-row-top">
                      <strong>
                        {shoe.name}
                        {shoe.retired ? ` (${tr('Retired', 'Pensiun')})` : ''}
                      </strong>
                      <span className="shoe-row-meta">
                        <span>
                          {totalKm.toFixed(1)} / {shoe.maxKm} km · {runCount}×
                          {status === 'replace' ? ' ⚠' : ''}
                        </span>
                        <button
                          type="button"
                          className="setting-pill-btn"
                          onClick={() => handleToggleRetireShoe(shoe.id)}
                        >
                          {shoe.retired ? tr('Activate', 'Aktifkan') : tr('Retire', 'Pensiunkan')}
                        </button>
                        {confirmDeleteShoeId === shoe.id ? (
                          <>
                            <button
                              type="button"
                              className="setting-pill-btn"
                              onClick={() => handleRemoveShoe(shoe.id)}
                            >
                              {tr('Confirm', 'Hapus')}
                            </button>
                            <button
                              type="button"
                              className="setting-pill-btn"
                              onClick={() => setConfirmDeleteShoeId(null)}
                            >
                              {tr('Cancel', 'Batal')}
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="shoe-delete-btn"
                            aria-label={`Remove ${shoe.name}`}
                            onClick={() => setConfirmDeleteShoeId(shoe.id)}
                          >
                            <i className="ri-delete-bin-line" aria-hidden="true" />
                          </button>
                        )}
                      </span>
                    </div>
                    <div className="km-progress-bar">
                      <div
                        className="km-progress-fill"
                        style={{
                          width: `${pct}%`,
                          backgroundColor:
                            status === 'replace'
                              ? 'var(--color-semantic-danger)'
                              : status === 'warn'
                                ? 'var(--color-semantic-warning)'
                                : 'var(--color-accent-primary)',
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {activities.length > 0 && (
            <>
              <div className="dashboard-section tabular-nums">
                <div className="dashboard-section-header">
                  <span className="metric-label">{tr('WEEKLY MILEAGE (6 WEEKS)', 'JARAK MINGGUAN (6 MINGGU)')}</span>
                  <span className="tabular-nums">
                    {stats.totalRuns} {tr(stats.totalRuns === 1 ? 'run' : 'runs', 'sesi')} ·{' '}
                    {formatDistanceKm(stats.totalDistanceMeters)} km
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
                        <span className="weekly-bar-label">
                          <span>{b.label}</span>
                          {b.count > 0 && <span className="weekly-bar-count">{b.count}×</span>}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pr-grid tabular-nums">
                <button
                  type="button"
                  className="pr-cell"
                  disabled={!stats.prs.fastest1k}
                  onClick={() => openById(stats.prs.fastest1k?.activityId)}
                >
                  <div className="pr-cell-top">
                    <span>{tr('Best 1K', '1K Terbaik')}</span>
                  </div>
                  <strong className="pr-cell-val">{stats.prs.fastest1k?.valueLabel || '--'}</strong>
                  <span className="pr-cell-sub">
                    {stats.prs.fastest1k?.subLabel || tr('Run ≥ 1 km', 'Lari ≥ 1 km')}
                  </span>
                </button>

                <button
                  type="button"
                  className="pr-cell"
                  disabled={!stats.prs.fastest5k}
                  onClick={() => openById(stats.prs.fastest5k?.activityId)}
                >
                  <div className="pr-cell-top">
                    <span>{tr('Best 5K', '5K Terbaik')}</span>
                  </div>
                  <strong className="pr-cell-val">{stats.prs.fastest5k?.valueLabel || '--'}</strong>
                  <span className="pr-cell-sub">
                    {stats.prs.fastest5k?.subLabel || tr('Run ≥ 5 km', 'Lari ≥ 5 km')}
                  </span>
                </button>

                <button
                  type="button"
                  className="pr-cell"
                  disabled={!stats.prs.fastest10k}
                  onClick={() => openById(stats.prs.fastest10k?.activityId)}
                >
                  <div className="pr-cell-top">
                    <span>{tr('Best 10K', '10K Terbaik')}</span>
                  </div>
                  <strong className="pr-cell-val">
                    {stats.prs.fastest10k?.valueLabel || '--'}
                  </strong>
                  <span className="pr-cell-sub">
                    {stats.prs.fastest10k?.subLabel || tr('Run ≥ 10 km', 'Lari ≥ 10 km')}
                  </span>
                </button>

                <button
                  type="button"
                  className="pr-cell"
                  disabled={!stats.prs.longestRun}
                  onClick={() => openById(stats.prs.longestRun?.activityId)}
                >
                  <div className="pr-cell-top">
                    <span>{tr('Longest', 'Terjauh')}</span>
                  </div>
                  <strong className="pr-cell-val">
                    {stats.prs.longestRun?.valueLabel || '--'}
                  </strong>
                  <span className="pr-cell-sub">
                    {stats.prs.longestRun?.subLabel || tr('No runs yet', 'Belum ada lari')}
                  </span>
                </button>
              </div>
            </>
          )}

          {activeTab === 'stats' && activities.length === 0 && (
            <div className="empty-state">
              {tr('Complete a run to unlock weekly stats and personal records.', 'Selesaikan 1 sesi lari untuk melihat statistik mingguan dan rekor pribadi.')}
            </div>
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
                    {opt.id === 'all' ? tr('All', 'Semua') : opt.id === ACTIVITY_MODES.RUN ? tr('Run', 'Lari') : opt.id === ACTIVITY_MODES.WALK ? tr('Walk', 'Jalan') : opt.label}
                  </button>
                ))}
              </div>

              <div className="history-filter-row" role="group" aria-label={tr('Filter by feel', 'Filter kondisi')}>
                {([
                  ['all', tr('All Effort', 'Semua Kondisi')],
                  ['hard', tr('Hard', 'Berat')],
                  ['pain', tr('Discomfort', 'Nyeri')],
                ] as const).map(([id, label]) => (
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
                  <div key={act.id} className="history-row">
                    <div className="history-row-top">
                      <div>
                        <div className="history-row-title">
                          <span className="history-row-distance">{formatDistanceKm(act.distanceMeters)} KM</span>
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
          )}
        </div>
      </div>
    </div>
  );
}
