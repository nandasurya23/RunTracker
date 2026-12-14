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
import { PaceCurveChart } from '@/components/PaceCurveChart';
import { useI18n } from '@/lib/i18n';
import { SplitsTable, type SplitsTabMode } from '@/components/SplitsTable';
import { findBestLap } from '@/engines/structured-guide';
import { evaluateSplitPacingVerdict } from '@/engines/virtual-pacer';
import { computeActivityCoachingTakeaway } from '@/lib/activity-analytics';
import { loadShoes, type ShoeRecord } from '@/lib/shoe-tracker';
import {
  buildStravaCaption,
  downloadGpxFile,
  downloadTcxFile,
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
  const [editedEffort, setEditedEffort] = useState<EffortRating | undefined>(undefined);
  const [editedBodyFeel, setEditedBodyFeel] = useState<
    'fresh' | 'sore' | 'pain' | null | undefined
  >(undefined);
  const [editedShoeId, setEditedShoeId] = useState<string | null | undefined>(undefined);
  const [noteDraft, setNoteDraft] = useState<string>('');
  const [noteSavedHint, setNoteSavedHint] = useState<boolean>(false);

  useEffect(() => {
    if (showSummary) {
      setSaving(false);
      setSaveError(null);
      setShoes(loadShoes());
      setCaptionCopied(false);
      setEditedEffort(undefined);
      setEditedBodyFeel(undefined);
      setEditedShoeId(undefined);
      setNoteDraft(isFinished ? (snap.notes ?? '') : (detailActivity?.notes ?? ''));
      setNoteSavedHint(false);
    }
  }, [showSummary, isFinished, detailActivity?.id]);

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
    : editedEffort !== undefined
      ? editedEffort
      : ((detailActivity!.effortRating as EffortRating) ?? null);
  const bodyFeel = isFinished
    ? (snap.bodyFeel ?? null)
    : editedBodyFeel !== undefined
      ? editedBodyFeel
      : (detailActivity!.bodyFeel ?? null);
  const runContext = isFinished
    ? (snap.runContext ?? 'normal')
    : (detailActivity!.runContext ?? 'normal');
  const selectedShoeId = isFinished
    ? (snap.shoeId ?? null)
    : editedShoeId !== undefined
      ? editedShoeId
      : (detailActivity!.shoeId ?? null);
  const activeShoes = shoes.filter((s) => !s.retired);
  const selectedShoeName = shoes.find((s) => s.id === selectedShoeId)?.name ?? null;
  const coachTakeaway = computeActivityCoachingTakeaway({
    activityMode: activeMode,
    distanceMeters,
    movingTimeMs,
    laps,
    intervalSplits,
    phaseSummary: phaseSummary as Record<
      string,
      { durationMs?: number; distanceMeters?: number; count?: number }
    > | null,
    elevationGainMeters,
    effortRating,
    bodyFeel,
    runContext,
  });

  const handleSelectEffort = (rating: EffortRating) => {
    if (isFinished) {
      manager.setEffortRating(rating);
      return;
    }
    if (!detailActivity?.id) return;
    const next: EffortRating = effortRating === rating ? null : rating;
    setEditedEffort(next);
    void manager.updateSavedActivityMetadata(detailActivity.id, { effortRating: next });
  };

  const handleSelectBodyFeel = (rating: 'fresh' | 'sore' | 'pain') => {
    if (isFinished) {
      manager.setBodyFeel(rating);
      return;
    }
    if (!detailActivity?.id) return;
    const next = bodyFeel === rating ? null : rating;
    setEditedBodyFeel(next);
    void manager.updateSavedActivityMetadata(detailActivity.id, { bodyFeel: next });
  };

  const handleSelectShoe = (shoeId: string) => {
    if (isFinished) {
      manager.setShoeId(shoeId);
      return;
    }
    if (!detailActivity?.id) return;
    const next = selectedShoeId === shoeId ? null : shoeId;
    setEditedShoeId(next);
    void manager.updateSavedActivityMetadata(detailActivity.id, { shoeId: next });
  };

  const handleNoteChange = (val: string) => {
    setNoteDraft(val);
    setNoteSavedHint(false);
    if (isFinished) {
      manager.setNotes(val);
    }
  };

  const handleSaveDetailNote = () => {
    if (isFinished || !detailActivity?.id) return;
    void manager.updateSavedActivityMetadata(detailActivity.id, { notes: noteDraft }).then((ok) => {
      if (ok) {
        setNoteSavedHint(true);
        setTimeout(() => setNoteSavedHint(false), 2000);
      }
    });
  };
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
    } else {
      setSaving(false);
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

  const handleExportTcx = () => {
    downloadTcxFile(
      {
        id: activeId || 'run',
        activityMode: activeMode,
        startedAtMs: startedAtMs || Date.now(),
        movingTimeMs,
        elapsedTimeMs,
        distanceMeters,
        laps,
        intervalSplits,
        notes: isFinished ? (snap.notes ?? null) : (detailActivity?.notes ?? null),
        segments,
      },
      gpxPrivacyTrim ? { trimPrivacyMeters: 200 } : undefined
    );
  };

  const handleCopyStravaCaption = () => {
    const baseCaption = buildStravaCaption({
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
    const cleanNote = noteDraft.trim();
    const caption = cleanNote ? `${cleanNote}\n\n${baseCaption}` : baseCaption;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard
        .writeText(caption)
        .then(() => {
          setCaptionCopied(true);
          setTimeout(() => setCaptionCopied(false), 2500);
        })
        .catch(() => {});
    }
  };

  const renderKey = `${isFinished ? 'finish' : 'history'}:${activeId}:${snap.routeVersion}:${snap.isOnline}:${isDaylight}`;

  return (
    <div
      className="full-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="summary-title"
    >
      <div className="full-modal-inner">
        <div className="modal-header modal-header-stack">
          <div className="modal-header-top">
            <div>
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
            {!isFinished && (
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                aria-label={tr('Close', 'Tutup')}
                onClick={onCloseDetail}
              >
                <i className="ri-close-line" aria-hidden="true" />
              </button>
            )}
          </div>
          <div className="summary-header-actions">
            <button
              type="button"
              className="chip-btn chip-btn-sm"
              aria-label={tr('Copy Strava summary caption', 'Salin ringkasan untuk Strava')}
              title={tr('Copy Strava Caption', 'Salin Teks Strava')}
              onClick={handleCopyStravaCaption}
            >
              <i className={captionCopied ? 'ri-check-line' : 'ri-file-copy-line'} aria-hidden="true" />
              <span>{captionCopied ? tr('Copied', 'Disalin') : tr('Copy', 'Salin')}</span>
            </button>
            <button
              type="button"
              className="chip-btn chip-btn-sm"
              aria-label="Share activity as Story card image"
              title="Share Story Card / Sticker"
              onClick={() => setShareOpen(true)}
            >
              <i className="ri-share-forward-line" aria-hidden="true" />
              <span>Story</span>
            </button>
            <button
              type="button"
              className="chip-btn chip-btn-sm"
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
            <button
              type="button"
              className="chip-btn chip-btn-sm"
              aria-label="Export workout with splits as TCX file"
              disabled={movingTimeMs <= 0 && totalRoutePoints === 0}
              title={
                gpxPrivacyTrim
                  ? tr('Export TCX with Splits (200m privacy trim)', 'Ekspor TCX + Splits (privasi 200m)')
                  : tr('Export TCX with Lap & Interval Splits (Strava/Garmin)', 'Ekspor TCX dengan Lap & Interval Splits (Strava/Garmin)')
              }
              onClick={handleExportTcx}
            >
              <i className="ri-file-list-3-line" aria-hidden="true" />
              <span>{gpxPrivacyTrim ? 'TCX*' : 'TCX'}</span>
            </button>
            {totalRoutePoints > 0 && distanceMeters >= 600 && (
              <button
                type="button"
                className="chip-btn chip-btn-sm"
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
          </div>
        </div>

      <div className="summary-scroll">
        {totalRoutePoints > 0 && (
          <div
            className="summary-map-box summary-map-interactive"
            role="button"
            tabIndex={0}
            aria-label="Expand route map for evaluation"
            onClick={() => setMapExpanded(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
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
                {tr('Start', 'Mulai')}
              </span>
              <span>
                <span className="legend-dot legend-finish" />
                {tr('Finish', 'Finis')}
              </span>
              <span className="summary-phase-legend" hidden={!isRunWalk}>
                <span className="legend-dot legend-run" />
                {tr('Run', 'Lari')}
                <span className="legend-dot legend-walk" />
                {tr('Walk', 'Jalan')}
                <span className="legend-dot legend-cool" />
                {tr('Cool', 'Pendinginan')}
              </span>
            </div>
            <span className="summary-map-expand-pill" aria-hidden="true">
              <i className="ri-fullscreen-line" />
              <span>{tr('Expand', 'Perbesar')}</span>
            </span>
          </div>
        )}

        <div className="summary-hero-block">
          {totalRoutePoints === 0 && distanceMeters < 10 && movingTimeMs > 0 ? (
            <>
              <span className="metric-label">
                {tr('CO-PILOT SESSION · MOVING TIME', 'SESI CO-PILOT · WAKTU GERAK')}
              </span>
              <div className="hero-metric-row">
                <span className="metric-hero tabular-nums">{formatDuration(movingTimeMs)}</span>
              </div>
            </>
          ) : (
            <>
              <span className="metric-label">{tr('TOTAL DISTANCE', 'TOTAL JARAK')}</span>
              <div className="hero-metric-row">
                <span className="metric-hero tabular-nums">{formatDistanceKm(distanceMeters)}</span>
                <span className="metric-unit-hero">KM</span>
              </div>
            </>
          )}
        </div>

        <div className="summary-stats-grid">
          <div className="summary-stat-item">
            <span className="metric-label">{tr('AVG PACE', 'PACE RATA-RATA')}</span>
            <div className="metric-value-row">
              <span className="summary-stat-val tabular-nums">{formatPaceShort(averagePaceSecPerKm)}</span>
              <span className="metric-unit">/km</span>
            </div>
          </div>
          <div className="summary-stat-item">
            <span className="metric-label">{tr('MOVING', 'GERAK')}</span>
            <div className="metric-value-row">
              <span className="summary-stat-val tabular-nums">{formatDuration(movingTimeMs)}</span>
            </div>
          </div>
          <div className="summary-stat-item">
            <span className="metric-label">{tr('ELAPSED', 'TOTAL')}</span>
            <div className="metric-value-row">
              <span className="summary-stat-val tabular-nums">{formatDuration(elapsedTimeMs)}</span>
            </div>
          </div>
          <div className="summary-stat-item">
            <span className="metric-label">{tr('BEST KM', 'KM TERCEPAT')}</span>
            <div className="metric-value-row">
              <span className="summary-stat-val tabular-nums">
                {bestLap ? formatPaceShort(bestLap.splitPaceSecPerKm) : '--:--'}
              </span>
              {bestLap && <span className="metric-unit">KM {bestLap.lapNumber}</span>}
            </div>
          </div>
          <div className="summary-stat-item">
            <span className="metric-label">{tr('ELEV GAIN', 'ELEVASI NAIK')}</span>
            <div className="metric-value-row">
              <span className="summary-stat-val tabular-nums">
                {typeof elevationGainMeters === 'number' ? `+${elevationGainMeters}` : '--'}
              </span>
              {typeof elevationGainMeters === 'number' && <span className="metric-unit">m</span>}
            </div>
          </div>
          <div className="summary-stat-item">
            <span className="metric-label">{tr('AVG SPEED', 'KEC. RATA-RATA')}</span>
            <div className="metric-value-row">
              <span className="summary-stat-val tabular-nums">{formatSpeedKmh(averageSpeedKmh)}</span>
              {averageSpeedKmh !== null && <span className="metric-unit">km/h</span>}
            </div>
          </div>
          {maxSpeedKmh !== null && (
            <div className="summary-stat-item">
              <span className="metric-label">{tr('MAX SPEED', 'KEC. MAKS')}</span>
              <div className="metric-value-row">
                <span className="summary-stat-val tabular-nums">{formatSpeedKmh(maxSpeedKmh)}</span>
                <span className="metric-unit">km/h</span>
              </div>
            </div>
          )}
        </div>

        <div className="walk-steps-row" hidden={activeMode !== ACTIVITY_MODES.WALK}>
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

        {isFinished && snap.workoutGoalStatus && (
          <div className="walk-steps-row">
            <div className="walk-steps-left">
              <span className="metric-label">
                <i className="ri-flag-2-line" aria-hidden="true" />{' '}
                {tr('SESSION GOAL', 'TARGET SESI')}
              </span>
              <span className="walk-steps-status tabular-nums">
                {snap.workoutGoalStatus.goalReached
                  ? tr(
                      `${snap.workoutGoalStatus.label} goal reached (${Math.round(snap.workoutGoalStatus.progressPct)}%).`,
                      `Target ${snap.workoutGoalStatus.label} tercapai (${Math.round(snap.workoutGoalStatus.progressPct)}%).`
                    )
                  : tr(
                      `${snap.workoutGoalStatus.label} target · ${Math.round(snap.workoutGoalStatus.progressPct)}% completed.`,
                      `Target ${snap.workoutGoalStatus.label} · ${Math.round(snap.workoutGoalStatus.progressPct)}% tercapai.`
                    )}
              </span>
            </div>
          </div>
        )}

        {coachTakeaway && (
          <div className={`coach-takeaway-strip${coachTakeaway.tone === 'caution' ? ' tone-caution' : ''}`}>
            <i
              className={
                coachTakeaway.tone === 'caution' ? 'ri-error-warning-line' : 'ri-chat-check-line'
              }
              aria-hidden="true"
            />
            <div className="walk-steps-left">
              <span className="metric-label">{tr('COACH TAKEAWAY', 'CATATAN COACH')}</span>
              <span className="walk-steps-status">{tr(coachTakeaway.en, coachTakeaway.id)}</span>
            </div>
          </div>
        )}

        <div className="effort-section">
          <h2 className="section-heading">
            {tr('EFFORT (TALK TEST)', 'RASA USAHA (TALK TEST)')}
          </h2>
          <div className="effort-grid">
            <button
              type="button"
              className="effort-chip"
              data-effort="easy"
              aria-pressed={effortRating === 'easy'}
              disabled={saving}
              onClick={() => handleSelectEffort('easy')}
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
              onClick={() => handleSelectEffort('moderate')}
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
              onClick={() => handleSelectEffort('hard')}
            >
              <strong>{tr('Hard', 'Berat')}</strong>
              <span>{tr('Few words', 'Terengah-engah')}</span>
            </button>
          </div>
        </div>

        <div className="effort-section">
          <h2 className="section-heading">
            {tr('BODY FEEL', 'KONDISI TUBUH')}
          </h2>
          <div className="effort-grid">
            <button
              type="button"
              className="effort-chip"
              data-effort="easy"
              aria-pressed={bodyFeel === 'fresh'}
              disabled={saving}
              onClick={() => handleSelectBodyFeel('fresh')}
            >
              <strong>{tr('Fresh', 'Segar')}</strong>
              <span>{tr('Legs felt normal', 'Kaki terasa normal')}</span>
            </button>
            <button
              type="button"
              className="effort-chip"
              data-effort="moderate"
              aria-pressed={bodyFeel === 'sore'}
              disabled={saving}
              onClick={() => handleSelectBodyFeel('sore')}
            >
              <strong>{tr('Tight / Sore', 'Pegal / Kaku')}</strong>
              <span>{tr('Mild muscle fatigue', 'Lelah otot ringan')}</span>
            </button>
            <button
              type="button"
              className="effort-chip"
              data-effort="hard"
              aria-pressed={bodyFeel === 'pain'}
              disabled={saving}
              onClick={() => handleSelectBodyFeel('pain')}
            >
              <strong>{tr('Pain / Discomfort', 'Nyeri')}</strong>
              <span>{tr('Flag for rest', 'Tandai untuk istirahat')}</span>
            </button>
          </div>
        </div>

        <div className="effort-section">
          <h2 className="section-heading">{tr('NOTE', 'CATATAN')}</h2>
          <div className="shoe-add-row">
            <input
              type="text"
              className="text-input"
              value={noteDraft}
              maxLength={140}
              disabled={saving}
              placeholder={tr('e.g. Morning easy loop, felt smooth', 'mis. Lari pagi santai, napas lega')}
              onChange={(e) => handleNoteChange(e.target.value)}
              onBlur={handleSaveDetailNote}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !isFinished) handleSaveDetailNote();
              }}
            />
            {!isFinished && (
              <button
                type="button"
                className="btn btn-secondary btn-compact"
                style={{ width: 'auto' }}
                onClick={handleSaveDetailNote}
              >
                {noteSavedHint ? tr('Saved', 'Tersimpan') : tr('Save', 'Simpan')}
              </button>
            )}
          </div>
        </div>

        {activeShoes.length > 0 && (
          <div className="effort-section">
            <h2 className="section-heading">{tr('SHOE', 'SEPATU')}</h2>
            <div className="setting-pill-row">
              {activeShoes.map((sh) => (
                <button
                  key={sh.id}
                  type="button"
                  className="setting-pill-btn"
                  aria-pressed={selectedShoeId === sh.id}
                  disabled={saving}
                  onClick={() => handleSelectShoe(sh.id)}
                >
                  <i className="ri-footprint-line" aria-hidden="true" /> {sh.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {activeShoes.length === 0 && !isFinished && selectedShoeName && (
          <div className="walk-steps-row">
            <span className="metric-label">{tr('SHOE', 'SEPATU')}</span>
            <span className="pill pill-mode">{selectedShoeName}</span>
          </div>
        )}

        <div className="phase-breakdown-grid" hidden={!isRunWalk}>
          <div className="phase-stat-item">
            <span className="phase-badge phase-badge-run">RUN</span>
            <strong className="phase-stat-main tabular-nums">
              {formatDuration(phaseSummary?.run?.durationMs || 0)}
            </strong>
            <span className="setting-desc tabular-nums">{fmtPhaseSub(phaseSummary?.run)}</span>
          </div>
          <div className="phase-stat-item">
            <span className="phase-badge phase-badge-walk">WALK</span>
            <strong className="phase-stat-main tabular-nums">
              {formatDuration(phaseSummary?.walk?.durationMs || 0)}
            </strong>
            <span className="setting-desc tabular-nums">{fmtPhaseSub(phaseSummary?.walk)}</span>
          </div>
          <div className="phase-stat-item">
            <span className="phase-badge phase-badge-cooldown">COOL DOWN</span>
            <strong className="phase-stat-main tabular-nums">
              {formatDuration(phaseSummary?.cooldown?.durationMs || 0)}
            </strong>
            <span className="setting-desc tabular-nums">
              {fmtPhaseSub(phaseSummary?.cooldown)}
            </span>
          </div>
        </div>

        {(activeMode === ACTIVITY_MODES.INTERVAL || activeMode === ACTIVITY_MODES.TEMPO) &&
          intervalSplits.length > 0 && (() => {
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
                    {activeMode === ACTIVITY_MODES.TEMPO ? 'TEMPO' : 'WORK'}
                  </span>
                  <strong className="phase-stat-main tabular-nums">
                    {formatDuration(mainStat.durationMs)}
                  </strong>
                  <span className="setting-desc tabular-nums">{fmtPhaseSub(mainStat)}</span>
                </div>
                <div className="phase-stat-item">
                  <span className="phase-badge phase-badge-walk">
                    {activeMode === ACTIVITY_MODES.TEMPO ? 'WARM UP' : 'RECOVERY'}
                  </span>
                  <strong className="phase-stat-main tabular-nums">
                    {formatDuration(recStat.durationMs)}
                  </strong>
                  <span className="setting-desc tabular-nums">{fmtPhaseSub(recStat)}</span>
                </div>
                <div className="phase-stat-item">
                  <span className="phase-badge phase-badge-cooldown">COOL DOWN</span>
                  <strong className="phase-stat-main tabular-nums">
                    {formatDuration(cdStat.durationMs)}
                  </strong>
                  <span className="setting-desc tabular-nums">{fmtPhaseSub(cdStat)}</span>
                </div>
              </div>
            );
          })()}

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
