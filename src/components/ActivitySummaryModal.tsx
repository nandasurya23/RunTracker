'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { ACTIVITY_MODES } from '@/engines/interval-guide';
import {
  WORKOUT_STATES,
  type EffortRating,
  type SavedActivityRecord,
  type WorkoutManager,
  type WorkoutSnapshot,
} from '@/engines/workout-manager';
import { RouteFullscreenModal } from '@/components/RouteFullscreenModal';
import {
  ActivityExportBar,
  ActivitySummaryFooter,
} from '@/components/summary/ActivityExportBar';
import { ActivityFeedbackEditor } from '@/components/summary/ActivityFeedbackEditor';
import { ActivityMetricsOverview } from '@/components/summary/ActivityMetricsOverview';
import { ActivityPhaseBreakdown } from '@/components/summary/ActivityPhaseBreakdown';
import {
  ActivityRoutePreview,
  ActivitySplitsSection,
} from '@/components/summary/ActivityRoutePreview';
import { useI18n } from '@/lib/i18n';
import type { SplitsTabMode } from '@/components/SplitsTable';
import { findBestLap } from '@/engines/structured-guide';
import { evaluateSplitPacingVerdict } from '@/engines/virtual-pacer';
import {
  computeActivityCoachingTakeaway,
  computeActivityComparison30d,
  detectActivityAchievementBadge,
} from '@/lib/activity-analytics';
import { loadShoes, type ShoeRecord } from '@/lib/shoe-tracker';
import {
  fetchStravaStatus,
  getStravaConnectUrl,
  pollStravaUploadStatus,
  syncActivityToStrava,
} from '@/lib/strava-sync';
import {
  buildStravaCaption,
  downloadGpxFile,
  downloadTcxFile,
  formatDateTime,
  formatPaceShort,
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
  onActivitySaved?: (activity: SavedActivityRecord) => void;
  onActivityMetadataUpdated?: (activity: SavedActivityRecord) => void;
}

export function ActivitySummaryModal({
  snap,
  manager,
  detailActivity,
  onCloseDetail,
  onRequestDiscard,
  onRequestDeleteHistory,
  onActivitySaved,
  onActivityMetadataUpdated,
}: ActivitySummaryModalProps) {
  const { tr } = useI18n();
  const isFinished = snap.state === WORKOUT_STATES.FINISHED;
  const showSummary = isFinished || Boolean(detailActivity);
  const [splitsTab, setSplitsTab] = useState<SplitsTabMode>('intervals');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [stravaSyncing, setStravaSyncing] = useState(false);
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
  const [manualKmDraft, setManualKmDraft] = useState<string>('');
  const noteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (noteTimerRef.current) clearTimeout(noteTimerRef.current);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (showSummary) {
      setSaving(false);
      setSaveError(null);
      setShoes(loadShoes());
      setCaptionCopied(false);
      setManualKmDraft('');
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
  const averagePaceSecPerKm = isFinished ? snap.averagePaceSecPerKm : detailActivity!.averagePaceSecPerKm;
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
        if (noteTimerRef.current) clearTimeout(noteTimerRef.current);
        noteTimerRef.current = setTimeout(() => setNoteSavedHint(false), 2000);
      }
    });
  };
  const segments = isFinished ? snap.segments : detailActivity!.segments || [];

  const isRunWalk = activeMode === ACTIVITY_MODES.RUN_WALK;
  const hasStructuredSplits =
    isRunWalk || activeMode === ACTIVITY_MODES.INTERVAL || activeMode === ACTIVITY_MODES.TEMPO;
  const effectiveTab: SplitsTabMode = hasStructuredSplits ? splitsTab : 'laps';
  const totalRoutePoints = segments.reduce((acc, s) => acc + (s.points?.length || 0), 0);

  const parsedManualKm = Number.parseFloat(manualKmDraft.replace(',', '.'));
  const validManualMeters =
    isFinished && snap.isTimerOnly && Number.isFinite(parsedManualKm) && parsedManualKm > 0 && parsedManualKm <= 100
      ? Math.round(parsedManualKm * 1000)
      : 0;
  const previewManualPaceSec =
    validManualMeters >= 100 && movingTimeMs > 0
      ? movingTimeMs / 1000 / (validManualMeters / 1000)
      : null;

  const handleSave = async () => {
    setSaving(true);
    setSaveError(null);
    const res = await manager.saveActivity(
      validManualMeters > 0 ? { manualDistanceMeters: validManualMeters } : undefined
    );
    setSaving(false);
    if (!res.ok) {
      const errObj = res.error as { message?: string } | null | undefined;
      setSaveError(errObj?.message || 'Failed to save activity locally. Try again or export GPX.');
      return;
    }
    if (res.activity && onActivitySaved) {
      onActivitySaved(res.activity);
    }
  };

  const handleManualStravaSync = async () => {
    if (isFinished || !detailActivity || stravaSyncing) return;
    if (!snap.isOnline) {
      setSaveError(
        tr('Connect to the internet to sync with Strava.', 'Hubungkan ke internet untuk sync ke Strava.')
      );
      return;
    }
    setSaveError(null);
    setStravaSyncing(true);
    const status = await fetchStravaStatus();
    if (!status.configured) {
      setStravaSyncing(false);
      setSaveError(
        tr('Strava sync is not configured on this server yet.', 'Sinkronisasi Strava belum dikonfigurasi di server ini.')
      );
      return;
    }
    if (!status.connected) {
      setStravaSyncing(false);
      if (status.capacityFull) {
        setSaveError(
          tr(
            'Strava auto-sync slots are temporarily full. Use Export → TCX/GPX to upload manually to Strava.',
            'Kuota koneksi Strava sementara penuh. Gunakan Ekspor → TCX/GPX untuk unggah manual ke Strava.'
          )
        );
        return;
      }
      window.location.assign(getStravaConnectUrl());
      return;
    }

    const pendingUploadId =
      detailActivity.stravaSync?.status === 'uploading' &&
      typeof detailActivity.stravaSync.uploadId === 'number' &&
      detailActivity.stravaSync.uploadId > 0
        ? detailActivity.stravaSync.uploadId
        : null;

    const outcome = pendingUploadId
      ? await pollStravaUploadStatus(pendingUploadId)
      : await syncActivityToStrava(detailActivity);
    const updated = await manager.updateSavedActivityMetadata(detailActivity.id, {
      stravaSync: outcome.meta,
    });
    setStravaSyncing(false);
    if (updated && onActivityMetadataUpdated) {
      onActivityMetadataUpdated(updated);
    }
    if (!outcome.ok) {
      setSaveError(
        outcome.reconnectRequired
          ? tr('Strava session expired. Reconnect in Settings.', 'Sesi Strava kedaluwarsa. Hubungkan ulang di Pengaturan.')
          : outcome.meta.lastError || tr('Failed to sync with Strava.', 'Gagal sinkronisasi ke Strava.')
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
          setSaveError(null);
          setCaptionCopied(true);
          if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
          copyTimerRef.current = setTimeout(() => setCaptionCopied(false), 2500);
        })
        .catch(() => {
          setSaveError(
            tr(
              'Could not copy to clipboard. Check browser permissions.',
              'Gagal menyalin ke clipboard. Periksa izin browser.'
            )
          );
        });
    } else {
      setSaveError(
        tr(
          'Clipboard copy is unavailable in this browser.',
          'Salin clipboard tidak tersedia di browser ini.'
        )
      );
    }
  };

  const renderKey = `${isFinished ? 'finish' : 'history'}:${activeId}:${snap.routeVersion}:${snap.isOnline}:${isDaylight}`;

  const comparison30d = computeActivityComparison30d(
    {
      id: activeId,
      activityMode: activeMode,
      distanceSource: isFinished ? (snap.isTimerOnly ? 'manual' : 'gps') : detailActivity?.distanceSource,
      distanceMeters,
      averagePaceSecPerKm,
      startedAtMs,
    },
    snap.savedActivities
  );

  const raceGoalCompleted = Boolean(
    isFinished &&
      snap.workoutGoal.type === 'distance' &&
      (snap.workoutGoal.pacingStrategy ?? 'none') !== 'none' &&
      snap.workoutGoalStatus?.goalReached
  );

  const achievementBadge = detectActivityAchievementBadge(
    {
      id: activeId,
      activityMode: activeMode,
      distanceSource: isFinished ? (snap.isTimerOnly ? 'manual' : 'gps') : detailActivity?.distanceSource,
      distanceMeters,
      averagePaceSecPerKm,
      bestLapPaceSecPerKm: bestLap?.splitPaceSecPerKm ?? null,
    },
    snap.savedActivities,
    raceGoalCompleted
  );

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
          <ActivityExportBar
            captionCopied={captionCopied}
            gpxPrivacyTrim={gpxPrivacyTrim}
            totalRoutePoints={totalRoutePoints}
            distanceMeters={distanceMeters}
            movingTimeMs={movingTimeMs}
            showStravaSync={!isFinished && Boolean(detailActivity)}
            stravaSync={detailActivity?.stravaSync ?? null}
            stravaSyncing={stravaSyncing}
            onSyncStrava={() => void handleManualStravaSync()}
            onCopyCaption={handleCopyStravaCaption}
            onOpenShare={() => setShareOpen(true)}
            onExportGpx={handleExportGpx}
            onExportTcx={handleExportTcx}
            onTogglePrivacyTrim={() => setGpxPrivacyTrim((prev) => !prev)}
          />
        </div>

      <div className="summary-scroll">
        <ActivityRoutePreview
          totalRoutePoints={totalRoutePoints}
          segments={segments}
          isOnline={snap.isOnline}
          isDaylight={isDaylight}
          isRunWalk={isRunWalk}
          renderKey={renderKey}
          onExpandMap={() => setMapExpanded(true)}
        />

        <ActivityMetricsOverview
          activeMode={activeMode}
          isFinished={isFinished}
          totalRoutePoints={totalRoutePoints}
          distanceMeters={distanceMeters}
          movingTimeMs={movingTimeMs}
          elapsedTimeMs={elapsedTimeMs}
          averagePaceSecPerKm={averagePaceSecPerKm}
          averageSpeedKmh={averageSpeedKmh}
          maxSpeedKmh={maxSpeedKmh}
          elevationGainMeters={elevationGainMeters}
          steps={steps}
          bestLap={bestLap}
          workoutGoalStatus={snap.workoutGoalStatus}
          coachTakeaway={coachTakeaway}
        />

        {(achievementBadge || comparison30d) && (
          <div className="setting-item-block" style={{ marginBottom: 12, gap: 6 }}>
            {achievementBadge && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span
                  className="pill pill-compact"
                  style={{
                    background: achievementBadge.includes('PR')
                      ? 'rgba(251, 191, 36, 0.18)'
                      : 'rgba(0, 220, 130, 0.16)',
                    color: achievementBadge.includes('PR') ? '#fbbf24' : '#00dc82',
                    fontWeight: 800,
                  }}
                >
                  <i className="ri-trophy-line" aria-hidden="true" /> {achievementBadge}
                </span>
              </div>
            )}
            {comparison30d && (
              <div className="setting-desc">
                <i className="ri-line-chart-line" aria-hidden="true" />{' '}
                {tr(comparison30d.summaryEn, comparison30d.summaryId)}
              </div>
            )}
          </div>
        )}

        {isFinished && snap.isTimerOnly && (
          <div className="setting-item-block" style={{ marginBottom: 12 }}>
            <div className="setting-copy">
              <div className="setting-title">
                {tr('Treadmill / Watch Distance (Optional)', 'Jarak Treadmill / Jam (Opsional)')}
              </div>
              <div className="setting-desc">
                {tr(
                  'Enter distance to include in weekly volume & shoe mileage (tagged Manual, excluded from GPS PRs).',
                  'Masukkan jarak agar masuk volume mingguan & sepatu (ditandai Manual, dikecualikan dari PR GPS).'
                )}
              </div>
            </div>
            <div className="rw-input-pair" style={{ marginTop: 8 }}>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                max="100"
                step="0.01"
                placeholder={tr('e.g. 5.00', 'mis. 5.00')}
                aria-label={tr('Manual treadmill distance in km', 'Jarak treadmill manual dalam km')}
                value={manualKmDraft}
                disabled={saving}
                onChange={(e) => setManualKmDraft(e.target.value)}
                className="route-name-input"
                style={{ maxWidth: 130 }}
              />
              <span>km</span>
              {previewManualPaceSec !== null && (
                <span className="setting-desc tabular-nums" style={{ marginLeft: 8 }}>
                  ≈ {formatPaceShort(previewManualPaceSec)} /km
                </span>
              )}
            </div>
          </div>
        )}

        <ActivityFeedbackEditor
          isFinished={isFinished}
          saving={saving}
          effortRating={effortRating}
          bodyFeel={bodyFeel}
          noteDraft={noteDraft}
          noteSavedHint={noteSavedHint}
          activeShoes={activeShoes}
          selectedShoeId={selectedShoeId}
          onSelectEffort={handleSelectEffort}
          onSelectBodyFeel={handleSelectBodyFeel}
          onNoteChange={handleNoteChange}
          onSaveDetailNote={handleSaveDetailNote}
          onSelectShoe={handleSelectShoe}
        />

        {activeShoes.length === 0 && !isFinished && selectedShoeName && (
          <div className="walk-steps-row">
            <span className="metric-label">{tr('SHOE', 'SEPATU')}</span>
            <span className="pill pill-mode">{selectedShoeName}</span>
          </div>
        )}

        <ActivityPhaseBreakdown
          activeMode={activeMode}
          phaseSummary={phaseSummary}
          intervalSplits={intervalSplits}
        />

        <ActivitySplitsSection
          laps={laps}
          intervalSplits={intervalSplits}
          distanceMeters={distanceMeters}
          movingTimeMs={movingTimeMs}
          hasStructuredSplits={hasStructuredSplits}
          effectiveTab={effectiveTab}
          targetPaceSecPerKm={
            isFinished
              ? activeMode === ACTIVITY_MODES.TEMPO
                ? snap.tempoConfig.targetPaceSecPerKm
                : snap.virtualPacer.enabled
                  ? snap.virtualPacer.targetPaceSecPerKm
                  : snap.paceGuardrail.enabled
                    ? Math.round(
                        (snap.paceGuardrail.minPaceSecPerKm + snap.paceGuardrail.maxPaceSecPerKm) / 2
                      )
                    : null
              : null
          }
          onSelectSplitsTab={setSplitsTab}
        />
      </div>

      <ActivitySummaryFooter
        isFinished={isFinished}
        saving={saving}
        saveError={saveError}
        detailActivityId={detailActivity?.id ?? null}
        onSave={() => void handleSave()}
        onRequestDiscard={onRequestDiscard}
        onCloseDetail={onCloseDetail}
        onRequestDeleteHistory={onRequestDeleteHistory}
      />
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
            achievementBadge,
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
