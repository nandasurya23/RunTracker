'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { ACTIVITY_MODES } from '@/engines/interval-guide';
import {
  WORKOUT_STATES,
  type EffortRating,
  type PhaseSummaryBucket,
  type SavedActivityRecord,
  type WorkoutManager,
  type WorkoutSnapshot,
} from '@/engines/workout-manager';
import { StaticRouteCanvas } from '@/components/RouteMapView';
import { RouteFullscreenModal } from '@/components/RouteFullscreenModal';
import { BrandLogo } from '@/components/BrandLogo';
import { PaceCurveChart } from '@/components/PaceCurveChart';
import { useI18n } from '@/lib/i18n';
import { SplitsTable, type SplitsTabMode } from '@/components/SplitsTable';
import { findBestLap } from '@/engines/structured-guide';
import { evaluateSplitPacingVerdict } from '@/engines/virtual-pacer';
import { loadShoes, type ShoeRecord } from '@/lib/shoe-tracker';
import {
  buildStravaCaption,
  downloadGpxFile,
  formatDateTime,
  formatDistanceKm,
  formatDuration,
  formatPaceShort,
  formatSpeedKmh,
  getEffortLabel,
  getModeLabel,
} from '@/lib/formatters';

const ShareStoryModal = dynamic(
  () => import('@/components/ShareStoryModal').then((m) => m.ShareStoryModal),
  { ssr: false }
);

interface ActivitySummaryModalProps {
  snap: WorkoutSnapshot;
  manager: WorkoutManager;
  detailActivity: SavedActivityRecord | null;
  onCloseDetail: () => void;
  onRequestDiscard: () => void;
  onRequestDeleteHistory: (activityId: string) => void;
}

function fmtPhaseSub(b: PhaseSummaryBucket | undefined): string {
  const dist = `${((b?.distanceMeters || 0) / 1000).toFixed(2)} km`;
  const pace =
    b && typeof b.paceSecPerKm === 'number' && Number.isFinite(b.paceSecPerKm)
      ? `${formatPaceShort(b.paceSecPerKm)}/km`
      : '--:--';
  return `${dist} • ${pace}`;
}

export function ActivitySummaryModal({
  snap,
  manager,
  detailActivity,
  onCloseDetail,
  onRequestDiscard,
  onRequestDeleteHistory,
}: ActivitySummaryModalProps) {
  const { tr } = useI18n();
  const isFinished = snap.state === WORKOUT_STATES.FINISHED;
  const showSummary = isFinished || Boolean(detailActivity);
  const [splitsTab, setSplitsTab] = useState<SplitsTabMode>('intervals');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [mapExpanded, setMapExpanded] = useState(false);
  const [gpxPrivacyTrim, setGpxPrivacyTrim] = useState(false);
  const [captionCopied, setCaptionCopied] = useState(false);
  const [shoes, setShoes] = useState<ShoeRecord[]>([]);

  useEffect(() => {
    if (showSummary) {
      setShoes(loadShoes());
      setCaptionCopied(false);
    }
  }, [showSummary]);

  const activeId = isFinished ? snap.sessionId || 'current' : detailActivity?.id || null;
  const activeMode = isFinished
    ? snap.activityMode
    : detailActivity?.activityMode || ACTIVITY_MODES.RUN;

  useEffect(() => {
    if (!showSummary) {
      setSaving(false);
      setSaveError(null);
      setShareOpen(false);
      setMapExpanded(false);
      return;
    }
    setSplitsTab(
      activeMode === ACTIVITY_MODES.RUN_WALK ||
        activeMode === ACTIVITY_MODES.INTERVAL ||
        activeMode === ACTIVITY_MODES.TEMPO
        ? 'intervals'
        : 'laps'
    );
    setSaveError(null);
  }, [showSummary, activeId, activeMode]);

  useEffect(() => {
    if ((!shareOpen && !mapExpanded) || typeof window === 'undefined') return;
    const onNestedEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (mapExpanded) setMapExpanded(false);
      else if (shareOpen) setShareOpen(false);
    };
    window.addEventListener('keydown', onNestedEscape, true);
    return () => window.removeEventListener('keydown', onNestedEscape, true);
  }, [shareOpen, mapExpanded]);

  if (!showSummary) {
    return null;
  }

  const isDaylight = Boolean(snap.uiPreferences?.daylightMode);
  const startedAtMs = isFinished ? snap.startedAtMs : detailActivity!.startedAtMs;
  const distanceMeters = isFinished ? snap.movingDistanceMeters : detailActivity!.distanceMeters;
  const averagePaceSecPerKm = isFinished
    ? snap.averagePaceSecPerKm
    : detailActivity!.averagePaceSecPerKm;
  const movingTimeMs = isFinished ? snap.movingTimeMs : detailActivity!.movingTimeMs;
  const elapsedTimeMs = isFinished ? snap.elapsedTimeMs : detailActivity!.elapsedTimeMs;
  const averageSpeedKmh = isFinished
    ? (snap.averageSpeedKmh ?? null)
    : (detailActivity!.averageSpeedKmh ??
      (distanceMeters >= 15 && movingTimeMs > 0
        ? (distanceMeters / (movingTimeMs / 1000)) * 3.6
        : null));
  const maxSpeedKmh = isFinished
    ? (snap.maxSpeedKmh ?? null)
    : (detailActivity!.maxSpeedKmh ?? null);
  const steps = isFinished
    ? snap.activityMode === ACTIVITY_MODES.WALK && snap.stepSensor?.sensorConfirmed
      ? snap.steps
      : null
    : detailActivity!.steps ?? null;
  const laps = isFinished ? snap.laps : detailActivity!.laps || [];
  const bestLap = findBestLap(laps);
  const elevationGainMeters = isFinished
    ? snap.elevationGainMeters
    : detailActivity!.elevationGainMeters ?? null;
  const intervalSplits = isFinished
    ? snap.intervalSplits || []
    : detailActivity!.intervalSplits || [];
  const phaseSummary = isFinished
    ? snap.phaseSummary || null
    : detailActivity!.phaseSummary || null;
  const effortRating: EffortRating = isFinished
    ? snap.effortRating
    : (detailActivity!.effortRating as EffortRating) ?? null;
  const selectedShoeId = isFinished ? (snap.shoeId ?? null) : (detailActivity!.shoeId ?? null);
  const activeShoes = shoes.filter((s) => !s.retired);
  const selectedShoeName = shoes.find((s) => s.id === selectedShoeId)?.name ?? null;
  const segments = isFinished ? snap.segments : detailActivity!.segments || [];

  const isRunWalk = activeMode === ACTIVITY_MODES.RUN_WALK;
  const hasStructuredSplits =
    isRunWalk || activeMode === ACTIVITY_MODES.INTERVAL || activeMode === ACTIVITY_MODES.TEMPO;
  const effectiveTab: SplitsTabMode = hasStructuredSplits ? splitsTab : 'laps';
  const readonlyEffort = getEffortLabel(effortRating);
  const totalRoutePoints = segments.reduce((acc, s) => acc + (s.points?.length || 0), 0);

  const handleSave = async () => {
    setSaving(true);
    setSaveError(null);
    const res = await manager.saveActivity();
    if (!res.ok) {
      setSaving(false);
      const errObj = res.error as { message?: string } | null | undefined;
      setSaveError(
        errObj?.message || 'Failed to save activity locally. Try again or export GPX.'
      );
    }
  };

  const handleExportGpx = () => {
    downloadGpxFile(
      {
        id: activeId || 'run',
        activityMode: activeMode,
        startedAtMs: startedAtMs || Date.now(),
        distanceMeters,
        segments,
      },
      gpxPrivacyTrim ? { trimPrivacyMeters: 200 } : undefined
    );
  };

  const handleCopyStravaCaption = () => {
    const caption = buildStravaCaption({
      activityMode: activeMode,
      distanceMeters,
      movingTimeMs,
      averagePaceSecPerKm,
      bestLapPaceSecPerKm: bestLap?.splitPaceSecPerKm ?? null,
      pacingVerdict: evaluateSplitPacingVerdict(laps),
      intervalCount: intervalSplits.length,
      effortRating,
      shoeName: selectedShoeName,
    });
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(caption).then(() => {
        setCaptionCopied(true);
        setTimeout(() => setCaptionCopied(false), 2500);
      });
    }
  };

  const handleExportBetaLog = () => {
    const json = manager.exportRawGpsTelemetryJson();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const stamp = new Date(startedAtMs || Date.now())
      .toISOString()
      .replace(/[:.]/g, '-')
      .slice(0, 19);
    const a = document.createElement('a');
    a.href = url;
    a.download = `paceline-beta-log-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const renderKey = `${isFinished ? 'finish' : 'history'}:${activeId}:${snap.routeVersion}:${snap.isOnline}:${isDaylight}`;

  return (
    <div
      className="full-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="summary-title"
    >
      <div className="modal-header modal-header-split">
        <div>
          <div className="summary-brand-row">
            <BrandLogo size={18} showWordmark />
          </div>
          <div className="summary-title-row">
            <h1 id="summary-title" className="sheet-title">
              {isFinished ? tr('Activity Summary', 'Ringkasan Latihan') : tr('Activity Details', 'Detail Aktivitas')}
            </h1>
            <span className="pill pill-mode" data-mode={activeMode}>
              {getModeLabel(activeMode)}
            </span>
          </div>
          <p className="sheet-subtitle">{formatDateTime(startedAtMs)}</p>
        </div>
        <div className="summary-header-actions">
          <button
            type="button"
            className="chip-btn"
            aria-label={tr('Copy Strava summary caption', 'Salin ringkasan untuk Strava')}
            title={tr('Copy Strava Caption', 'Salin Teks Strava')}
            onClick={handleCopyStravaCaption}
          >
            <i className={captionCopied ? 'ri-check-line' : 'ri-file-copy-line'} aria-hidden="true" />
            <span>{captionCopied ? tr('Copied', 'Disalin') : tr('Copy', 'Salin')}</span>
          </button>
          <button
            type="button"
            className="chip-btn"
            aria-label="Share activity as Story card image"
            title="Share Story Card / Sticker"
            onClick={() => setShareOpen(true)}
          >
            <i className="ri-share-forward-line" aria-hidden="true" />
            <span>Story</span>
          </button>
          <button
            type="button"
            className="chip-btn"
            aria-label="Export route as GPX file"
            disabled={totalRoutePoints === 0}
            title={
              totalRoutePoints === 0
                ? tr('No GPS points to export', 'Tidak ada titik GPS untuk diekspor')
                : gpxPrivacyTrim
                  ? tr('Export GPX (first & last 200m hidden)', 'Ekspor GPX (200m awal & akhir disembunyikan)')
                  : tr('Export GPX', 'Ekspor GPX')
            }
            onClick={handleExportGpx}
          >
            <i className="ri-download-2-line" aria-hidden="true" />
            <span>{gpxPrivacyTrim ? 'GPX*' : 'GPX'}</span>
          </button>
          {totalRoutePoints > 0 && distanceMeters >= 600 && (
            <button
              type="button"
              className="chip-btn"
              aria-pressed={gpxPrivacyTrim}
              aria-label={tr('Hide first and last 200m in GPX export', 'Samarkan 200m awal & akhir saat ekspor GPX')}
              title={tr('Privacy Zone: hide first & last 200m in GPX export', 'Zona Privasi: samarkan 200m awal & akhir di file GPX')}
              onClick={() => setGpxPrivacyTrim((prev) => !prev)}
            >
              <i
                className={gpxPrivacyTrim ? 'ri-shield-check-fill' : 'ri-shield-line'}
                aria-hidden="true"
              />
              <span>200m</span>
            </button>
          )}
          {isFinished && (
            <button
              type="button"
              className="chip-btn"
              aria-label="Download Beta GPS diagnostic log"
              title={tr('Download GPS Telemetry Log (Beta Feedback)', 'Unduh Log GPS (Laporan Beta)')}
              onClick={handleExportBetaLog}
            >
              <i className="ri-bug-line" aria-hidden="true" />
              <span>Log</span>
            </button>
          )}
        </div>
      </div>

      <div className="summary-scroll">
        <div
          className={`summary-map-box${totalRoutePoints > 0 ? ' summary-map-interactive' : ''}`}
          role={totalRoutePoints > 0 ? 'button' : undefined}
          tabIndex={totalRoutePoints > 0 ? 0 : undefined}
          aria-label={totalRoutePoints > 0 ? 'Expand route map for evaluation' : undefined}
          onClick={() => {
            if (totalRoutePoints > 0) setMapExpanded(true);
          }}
          onKeyDown={(e) => {
            if (totalRoutePoints > 0 && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              setMapExpanded(true);
            }
          }}
        >
          <StaticRouteCanvas
            segments={segments}
            isOnline={snap.isOnline}
            isDaylight={isDaylight}
            renderKey={renderKey}
          />
          <div className="summary-map-legend">
            <span>
              <span className="legend-dot legend-start" />
              Start
            </span>
            <span>
              <span className="legend-dot legend-finish" />
              Finish
            </span>
            <span className="summary-phase-legend" hidden={!isRunWalk}>
              <span className="legend-dot legend-run" />
              Run
              <span className="legend-dot legend-walk" />
              Walk
              <span className="legend-dot legend-cool" />
              Cool
            </span>
          </div>
          {totalRoutePoints > 0 && (
            <span className="summary-map-expand-pill" aria-hidden="true">
              <i className="ri-fullscreen-line" />
              <span>{tr('Expand', 'Perbesar')}</span>
            </span>
          )}
        </div>

        <div className="summary-hero-card">
          <span className="metric-label">{tr('TOTAL DISTANCE', 'TOTAL JARAK')}</span>
          <div className="hero-metric-row">
            <span className="metric-hero tabular-nums">{formatDistanceKm(distanceMeters)}</span>
            <span className="metric-unit-hero">KM</span>
          </div>
        </div>

        <div className="summary-stats-grid">
          <div className="metric-card">
            <span className="metric-label">{tr('AVG PACE', 'PACE RATA-RATA')}</span>
            <div className="metric-value-row">
              <span className="metric-secondary tabular-nums">{formatPaceShort(averagePaceSecPerKm)}</span>
              <span className="metric-unit">/km</span>
            </div>
          </div>
          <div className="metric-card">
            <span className="metric-label">{tr('MOVING', 'GERAK')}</span>
            <div className="metric-value-row">
              <span className="metric-secondary tabular-nums">{formatDuration(movingTimeMs)}</span>
            </div>
          </div>
          <div className="metric-card">
            <span className="metric-label">{tr('ELAPSED', 'TOTAL')}</span>
            <div className="metric-value-row">
              <span className="metric-secondary tabular-nums">{formatDuration(elapsedTimeMs)}</span>
            </div>
          </div>
          <div className="metric-card">
            <span className="metric-label">{tr('BEST KM', 'KM TERCEPAT')}</span>
            <div className="metric-value-row">
              <span className="metric-secondary tabular-nums">
                {bestLap ? formatPaceShort(bestLap.splitPaceSecPerKm) : '--:--'}
              </span>
              {bestLap && <span className="metric-unit">KM {bestLap.lapNumber}</span>}
            </div>
          </div>
          <div className="metric-card">
            <span className="metric-label">{tr('ELEV GAIN', 'ELEVASI NAIK')}</span>
            <div className="metric-value-row">
              <span className="metric-secondary tabular-nums">
                {typeof elevationGainMeters === 'number' ? `+${elevationGainMeters}` : '--'}
              </span>
              {typeof elevationGainMeters === 'number' && <span className="metric-unit">m</span>}
            </div>
          </div>
          <div className="metric-card">
            <span className="metric-label">{tr('AVG SPEED', 'KEC. RATA-RATA')}</span>
            <div className="metric-value-row">
              <span className="metric-secondary tabular-nums">{formatSpeedKmh(averageSpeedKmh)}</span>
              {averageSpeedKmh !== null && <span className="metric-unit">km/h</span>}
            </div>
          </div>
          {maxSpeedKmh !== null && (
            <div className="metric-card">
              <span className="metric-label">{tr('MAX SPEED', 'KEC. MAKS')}</span>
              <div className="metric-value-row">
                <span className="metric-secondary tabular-nums">{formatSpeedKmh(maxSpeedKmh)}</span>
                <span className="metric-unit">km/h</span>
              </div>
            </div>
          )}
        </div>

        <div className="walk-steps-card" hidden={activeMode !== ACTIVITY_MODES.WALK}>
          <div className="walk-steps-left">
            <span className="metric-label">
              <i className="ri-footprint-line" aria-hidden="true" /> {tr('TOTAL STEPS', 'TOTAL LANGKAH')}
            </span>
            <span className="walk-steps-status">
              {typeof steps === 'number' && Number.isFinite(steps)
                ? tr('Recorded via device motion sensor', 'Tercatat lewat sensor gerak HP')
                : tr('Motion sensor unavailable / not permitted', 'Sensor gerak tidak tersedia / tidak diizinkan')}
            </span>
          </div>
          <span className="metric-secondary tabular-nums">
            {typeof steps === 'number' && Number.isFinite(steps)
              ? steps.toLocaleString('en-US')
              : '--'}
          </span>
        </div>

        <div className="effort-section" hidden={!isFinished}>
          <h2 className="section-heading">
            {tr('HOW DID IT FEEL? (TALK TEST — OPTIONAL)', 'BAGAIMANA RASANYA? (TALK TEST — OPSIONAL)')}
          </h2>
          <div className="effort-grid">
            <button
              type="button"
              className="effort-chip"
              data-effort="easy"
              aria-pressed={effortRating === 'easy'}
              disabled={saving}
              onClick={() => manager.setEffortRating('easy')}
            >
              <strong>{tr('Easy', 'Santai')}</strong>
              <span>{tr('Full sentences', 'Bisa ngobrol lancar')}</span>
            </button>
            <button
              type="button"
              className="effort-chip"
              data-effort="moderate"
              aria-pressed={effortRating === 'moderate'}
              disabled={saving}
              onClick={() => manager.setEffortRating('moderate')}
            >
              <strong>{tr('Moderate', 'Sedang')}</strong>
              <span>{tr('Short phrases', 'Kalimat pendek')}</span>
            </button>
            <button
              type="button"
              className="effort-chip"
              data-effort="hard"
              aria-pressed={effortRating === 'hard'}
              disabled={saving}
              onClick={() => manager.setEffortRating('hard')}
            >
              <strong>{tr('Hard', 'Berat')}</strong>
              <span>{tr('Few words', 'Terengah-engah')}</span>
            </button>
          </div>
        </div>

        <div className="walk-steps-card" hidden={isFinished || !readonlyEffort}>
          <span className="metric-label">{tr('EFFORT (TALK TEST)', 'RASA USAHA (TALK TEST)')}</span>
          <span className="pill pill-mode">{readonlyEffort}</span>
        </div>

        {isFinished && activeShoes.length > 0 && (
          <div className="effort-section">
            <h2 className="section-heading">{tr('SHOE USED (OPTIONAL)', 'SEPATU YANG DIPAKAI (OPSIONAL)')}</h2>
            <div className="setting-pill-row">
              {activeShoes.map((sh) => (
                <button
                  key={sh.id}
                  type="button"
                  className="setting-pill-btn"
                  aria-pressed={selectedShoeId === sh.id}
                  disabled={saving}
                  onClick={() => manager.setShoeId(sh.id)}
                >
                  <i className="ri-footprint-line" aria-hidden="true" /> {sh.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {!isFinished && selectedShoeName && (
          <div className="walk-steps-card">
            <span className="metric-label">{tr('SHOE', 'SEPATU')}</span>
            <span className="pill pill-mode">{selectedShoeName}</span>
          </div>
        )}

        <div className="phase-breakdown-grid" hidden={!isRunWalk}>
          <div className="metric-card phase-stat-card phase-stat-run">
            <span className="phase-badge phase-badge-run">RUN</span>
            <strong className="phase-stat-main tabular-nums">
              {formatDuration(phaseSummary?.run?.durationMs || 0)}
            </strong>
            <span className="setting-desc tabular-nums">{fmtPhaseSub(phaseSummary?.run)}</span>
          </div>
          <div className="metric-card phase-stat-card phase-stat-walk">
            <span className="phase-badge phase-badge-walk">WALK</span>
            <strong className="phase-stat-main tabular-nums">
              {formatDuration(phaseSummary?.walk?.durationMs || 0)}
            </strong>
            <span className="setting-desc tabular-nums">{fmtPhaseSub(phaseSummary?.walk)}</span>
          </div>
          <div className="metric-card phase-stat-card phase-stat-cooldown">
            <span className="phase-badge phase-badge-cooldown">COOL DOWN</span>
            <strong className="phase-stat-main tabular-nums">
              {formatDuration(phaseSummary?.cooldown?.durationMs || 0)}
            </strong>
            <span className="setting-desc tabular-nums">
              {fmtPhaseSub(phaseSummary?.cooldown)}
            </span>
          </div>
        </div>

        <PaceCurveChart laps={laps} />

        <div className="splits-section">
          <div className="splits-header-bar">
            <h2 className="section-heading">
              {effectiveTab === 'intervals'
                ? tr('INTERVAL SPLITS', 'SPLIT INTERVAL')
                : tr('SPLIT SUMMARY (AUTO LAP 1 KM)', 'RINGKASAN SPLIT (AUTO LAP 1 KM)')}
            </h2>
            <div className="segmented-tabs" hidden={!hasStructuredSplits}>
              <button
                type="button"
                className="tab-chip"
                aria-pressed={effectiveTab === 'intervals'}
                onClick={() => setSplitsTab('intervals')}
              >
                {tr('Intervals', 'Interval')}
              </button>
              <button
                type="button"
                className="tab-chip"
                aria-pressed={effectiveTab === 'laps'}
                onClick={() => setSplitsTab('laps')}
              >
                {tr('1 KM Laps', 'Lap 1 KM')}
              </button>
            </div>
          </div>

          <SplitsTable
            mode={effectiveTab}
            laps={laps}
            intervalSplits={intervalSplits}
            totalDistanceMeters={distanceMeters}
            movingTimeMs={movingTimeMs}
          />
        </div>
      </div>

      <div className="sticky-modal-footer">
        <div className="warning-strip" hidden={!saveError}>
          {saveError}
        </div>
        <div className="modal-stack-actions" hidden={!isFinished}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving}
            onClick={() => void handleSave()}
          >
            <i className="ri-check-line" aria-hidden="true" />
            <span>{saving ? tr('SAVING...', 'MENYIMPAN...') : tr('SAVE ACTIVITY', 'SIMPAN AKTIVITAS')}</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost-danger"
            disabled={saving}
            onClick={onRequestDiscard}
          >
            <i className="ri-delete-bin-line" aria-hidden="true" />
            <span>{tr('Discard Activity', 'Buang Aktivitas')}</span>
          </button>
        </div>
        <div className="modal-stack-actions" hidden={isFinished}>
          <button type="button" className="btn btn-secondary" onClick={onCloseDetail}>
            {tr('Close', 'Tutup')}
          </button>
          <button
            type="button"
            className="btn btn-ghost-danger"
            onClick={() => detailActivity && onRequestDeleteHistory(detailActivity.id)}
          >
            <i className="ri-delete-bin-line" aria-hidden="true" />
            <span>{tr('Delete Activity', 'Hapus Aktivitas')}</span>
          </button>
        </div>
      </div>
      {shareOpen && (
        <ShareStoryModal
          open
          defaultTheme={isDaylight ? 'light' : 'dark'}
          data={{
            activityMode: activeMode,
            startedAtMs,
            distanceMeters,
            averagePaceSecPerKm,
            movingTimeMs,
            steps,
            effortRating,
            elevationGainMeters,
            bestLapPaceSecPerKm: bestLap?.splitPaceSecPerKm ?? null,
            laps, segments,
          }}
          onClose={() => setShareOpen(false)}
        />
      )}
      {mapExpanded && (
        <RouteFullscreenModal
          open
          onClose={() => setMapExpanded(false)}
          segments={segments}
          isOnline={snap.isOnline}
          isDaylight={isDaylight}
          distanceMeters={distanceMeters}
          averagePaceSecPerKm={averagePaceSecPerKm}
          movingTimeMs={movingTimeMs}
        />
      )}
    </div>
  );
}
