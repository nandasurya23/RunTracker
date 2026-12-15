'use client';

import { memo, useMemo, useState } from 'react';
import type { SavedActivityRecord } from '@/engines/workout-manager';
import {
  computePersonalMilestones,
  computeProgressRecap,
  computeRecoveryInsight,
  computeTrainingStats,
} from '@/lib/activity-analytics';
import {
  computeShoeMileage,
  createShoeRecord,
  saveShoes,
  type ShoeRecord,
} from '@/lib/shoe-tracker';
import { useI18n } from '@/lib/i18n';
import { formatDistanceKm, formatPaceShort } from '@/lib/formatters';

interface TrainingStatsTabProps {
  activities: ReadonlyArray<SavedActivityRecord>;
  shoes: ShoeRecord[];
  onShoesChange: (next: ShoeRecord[]) => void;
  onSelectActivity: (activity: SavedActivityRecord) => void;
}

export const TrainingStatsTab = memo(function TrainingStatsTab({
  activities,
  shoes,
  onShoesChange,
  onSelectActivity,
}: TrainingStatsTabProps) {
  const { tr } = useI18n();
  const [newShoeName, setNewShoeName] = useState('');
  const [newShoeMaxKm, setNewShoeMaxKm] = useState('600');
  const [newShoeInitialKm, setNewShoeInitialKm] = useState('0');
  const [addingShoe, setAddingShoe] = useState(false);
  const [confirmDeleteShoeId, setConfirmDeleteShoeId] = useState<string | null>(null);

  const stats = useMemo(() => computeTrainingStats(activities), [activities]);
  const recovery = useMemo(() => computeRecoveryInsight(activities), [activities]);
  const recap = useMemo(() => computeProgressRecap(activities), [activities]);
  const milestones = useMemo(() => computePersonalMilestones(activities), [activities]);
  const shoeSummaries = useMemo(() => computeShoeMileage(shoes, activities), [shoes, activities]);

  const maxWeekMeters = Math.max(
    1000,
    ...stats.weeklyBuckets.map((b) => b.distanceMeters)
  );

  const handleAddShoe = () => {
    const maxKm = Number(newShoeMaxKm) || 600;
    const initialKm = Number(newShoeInitialKm) || 0;
    const created = createShoeRecord(newShoeName, maxKm, initialKm);
    if (!created) return;
    const next = [...shoes, created];
    onShoesChange(next);
    saveShoes(next);
    setNewShoeName('');
    setNewShoeMaxKm('600');
    setNewShoeInitialKm('0');
    setAddingShoe(false);
  };

  const handleToggleRetireShoe = (id: string) => {
    const next = shoes.map((s) => (s.id === id ? { ...s, retired: !s.retired } : s));
    onShoesChange(next);
    saveShoes(next);
  };

  const handleRemoveShoe = (id: string) => {
    const next = shoes.filter((s) => s.id !== id);
    onShoesChange(next);
    saveShoes(next);
    setConfirmDeleteShoeId(null);
  };

  const openById = (id: string | undefined) => {
    if (!id) return;
    const found = activities.find((a) => a.id === id);
    if (found) onSelectActivity(found);
  };

  return (
    <>
      {activities.length > 0 && (
        <>
          <div className="dashboard-kpi-strip tabular-nums">
            <div className="dashboard-kpi-item">
              <span className="metric-label">{tr('THIS WEEK', 'MINGGU INI')}</span>
              <span className="dashboard-kpi-val accent">
                {formatDistanceKm(stats.thisWeekDistanceMeters)} km
              </span>
              <span className="setting-desc">
                {stats.thisWeekCount}{' '}
                {tr(stats.thisWeekCount === 1 ? 'session' : 'sessions', 'sesi')}
              </span>
            </div>
            <div className="dashboard-kpi-item">
              <span className="metric-label">{tr('STREAK', 'RUTIN')}</span>
              <span className="dashboard-kpi-val">
                {stats.weeklyStreak} {tr(stats.weeklyStreak === 1 ? 'wk' : 'wks', 'mgg')}
              </span>
              <span className="setting-desc">{tr('active weeks', 'minggu aktif')}</span>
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
              <span className="recovery-insight-note" style={{ display: 'block', marginTop: 4, opacity: 0.78 }}>
                {tr(
                  'General estimate from your logged effort & mileage — not medical advice.',
                  'Estimasi umum dari catatan usaha & jarakmu — bukan saran medis.'
                )}
              </span>
            </div>
          )}
        </>
      )}

      <div className="dashboard-section tabular-nums">
        <div className="dashboard-section-header">
          <span className="metric-label">{tr('SHOE ROTATION', 'ROTASI SEPATU')}</span>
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

      {activities.length > 0 ? (
        <>
          <div className="dashboard-section tabular-nums">
            <div className="dashboard-section-header">
              <span className="metric-label">
                {tr('WEEKLY MILEAGE (6 WEEKS)', 'JARAK MINGGUAN (6 MINGGU)')}
              </span>
              <span className="tabular-nums">
                {stats.totalRuns} {tr(stats.totalRuns === 1 ? 'run' : 'runs', 'sesi')} ·{' '}
                {formatDistanceKm(stats.totalDistanceMeters)} km
              </span>
            </div>
            <div className="weekly-bars-grid" aria-label={tr('Weekly mileage bar chart', 'Grafik batang jarak mingguan')}>
              {stats.weeklyBuckets.map((b) => {
                const pct =
                  b.distanceMeters > 0
                    ? Math.max(8, Math.round((b.distanceMeters / maxWeekMeters) * 100))
                    : 0;
                const kmText =
                  b.distanceMeters > 0 ? `${(b.distanceMeters / 1000).toFixed(1)}k` : '';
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
                      <span>{b.isCurrentWeek ? tr('Now', 'Kini') : b.label}</span>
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
              <strong className="pr-cell-val">{stats.prs.fastest10k?.valueLabel || '--'}</strong>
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
              <strong className="pr-cell-val">{stats.prs.longestRun?.valueLabel || '--'}</strong>
              <span className="pr-cell-sub">
                {stats.prs.longestRun?.subLabel || tr('No runs yet', 'Belum ada lari')}
              </span>
            </button>
          </div>

          <div className="dashboard-section tabular-nums">
            <div className="dashboard-section-header">
              <span className="metric-label">{tr('MONTHLY RECAP & EFFICIENCY', 'REKAP BULANAN & EFISIENSI')}</span>
              <span>
                {recap.thisMonthRuns} {tr(recap.thisMonthRuns === 1 ? 'run' : 'runs', 'sesi')}
                {recap.monthDeltaPct !== null
                  ? ` · ${recap.monthDeltaPct >= 0 ? '+' : ''}${recap.monthDeltaPct}% ${tr('vs last mo', 'vs bln lalu')}`
                  : ''}
              </span>
            </div>
            <div className="setting-desc" style={{ marginBottom: 6 }}>
              {tr(
                `This month: ${formatDistanceKm(recap.thisMonthDistanceMeters)} km (Easy ${recap.easyCount} · Mod ${recap.moderateCount} · Hard ${recap.hardCount})`,
                `Bulan ini: ${formatDistanceKm(recap.thisMonthDistanceMeters)} km (Santai ${recap.easyCount} · Sedang ${recap.moderateCount} · Berat ${recap.hardCount})`
              )}
            </div>
            {recap.aerobicEfficiency ? (
              <div className="recovery-insight-block tone-good" style={{ marginTop: 4 }}>
                <div className="recovery-insight-top">
                  <i className="ri-line-chart-line" aria-hidden="true" />
                  <strong>
                    {tr('Aerobic Efficiency (90d Easy Pace)', 'Efisiensi Aerobik (Pace Santai 90h)')}
                  </strong>
                </div>
                <p className="recovery-insight-desc">
                  {recap.aerobicEfficiency.deltaSecPerKm <= -3
                    ? tr(
                        `Easy pace improved ${Math.abs(recap.aerobicEfficiency.deltaSecPerKm)}s/km (${formatPaceShort(recap.aerobicEfficiency.earlierAvgPaceSec)} → ${formatPaceShort(recap.aerobicEfficiency.recentAvgPaceSec)}/km) across ${recap.aerobicEfficiency.sampleCount} Easy runs.`,
                        `Pace Santai membaik ${Math.abs(recap.aerobicEfficiency.deltaSecPerKm)} dtk/km (${formatPaceShort(recap.aerobicEfficiency.earlierAvgPaceSec)} → ${formatPaceShort(recap.aerobicEfficiency.recentAvgPaceSec)}/km) dari ${recap.aerobicEfficiency.sampleCount} lari Santai.`
                      )
                    : tr(
                        `Easy pace steady (${formatPaceShort(recap.aerobicEfficiency.earlierAvgPaceSec)} → ${formatPaceShort(recap.aerobicEfficiency.recentAvgPaceSec)}/km) across ${recap.aerobicEfficiency.sampleCount} Easy runs.`,
                        `Pace Santai stabil (${formatPaceShort(recap.aerobicEfficiency.earlierAvgPaceSec)} → ${formatPaceShort(recap.aerobicEfficiency.recentAvgPaceSec)}/km) dari ${recap.aerobicEfficiency.sampleCount} lari Santai.`
                      )}
                </p>
              </div>
            ) : (
              <div className="setting-desc">
                {tr(
                  'Log 4+ Easy runs (≥ 1.5 km) to unlock your 90-day Aerobic Efficiency trend.',
                  'Catat 4+ lari Santai (≥ 1,5 km) untuk melihat tren Efisiensi Aerobik 90 hari.'
                )}
              </div>
            )}
          </div>

          <div className="dashboard-section tabular-nums">
            <div className="dashboard-section-header">
              <span className="metric-label">{tr('PERSONAL MILESTONES', 'PENCAPAIAN PRIBADI')}</span>
              <span>
                {milestones.monthlyActiveDays}{' '}
                {tr(milestones.monthlyActiveDays === 1 ? 'active day (mo)' : 'active days (mo)', 'hari aktif (bln ini)')}
              </span>
            </div>
            <div className="setting-desc" style={{ marginBottom: 6 }}>
              {tr(
                `Longest continuous run: ${milestones.longestContinuousRunMin} min · Total runs: ${milestones.totalRunSessions}`,
                `Lari nonstop terlama: ${milestones.longestContinuousRunMin} mnt · Total sesi lari: ${milestones.totalRunSessions}`
              )}
            </div>
            {milestones.badges.length > 0 && (
              <div className="setting-pill-row">
                {milestones.badges.map((b) => (
                  <span key={b.id} className="verdict-pill verdict-good">
                    {tr(b.labelEn, b.labelId)}
                  </span>
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="empty-state">
          {tr(
            'Complete a run to unlock weekly stats and personal records.',
            'Selesaikan 1 sesi lari untuk melihat statistik mingguan dan rekor pribadi.'
          )}
        </div>
      )}
    </>
  );
});
