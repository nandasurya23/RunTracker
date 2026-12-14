'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { ACCURACY_LEVELS, GPS_ERROR_CODES } from '@/engines/gps-engine';
import { parseGpxRouteXml, type ImportedGpxRoute } from '@/engines/gpx-importer';
import {
  WORKOUT_STATES,
  type SavedActivityRecord,
  type WorkoutSnapshot,
} from '@/engines/workout-manager';
import { useWorkout } from '@/hooks/useWorkout';
import {
  computeNextRunRecommendation,
  loadTrainingPlan,
  saveTrainingPlan,
  type NextRunApplyAction,
  type UserTrainingPlanConfig,
} from '@/lib/training-plan';
import { INTERVAL_WORKOUT_PRESETS } from '@/engines/structured-guide';
import { useI18n } from '@/lib/i18n';
import { decodeSharedRouteFromSearch } from '@/lib/route-builder-codec';
import { decodeCustomWorkoutFromSearch } from '@/engines/structured-guide';
import { TopStatusBar } from '@/components/TopStatusBar';
import { BottomNavBar, type NavTabId } from '@/components/BottomNavBar';
import { BrandLogo } from '@/components/BrandLogo';
import { ModeAndIntervalControls } from '@/components/ModeAndIntervalControls';
import { RouteMapView } from '@/components/RouteMapView';
import { MetricsGrid } from '@/components/MetricsGrid';
import { ActionControls } from '@/components/ActionControls';
import {
  ConfirmDialog,
  RecoveryDialog,
  type ConfirmModalConfig,
} from '@/components/DialogsAndOverlays';
import { ActivitySummaryModal } from '@/components/ActivitySummaryModal';
import { LapListDrawer } from '@/components/LapListDrawer';

const AUTO_LOCK_IDLE_MS = 15000;
const MAX_GPX_FILE_BYTES = 5 * 1024 * 1024;
const GUIDE_SEEN_STORAGE_KEY = 'paceline_guide_seen_v1';

const WelcomeGuideModal = dynamic(() => import('@/components/WelcomeGuideModal').then((m) => m.WelcomeGuideModal), { ssr: false });
const FeedbackSettingsSheet = dynamic(() => import('@/components/FeedbackSettingsSheet').then((m) => m.FeedbackSettingsSheet), { ssr: false });
const TrainingPlanSheet = dynamic(
  () => import('@/components/TrainingPlanSheet').then((m) => m.TrainingPlanSheet),
  { ssr: false }
);
const RunWalkSheet = dynamic(() => import('@/components/RunWalkSheet').then((m) => m.RunWalkSheet), { ssr: false });
const StructuredSetupSheet = dynamic(() => import('@/components/StructuredSetupSheet').then((m) => m.StructuredSetupSheet), { ssr: false });
const SavedHistorySheet = dynamic(() => import('@/components/SavedHistorySheet').then((m) => m.SavedHistorySheet), { ssr: false });
const RouteBuilderModal = dynamic(() => import('@/components/RouteBuilderModal').then((m) => m.RouteBuilderModal), { ssr: false });

function computeWarningMessage(snap: WorkoutSnapshot, tr: (en: string, id: string) => string): string | null {
  if (!snap.storageStatus.available && snap.storageStatus.lastError) {
    return snap.storageStatus.lastError.message;
  }
  if (snap.storageStatus.status === 'error' && snap.storageStatus.lastError) {
    return snap.storageStatus.lastError.message;
  }
  if (snap.state === WORKOUT_STATES.RECORDING && snap.wakeLockNotice) {
    return snap.wakeLockNotice;
  }
  if (snap.isTimerOnly && (snap.state === WORKOUT_STATES.RECORDING || snap.state === WORKOUT_STATES.PAUSED)) {
    return null;
  }
  if (
    snap.gpsError &&
    (snap.gpsError.code === GPS_ERROR_CODES.POSITION_UNAVAILABLE ||
      snap.gpsError.code === GPS_ERROR_CODES.TIMEOUT) &&
    snap.state !== WORKOUT_STATES.IDLE
  ) {
    return snap.gpsError.message;
  }
  if (snap.preciseLocationSuspectedOff) {
    return tr(
      'Precise Location appears OFF (±500m+). Enable Precise Location for this browser in phone Settings.',
      'Lokasi Akurat terdeteksi MATI (±500m+). Aktifkan Lokasi Akurat (Precise Location) di Pengaturan HP.'
    );
  }
  if (
    snap.gpsStale &&
    (snap.state === WORKOUT_STATES.RECORDING || snap.state === WORKOUT_STATES.READY)
  ) {
    return tr(
      'GPS signal stalled (15s+). Reconnecting... Ensure open sky & Precise Location ON.',
      'Sinyal GPS terhenti (15d+). Menyambungkan ulang... Pastikan di ruang terbuka & Lokasi Akurat aktif.'
    );
  }
  if (
    snap.state === WORKOUT_STATES.IDLE &&
    snap.gpsPermissionStatus === 'acquiring' &&
    typeof snap.accuracyMeters === 'number' &&
    Number.isFinite(snap.accuracyMeters)
  ) {
    const m = Math.round(snap.accuracyMeters);
    return tr(
      `GPS accuracy is still coarse (±${m}m). Move to an open area until accuracy is ≤ 35m.`,
      `Akurasi GPS masih lemah (±${m}m). Pindah ke ruang terbuka hingga akurasi ≤ 35m.`
    );
  }
  if (snap.state === WORKOUT_STATES.READY && snap.accuracyLevel === ACCURACY_LEVELS.POOR) {
    const m = Math.round(snap.accuracyMeters ?? 0);
    return tr(
      `GPS accuracy is weak (±${m}m). Moving to an open area improves accuracy.`,
      `Sinyal GPS lemah (±${m}m). Pindah ke ruang terbuka agar lebih akurat.`
    );
  }
  return null;
}

export function RecordingShell() {
  const { snap, manager } = useWorkout();
  const { tr } = useI18n();

  const [isScreenLocked, setIsScreenLocked] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<'audio' | 'workout' | 'display'>('audio');
  const [lapsOpen, setLapsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [runWalkSheetOpen, setRunWalkSheetOpen] = useState(false);
  const [structuredSheetOpen, setStructuredSheetOpen] = useState(false);
  const [detailActivityId, setDetailActivityId] = useState<string | null>(null);
  const [loadedDetailActivity, setLoadedDetailActivity] = useState<SavedActivityRecord | null>(null);
  const [dismissedBannerKey, setDismissedBannerKey] = useState<string | null>(null);
  const [confirmConfig, setConfirmConfig] = useState<ConfirmModalConfig | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideIsFirstRun, setGuideIsFirstRun] = useState(false);
  const [routeBuilderOpen, setRouteBuilderOpen] = useState(false);
  const [sharedRouteInitial, setSharedRouteInitial] = useState<ImportedGpxRoute | null>(null);
  const [guideRoute, setGuideRoute] = useState<ImportedGpxRoute | null>(null);
  const [gpxError, setGpxError] = useState<string | null>(null);
  const [recoveryNoticeDismissed, setRecoveryNoticeDismissed] = useState(false);
  const [trainingPlan, setTrainingPlan] = useState<UserTrainingPlanConfig>(() => loadTrainingPlan());
  const [planSheetOpen, setPlanSheetOpen] = useState(false);
  const [appliedHint, setAppliedHint] = useState(false);

  const historyVer = snap?.historyVersion ?? 0;
  useEffect(() => {
    setRecoveryNoticeDismissed(false);
  }, [historyVer]);

  const isPreRunHome =
    snap?.state === WORKOUT_STATES.IDLE || snap?.state === WORKOUT_STATES.READY;
  const savedActs = snap?.savedActivities;
  const experienceLevel = snap?.uiPreferences?.experienceLevel ?? 'standard';
  const nextRunRec = useMemo(
    () =>
      isPreRunHome && savedActs
        ? computeNextRunRecommendation(savedActs, trainingPlan, experienceLevel)
        : null,
    [isPreRunHome, savedActs, trainingPlan, experienceLevel]
  );
  const showNextRunCard = isPreRunHome && !recoveryNoticeDismissed && nextRunRec !== null;

  const handleUpdateTrainingPlan = useCallback((next: UserTrainingPlanConfig) => {
    setTrainingPlan(next);
    saveTrainingPlan(next);
  }, []);

  const handleApplyNextRun = useCallback(
    async (action: NextRunApplyAction) => {
      if (!manager) return;
      await manager.setActivityMode(action.activityMode);
      if (action.runWalkConfig) {
        await manager.updateRunWalkConfig(action.runWalkConfig);
      }
      if (action.intervalPresetId) {
        const preset = (INTERVAL_WORKOUT_PRESETS as Record<string, Partial<Parameters<typeof manager.updateIntervalConfig>[0]> | undefined>)[
          action.intervalPresetId
        ];
        if (preset) {
          await manager.updateIntervalConfig({ ...preset });
        }
      }
      if (action.goalConfig) {
        await manager.updateWorkoutGoal({
          type: action.goalConfig.type,
          ...(action.goalConfig.targetDistanceMeters
            ? { targetDistanceKm: action.goalConfig.targetDistanceMeters / 1000 }
            : {}),
          ...(action.goalConfig.targetDurationSec
            ? { targetDurationMin: Math.max(1, Math.round(action.goalConfig.targetDurationSec / 60)) }
            : {}),
        });
      }
      setAppliedHint(true);
      setTimeout(() => setAppliedHint(false), 2200);
    },
    [manager]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const shared = decodeSharedRouteFromSearch(window.location.search);
    if (shared) {
      setSharedRouteInitial(shared);
      setRouteBuilderOpen(true);
      setGuideOpen(false);
    }
    const sharedWorkout = decodeCustomWorkoutFromSearch(window.location.search);
    if (sharedWorkout && manager) {
      void manager.setActivityMode('interval').then(() =>
        manager.updateIntervalConfig({ customSteps: sharedWorkout })
      );
      setGuideOpen(false);
    }
  }, [manager]);
  const [inAppBrowserHint, setInAppBrowserHint] = useState(false);

  useEffect(() => {
    if (!detailActivityId || !manager) {
      setLoadedDetailActivity(null);
      return;
    }
    let cancelled = false;
    void manager.loadActivityDetail(detailActivityId).then((full) => {
      if (!cancelled) setLoadedDetailActivity(full);
    });
    return () => {
      cancelled = true;
    };
  }, [detailActivityId, manager]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const hasSharedParam = Boolean(
      decodeSharedRouteFromSearch(window.location.search) ||
        decodeCustomWorkoutFromSearch(window.location.search)
    );
    try {
      if (!hasSharedParam && window.localStorage.getItem(GUIDE_SEEN_STORAGE_KEY) !== '1') {
        setGuideIsFirstRun(true);
        setGuideOpen(true);
      }
    } catch {
      // Ignore storage errors in restricted WebViews
    }
    const ua = navigator.userAgent || '';
    if (/Barcelona|Threads|Instagram|FBAN|FBAV|Line\/|TikTok/i.test(ua)) {
      setInAppBrowserHint(true);
    }
  }, []);

  const isDaylight = Boolean(snap?.uiPreferences?.daylightMode);
  const isFocusMetrics = Boolean(snap?.uiPreferences?.focusMetricsMode);
  const autoLockEnabled = snap?.uiPreferences?.autoLockEnabled !== false;

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.theme = isDaylight ? 'light' : 'dark';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', isScreenLocked ? '#000000' : isDaylight ? '#ffffff' : '#0a0b0d');
    }
  }, [isDaylight, isScreenLocked]);

  const snapState = snap?.state;
  useEffect(() => {
    if (snapState && snapState !== WORKOUT_STATES.RECORDING && isScreenLocked) {
      setIsScreenLocked(false);
    }
  }, [snapState, isScreenLocked]);

  const openLaps = useCallback(() => setLapsOpen(true), []);
  const lockScreen = useCallback(() => setIsScreenLocked(true), []);
  const unlockScreen = useCallback(() => setIsScreenLocked(false), []);
  const openRunWalkSheet = useCallback(() => setRunWalkSheetOpen(true), []);
  const openStructuredSheet = useCallback(() => setStructuredSheetOpen(true), []);
  const closeGuide = useCallback(() => {
    setGuideOpen(false);
    setGuideIsFirstRun(false);
    try { window.localStorage.setItem(GUIDE_SEEN_STORAGE_KEY, '1'); } catch { /* ignore */ }
  }, []);
  const selectRecordTab = useCallback(() => { setRouteBuilderOpen(false); setHistoryOpen(false); setGuideOpen(false); setSettingsOpen(false); setPlanSheetOpen(false); }, []);
  const selectRouteTab = useCallback(() => { setHistoryOpen(false); setGuideOpen(false); setSettingsOpen(false); setPlanSheetOpen(false); setSharedRouteInitial(null); setRouteBuilderOpen(true); }, []);
  const selectActivityTab = useCallback(() => { setRouteBuilderOpen(false); setGuideOpen(false); setSettingsOpen(false); setPlanSheetOpen(false); setHistoryOpen(true); }, []);
  const selectGuideTab = useCallback(() => { setRouteBuilderOpen(false); setHistoryOpen(false); setSettingsOpen(false); setPlanSheetOpen(false); setGuideIsFirstRun(false); setGuideOpen(true); }, []);
  const selectSettingsTab = useCallback(() => { setRouteBuilderOpen(false); setHistoryOpen(false); setGuideOpen(false); setPlanSheetOpen(false); setSettingsInitialTab('audio'); setSettingsOpen(true); }, []);
  const openCoachSettings = useCallback((tab: 'audio' | 'workout') => {
    setRouteBuilderOpen(false);
    setHistoryOpen(false);
    setGuideOpen(false);
    setSettingsInitialTab(tab);
    setSettingsOpen(true);
  }, []);
  const requestDeleteActivity = useCallback(
    (activityId: string) => {
      setConfirmConfig({
        title: tr('Delete Saved Activity?', 'Hapus Aktivitas Tersimpan?'),
        desc: tr('This saved workout will be permanently removed from local storage.', 'Aktivitas ini akan dihapus permanen dari penyimpanan HP.'),
        acceptLabel: tr('Delete', 'Hapus'),
        onAccept: async () => {
          await manager?.deleteSavedActivity(activityId);
          setDetailActivityId((prev) => (prev === activityId ? null : prev));
        },
      });
    },
    [manager, tr]
  );

  const requestPausedFinish = useCallback(() => {
    setConfirmConfig({
      title: tr('Finish Workout?', 'Selesaikan Latihan?'),
      desc: tr('You will enter the activity summary screen where you can save or discard this workout.', 'Kamu akan masuk ke halaman ringkasan untuk menyimpan atau membuang sesi ini.'),
      acceptLabel: tr('Finish', 'Selesai'),
      onAccept: () => { manager?.finishWorkout(); },
    });
  }, [manager, tr]);

  const handleImportGpxFile = useCallback((file: File) => {
    setGpxError(null);
    if (file.size > MAX_GPX_FILE_BYTES) {
      setGpxError('GPX file is too large (max 5 MB).');
      return;
    }
    file
      .text()
      .then((xml) => {
        const res = parseGpxRouteXml(xml, file.name);
        if (res.ok && res.route) {
          setGuideRoute(res.route);
        } else {
          setGpxError(res.error || 'Could not read GPX file.');
        }
      })
      .catch(() => {
        setGpxError('Failed to read selected GPX file.');
      });
  }, []);

  const handleClearGuideRoute = useCallback(() => {
    setGuideRoute(null);
    setGpxError(null);
  }, []);

  useEffect(() => {
    if (!snap?.bannerNotice && dismissedBannerKey !== null) {
      setDismissedBannerKey(null);
    }
  }, [snap?.bannerNotice, dismissedBannerKey]);

  const anyModalOpen = Boolean(
    guideOpen || routeBuilderOpen || settingsOpen || lapsOpen || historyOpen ||
    runWalkSheetOpen || structuredSheetOpen || planSheetOpen || confirmConfig ||
    snap?.pendingRecovery || snap?.state === WORKOUT_STATES.FINISHED || detailActivityId
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('modal-open', anyModalOpen);
    return () => {
      document.documentElement.classList.remove('modal-open');
    };
  }, [anyModalOpen]);

  useEffect(() => {
    if (!anyModalOpen || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (snap?.pendingRecovery) return;
      if (confirmConfig) setConfirmConfig(null);
      else if (guideOpen) closeGuide();
      else if (routeBuilderOpen) { setRouteBuilderOpen(false); setSharedRouteInitial(null); }
      else if (runWalkSheetOpen) setRunWalkSheetOpen(false);
      else if (structuredSheetOpen) setStructuredSheetOpen(false);
      else if (planSheetOpen) setPlanSheetOpen(false);
      else if (settingsOpen) setSettingsOpen(false);
      else if (lapsOpen) setLapsOpen(false);
      else if (historyOpen) setHistoryOpen(false);
      else if (detailActivityId) setDetailActivityId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    anyModalOpen,
    confirmConfig,
    guideOpen,
    closeGuide,
    routeBuilderOpen,
    runWalkSheetOpen,
    structuredSheetOpen,
    planSheetOpen,
    settingsOpen,
    lapsOpen,
    historyOpen,
    detailActivityId,
  ]);

  // Automatic Touch Lock during RECORDING after 15s of inactivity (resets on tap while unlocked)
  const isRecording = snap?.state === WORKOUT_STATES.RECORDING;
  useEffect(() => {
    if (!isRecording || !autoLockEnabled || isScreenLocked || anyModalOpen) {
      return;
    }
    if (typeof window === 'undefined') return;

    let timerId: ReturnType<typeof setTimeout> | null = null;
    const armTimer = () => {
      if (timerId !== null) clearTimeout(timerId);
      timerId = setTimeout(() => {
        setIsScreenLocked(true);
      }, AUTO_LOCK_IDLE_MS);
    };

    armTimer();
    window.addEventListener('pointerdown', armTimer, { passive: true });
    return () => {
      if (timerId !== null) clearTimeout(timerId);
      window.removeEventListener('pointerdown', armTimer);
    };
  }, [isRecording, autoLockEnabled, isScreenLocked, anyModalOpen]);

  if (!snap || !manager) {
    return (
      <div className="app-shell" data-state="IDLE" aria-busy="true">
        <header className="top-bar top-bar-centered">
          <div className="top-bar-slot top-bar-slot-left" />
          <div className="top-bar-brand-center">
            <BrandLogo size={24} showWordmark />
          </div>
          <div className="top-bar-slot top-bar-slot-right">
            <span className="ui-spinner" aria-hidden="true" />
          </div>
        </header>
        <div className="skeleton-shell-body">
          <div className="skeleton-box skeleton-mode-bar" />
          <div className="skeleton-box skeleton-map-card">
            <span className="ui-spinner ui-spinner-lg" aria-hidden="true" />
          </div>
          <div className="skeleton-box skeleton-hero-card" />
          <div className="skeleton-grid-row">
            <div className="skeleton-box skeleton-metric-card" />
            <div className="skeleton-box skeleton-metric-card" />
          </div>
          <div className="skeleton-box skeleton-cta-btn" />
        </div>
      </div>
    );
  }

  const detailActivity: SavedActivityRecord | null = detailActivityId
    ? loadedDetailActivity?.id === detailActivityId
      ? loadedDetailActivity
      : snap.savedActivities.find((a) => a.id === detailActivityId) || null
    : null;

  const warningText = gpxError || computeWarningMessage(snap, tr);
  const banner = snap.bannerNotice;
  const bannerKey = banner ? `${banner.eventType}:${banner.title}:${banner.detail}` : null;
  const showBanner = Boolean(banner && bannerKey !== dismissedBannerKey);

  const isCoPilotSession =
    Boolean(snap.isTimerOnly) &&
    (snap.state === WORKOUT_STATES.RECORDING || snap.state === WORKOUT_STATES.PAUSED);

  const shellClasses = [
    'app-shell',
    isFocusMetrics || isCoPilotSession ? 'focus-metrics' : '',
    isScreenLocked ? 'screen-locked' : '',
    anyModalOpen ? 'modal-open' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={shellClasses} data-state={snap.state}>
      <TopStatusBar
        snap={snap}
        isScreenLocked={isScreenLocked}
        onOpenLaps={openLaps}
        onLockScreen={lockScreen}
        onOpenSettings={selectSettingsTab}
      />

      <div className="shell-alerts">
        <div className="paused-banner" hidden={snap.state !== WORKOUT_STATES.PAUSED}>
          <i className="ri-pause-circle-fill" aria-hidden="true" />
          <span>
            {snap.isAutoPaused
              ? tr('AUTO-PAUSED — START MOVING TO RESUME', 'JEDA OTOMATIS — BERGERAK UNTUK LANJUT')
              : tr('WORKOUT PAUSED', 'SESI DIJEDA')}
          </span>
        </div>

        <div className="warning-strip" hidden={!isCoPilotSession}>
          <i className="ri-headphone-line" aria-hidden="true" />
          <span>
            {tr(
              'CO-PILOT MODE · Audio & Timer only (GPS & Map off to save battery)',
              'MODE CO-PILOT · Audio & Timer saja (GPS & Peta mati agar hemat baterai)'
            )}
          </span>
        </div>

        <div className="warning-strip" hidden={!inAppBrowserHint}>
          <i className="ri-external-link-line" aria-hidden="true" />
          <span>
            {tr(
              'Opened inside a social app. Tap ⋯ and choose Open in Safari / Chrome so GPS & image saving work smoothly.',
              'Dibuka dari aplikasi media sosial. Ketuk ⋯ lalu pilih Buka di Safari / Chrome agar GPS & simpan gambar lancar.'
            )}
          </span>
          <button
            type="button"
            className="banner-close"
            aria-label="Dismiss browser notice"
            onClick={() => setInAppBrowserHint(false)}
          >
            <i className="ri-close-line" aria-hidden="true" />
          </button>
        </div>

        {showNextRunCard && nextRunRec && (
          <div className={`next-run-card tone-${nextRunRec.tone}`}>
            <div className="next-run-head">
              <span className="next-run-badge">
                <i
                  className={
                    nextRunRec.tone === 'rest'
                      ? 'ri-heart-pulse-line'
                      : nextRunRec.tone === 'caution'
                        ? 'ri-alert-line'
                        : 'ri-compass-3-line'
                  }
                  aria-hidden="true"
                />
                <span>{tr(nextRunRec.badgeEn, nextRunRec.badgeId)}</span>
              </span>
              <div className="next-run-head-right">
                {nextRunRec.weekProgressEn && (
                  <span className="next-run-progress tabular-nums">
                    {tr(nextRunRec.weekProgressEn, nextRunRec.weekProgressId || nextRunRec.weekProgressEn)}
                  </span>
                )}
                <button
                  type="button"
                  className="banner-close"
                  aria-label={tr('Hide next run suggestion', 'Sembunyikan saran latihan')}
                  onClick={() => setRecoveryNoticeDismissed(true)}
                >
                  <i className="ri-close-line" aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="next-run-title">{tr(nextRunRec.titleEn, nextRunRec.titleId)}</div>
            <div className="next-run-desc">{tr(nextRunRec.detailEn, nextRunRec.detailId)}</div>
            <div className="next-run-actions">
              {nextRunRec.applyAction && (
                <button
                  type="button"
                  className="setting-pill-btn"
                  aria-pressed={appliedHint}
                  onClick={() => void handleApplyNextRun(nextRunRec.applyAction!)}
                >
                  <i className={appliedHint ? 'ri-check-line' : 'ri-play-circle-line'} aria-hidden="true" />
                  <span>
                    {appliedHint
                      ? tr('Applied!', 'Diterapkan!')
                      : tr(nextRunRec.applyLabelEn || 'Apply', nextRunRec.applyLabelId || 'Terapkan')}
                  </span>
                </button>
              )}
              <button
                type="button"
                className="setting-pill-btn"
                onClick={() => setPlanSheetOpen(true)}
              >
                <i className="ri-calendar-schedule-line" aria-hidden="true" />
                <span>
                  {trainingPlan.planId === 'none'
                    ? tr('Set Plan', 'Atur Program')
                    : tr('Change Plan', 'Ubah Program')}
                </span>
              </button>
            </div>
          </div>
        )}

        <div className="warning-strip" hidden={!warningText}>
          <i className="ri-alert-line" aria-hidden="true" />
          <span>{warningText}</span>
          {gpxError && (
            <button
              type="button"
              className="banner-close"
              aria-label={tr('Dismiss GPX error', 'Tutup pesan error GPX')}
              onClick={() => setGpxError(null)}
            >
              <i className="ri-close-line" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div
        className={`feedback-banner${banner?.tone === 'warning' ? ' tone-warning' : ''}${banner?.tone === 'danger' ? ' tone-danger' : ''}`}
        aria-live="polite"
        hidden={!showBanner}
      >
        <div className="feedback-banner-text">
          <strong>{banner?.title}</strong>
          <span>{banner?.detail}</span>
        </div>
        <button
          type="button"
          className="banner-close"
          aria-label="Dismiss notification"
          onClick={() => setDismissedBannerKey(bannerKey)}
        >
          <i className="ri-close-line" aria-hidden="true" />
        </button>
      </div>

      <div className="workspace-grid">
        <div className="workspace-map-pane">
          <RouteMapView
            snap={snap}
            manager={manager}
            guideRoute={guideRoute}
            isScreenLocked={isScreenLocked}
            onImportGpxFile={handleImportGpxFile}
            onClearGuideRoute={handleClearGuideRoute}
          />
        </div>

        <div className="workspace-telemetry-pane">
          <ModeAndIntervalControls
            snap={snap}
            manager={manager}
            onOpenRunWalkSheet={openRunWalkSheet}
            onOpenStructuredSheet={openStructuredSheet}
            onOpenCoachSettings={openCoachSettings}
          />

          <MetricsGrid snap={snap} manager={manager} isScreenLocked={isScreenLocked} />

          <ActionControls
            snap={snap}
            manager={manager}
            isScreenLocked={isScreenLocked}
            onUnlockScreen={unlockScreen}
            onRequestPausedFinish={requestPausedFinish}
          />
        </div>
      </div>

      <BottomNavBar
        visible={snap.state === WORKOUT_STATES.IDLE || snap.state === WORKOUT_STATES.READY}
        activeTab={(routeBuilderOpen ? 'route' : historyOpen ? 'activity' : guideOpen ? 'guide' : settingsOpen ? 'settings' : 'record') as NavTabId}
        activityCount={snap.savedActivities.length}
        onSelectRecord={selectRecordTab}
        onSelectRoute={selectRouteTab}
        onSelectActivity={selectActivityTab}
        onSelectGuide={selectGuideTab}
        onSelectSettings={selectSettingsTab}
      />

      {(snap.state === WORKOUT_STATES.FINISHED || Boolean(detailActivity)) && (
        <ActivitySummaryModal
          snap={snap}
          manager={manager}
          detailActivity={detailActivity}
          onCloseDetail={() => setDetailActivityId(null)}
          onRequestDiscard={() =>
            setConfirmConfig({
              title: tr('Discard Activity?', 'Buang Aktivitas?'),
              desc: tr('This workout has not been saved and will be permanently removed from this device.', 'Latihan ini belum disimpan dan akan dihapus permanen.'),
              acceptLabel: tr('Discard', 'Buang'),
              onAccept: async () => { await manager.discardActivity(); },
            })
          }
          onRequestDeleteHistory={requestDeleteActivity}
        />
      )}

      {structuredSheetOpen && (
        <StructuredSetupSheet
          open={structuredSheetOpen}
          mode={snap.activityMode}
          intervalConfig={snap.intervalConfig}
          tempoConfig={snap.tempoConfig}
          manager={manager}
          onClose={() => setStructuredSheetOpen(false)}
        />
      )}

      <RecoveryDialog recovery={snap.pendingRecovery} onResolve={(action) => void manager.recoverSession(action)} />
      <ConfirmDialog config={confirmConfig} onCancel={() => setConfirmConfig(null)} />
      {settingsOpen && (
        <FeedbackSettingsSheet
          open
          initialTab={settingsInitialTab}
          onClose={() => setSettingsOpen(false)}
          snap={snap}
          manager={manager}
        />
      )}
      {guideOpen && (
        <WelcomeGuideModal
          open={guideOpen}
          isFirstRun={guideIsFirstRun}
          experienceLevel={snap.uiPreferences.experienceLevel ?? 'standard'}
          onSelectExperienceLevel={(level) => void manager.updatePreferences({ experienceLevel: level })}
          onClose={closeGuide}
        />
      )}
      {routeBuilderOpen && (
        <RouteBuilderModal
          open
          isOnline={snap.isOnline}
          isDaylight={isDaylight}
          userPosition={snap.userPosition}
          initialRoute={sharedRouteInitial || guideRoute}
          isSharedPreview={Boolean(sharedRouteInitial)}
          onClose={() => { setRouteBuilderOpen(false); setSharedRouteInitial(null); }}
          onUseRouteForWorkout={(rt) => { setGuideRoute(rt); setRouteBuilderOpen(false); setSharedRouteInitial(null); }}
        />
      )}
      {lapsOpen && <LapListDrawer open onClose={() => setLapsOpen(false)} snap={snap} />}
      {planSheetOpen && (
        <TrainingPlanSheet
          open
          plan={trainingPlan}
          onSelectPlan={handleUpdateTrainingPlan}
          onClose={() => setPlanSheetOpen(false)}
        />
      )}
      {runWalkSheetOpen && (
        <RunWalkSheet
          open
          config={snap.runWalkConfig}
          activities={snap.savedActivities}
          manager={manager}
          onClose={() => setRunWalkSheetOpen(false)}
        />
      )}
      {historyOpen && (
        <SavedHistorySheet
          open
          onClose={() => setHistoryOpen(false)}
          activities={snap.savedActivities}
          onSelectActivity={(act) => { setHistoryOpen(false); setDetailActivityId(act.id); }}
          onRequestDelete={requestDeleteActivity}
        />
      )}
    </div>
  );
}
