'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { parseGpxRouteXml, type ImportedGpxRoute } from '@/engines/gpx-importer';
import { WORKOUT_STATES, type SavedActivityRecord } from '@/engines/workout-manager';
import { useWorkout } from '@/hooks/useWorkout';
import {
  useAutoScreenLock,
  useEscapeKeyHandler,
  useShellDocumentSync,
} from '@/hooks/useAutoScreenLock';
import {
  computeNextRunRecommendation,
  loadTrainingPlan,
  saveTrainingPlan,
  type NextRunApplyAction,
  type UserTrainingPlanConfig,
} from '@/lib/training-plan';
import {
  decodeCustomWorkoutFromSearch,
  INTERVAL_WORKOUT_PRESETS,
} from '@/engines/structured-guide';
import { useI18n } from '@/lib/i18n';
import { decodeSharedRouteFromSearch } from '@/lib/route-builder-codec';
import {
  extractShortRouteCodeFromSearch,
  fetchShortRoute,
} from '@/lib/route-shortlink-client';
import {
  fetchStravaStatus,
  getStravaActivityUrl,
  hasGpsRoutePoints,
  syncActivityToStrava,
} from '@/lib/strava-sync';
import { TopStatusBar } from '@/components/TopStatusBar';
import { BottomNavBar, type NavTabId } from '@/components/BottomNavBar';
import { ModeAndIntervalControls } from '@/components/ModeAndIntervalControls';
import { RouteMapView } from '@/components/RouteMapView';
import { MetricsGrid } from '@/components/MetricsGrid';
import { ActionControls } from '@/components/ActionControls';
import { RecordingAlerts } from '@/components/RecordingAlerts';
import { RecordingOverlays } from '@/components/RecordingOverlays';
import { AppSplashScreen } from '@/components/AppSplashScreen';
import type { ConfirmModalConfig } from '@/components/DialogsAndOverlays';

const MAX_GPX_FILE_BYTES = 5 * 1024 * 1024;
const GUIDE_SEEN_STORAGE_KEY = 'paceline_guide_seen_v1';
const STRAVA_AUTO_SYNC_DELAY_SEC = 4;

type StravaBannerState =
  | { kind: 'notice'; tone: 'success' | 'error' | 'neutral'; text: string; activityId?: number | null }
  | { kind: 'countdown'; secondsLeft: number }
  | { kind: 'uploading' };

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
  const [loadingSharedRoute, setLoadingSharedRoute] = useState(false);
  const sharedRouteHandledRef = useRef(false);

  // Set loading state synchronously before first paint when arriving via /r/[code] -> /?r=[code]
  // so the Paceline recording UI never flashes and SSR hydration stays 100% clean.
  useLayoutEffect(() => {
    if (
      extractShortRouteCodeFromSearch(window.location.search) ||
      decodeSharedRouteFromSearch(window.location.search)
    ) {
      setLoadingSharedRoute(true);
    }
  }, []);
  const [guideRoute, setGuideRoute] = useState<ImportedGpxRoute | null>(null);
  const [gpxError, setGpxError] = useState<string | null>(null);
  const [recoveryNoticeDismissed, setRecoveryNoticeDismissed] = useState(false);
  const [trainingPlan, setTrainingPlan] = useState<UserTrainingPlanConfig>(() => loadTrainingPlan());
  const [planSheetOpen, setPlanSheetOpen] = useState(false);
  const [appliedHint, setAppliedHint] = useState(false);
  const [inAppBrowserHint, setInAppBrowserHint] = useState(false);
  const [globalAnnouncement, setGlobalAnnouncement] = useState<{
    id: string;
    en: string;
    version: string;
  } | null>(null);
  const [stravaBanner, setStravaBanner] = useState<StravaBannerState | null>(null);
  const appliedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stravaTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stravaIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (appliedTimerRef.current) clearTimeout(appliedTimerRef.current);
    };
  }, []);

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
      manager.setRunIntent(action.runIntent ?? 'general');
      if (action.runWalkConfig) {
        await manager.updateRunWalkConfig(action.runWalkConfig);
      }
      if (action.intervalPresetId) {
        const preset = (
          INTERVAL_WORKOUT_PRESETS as Record<
            string,
            Partial<Parameters<typeof manager.updateIntervalConfig>[0]> | undefined
          >
        )[action.intervalPresetId];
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
      if (appliedTimerRef.current) clearTimeout(appliedTimerRef.current);
      appliedTimerRef.current = setTimeout(() => setAppliedHint(false), 2200);
    },
    [manager]
  );

  useEffect(() => {
    if (typeof window === 'undefined' || sharedRouteHandledRef.current) return;
    const shared = decodeSharedRouteFromSearch(window.location.search);
    if (shared) {
      sharedRouteHandledRef.current = true;
      setSharedRouteInitial(shared);
      setRouteBuilderOpen(true);
      setGuideOpen(false);
      setLoadingSharedRoute(false);
      return;
    }

    const shortCode = extractShortRouteCodeFromSearch(window.location.search);
    if (!shortCode) {
      setLoadingSharedRoute(false);
      return;
    }

    let cancelled = false;
    setLoadingSharedRoute(true);
    setGuideOpen(false);
    void fetchShortRoute(shortCode).then((route) => {
      if (cancelled) return;
      sharedRouteHandledRef.current = true;
      if (!route) {
        setLoadingSharedRoute(false);
        setGpxError(
          tr(
            'Could not open shared route link (not found or offline).',
            'Link rute tidak dapat dibuka (tidak ditemukan atau sedang offline).'
          )
        );
        return;
      }
      setSharedRouteInitial(route);
      setRouteBuilderOpen(true);
      setLoadingSharedRoute(false);
    });
    return () => {
      cancelled = true;
    };
  }, [tr]);

  useEffect(() => {
    if (typeof window === 'undefined' || !manager) return;
    const sharedWorkout = decodeCustomWorkoutFromSearch(window.location.search);
    if (sharedWorkout) {
      void manager
        .setActivityMode('interval')
        .then(() => manager.updateIntervalConfig({ customSteps: sharedWorkout }));
      setGuideOpen(false);
    }
  }, [manager]);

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
        extractShortRouteCodeFromSearch(window.location.search) ||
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
    if (/Barcelona|Threads|Instagram|WhatsApp|FBAN|FBAV|Line\/|TikTok/i.test(ua)) {
      setInAppBrowserHint(true);
    }

    if (navigator.onLine !== false) {
      void fetch('/api/app-config', { method: 'GET', cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          const ann = data?.announcement;
          if (!ann?.enabled || (!ann.id && !ann.en)) return;
          const version = String(ann.updatedAt || `${ann.id}|${ann.en}`);
          try {
            if (window.localStorage.getItem('paceline_dismissed_announcement') === version) {
              return;
            }
          } catch {
            // Ignore storage errors
          }
          setGlobalAnnouncement({
            id: typeof ann.id === 'string' ? ann.id : '',
            en: typeof ann.en === 'string' ? ann.en : '',
            version,
          });
        })
        .catch(() => {
          // Non-critical online notice
        });
    }

    const params = new URLSearchParams(window.location.search);
    const stravaResult = params.get('strava');
    if (stravaResult) {
      params.delete('strava');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);

      const messageMap: Record<string, string> = {
        connected: tr('Connected to Strava. Saved GPS runs will auto-sync.', 'Terhubung ke Strava. Lari GPS tersimpan akan auto-sync.'),
        denied: tr('Strava connection was cancelled.', 'Koneksi Strava dibatalkan.'),
        missing_scope: tr('Strava permission "Upload activities" is required.', 'Izin Strava "Unggah aktivitas" diperlukan.'),
        athlete_limit: tr(
          'Strava auto-sync slots are temporarily full while our capacity increase is under review. You can still export TCX/GPX to upload manually.',
          'Kuota auto-sync Strava sementara penuh (sedang proses penambahan kapasitas). Kamu tetap bisa ekspor file TCX/GPX untuk unggah manual ke Strava.'
        ),
        rate_limited: tr('Strava rate limit reached. Try again later.', 'Batas API Strava tercapai. Coba lagi nanti.'),
        not_configured: tr('Strava sync is not configured on this server.', 'Sinkronisasi Strava belum dikonfigurasi di server ini.'),
      };
      setStravaBanner({
        kind: 'notice',
        tone: stravaResult === 'connected' ? 'success' : stravaResult === 'denied' ? 'neutral' : 'error',
        text: messageMap[stravaResult] || tr('Could not connect to Strava. Please try again.', 'Gagal menghubungkan Strava. Silakan coba lagi.'),
      });
      if (stravaTimerRef.current) clearTimeout(stravaTimerRef.current);
      stravaTimerRef.current = setTimeout(() => setStravaBanner(null), 6000);
    }
  }, [tr]);

  useEffect(() => {
    return () => {
      if (stravaTimerRef.current) clearTimeout(stravaTimerRef.current);
      if (stravaIntervalRef.current) clearInterval(stravaIntervalRef.current);
    };
  }, []);

  const cancelPendingStravaAutoSync = useCallback(() => {
    if (stravaIntervalRef.current) {
      clearInterval(stravaIntervalRef.current);
      stravaIntervalRef.current = null;
    }
    if (stravaTimerRef.current) {
      clearTimeout(stravaTimerRef.current);
      stravaTimerRef.current = null;
    }
    setStravaBanner(null);
  }, []);

  const handleActivitySaved = useCallback(
    (activity: SavedActivityRecord) => {
      if (!manager || !hasGpsRoutePoints(activity)) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

      void fetchStravaStatus().then((status) => {
        if (!status.configured || !status.connected) return;

        cancelPendingStravaAutoSync();
        let remaining = STRAVA_AUTO_SYNC_DELAY_SEC;
        setStravaBanner({ kind: 'countdown', secondsLeft: remaining });

        stravaIntervalRef.current = setInterval(() => {
          remaining -= 1;
          if (remaining > 0) {
            setStravaBanner({ kind: 'countdown', secondsLeft: remaining });
            return;
          }
          if (stravaIntervalRef.current) {
            clearInterval(stravaIntervalRef.current);
            stravaIntervalRef.current = null;
          }
          setStravaBanner({ kind: 'uploading' });
          void syncActivityToStrava(activity).then(async (outcome) => {
            await manager.updateSavedActivityMetadata(activity.id, { stravaSync: outcome.meta });
            if (outcome.ok) {
              setStravaBanner({
                kind: 'notice',
                tone: 'success',
                text: tr('Synced to Strava', 'Tersinkron ke Strava'),
                activityId: outcome.meta.activityId ?? null,
              });
            } else {
              setStravaBanner({
                kind: 'notice',
                tone: 'error',
                text: outcome.reconnectRequired
                  ? tr('Strava session expired. Reconnect in Settings.', 'Sesi Strava kedaluwarsa. Hubungkan ulang di Pengaturan.')
                  : tr('Strava sync failed — retry anytime in History.', 'Gagal sync Strava — coba lagi di Riwayat.'),
              });
            }
            if (stravaTimerRef.current) clearTimeout(stravaTimerRef.current);
            stravaTimerRef.current = setTimeout(() => setStravaBanner(null), 6500);
          });
        }, 1000);
      });
    },
    [manager, cancelPendingStravaAutoSync, tr]
  );

  const isDaylight = Boolean(snap?.uiPreferences?.daylightMode);
  const isFocusMetrics = Boolean(snap?.uiPreferences?.focusMetricsMode);
  const autoLockEnabled = snap?.uiPreferences?.autoLockEnabled !== false;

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
    try {
      window.localStorage.setItem(GUIDE_SEEN_STORAGE_KEY, '1');
    } catch {
      /* ignore */
    }
  }, []);
  const closeAllTabs = useCallback(() => {
    setRouteBuilderOpen(false);
    setHistoryOpen(false);
    setGuideOpen(false);
    setSettingsOpen(false);
    setPlanSheetOpen(false);
  }, []);
  const selectRecordTab = closeAllTabs;
  const selectRouteTab = useCallback(() => { closeAllTabs(); setSharedRouteInitial(null); setRouteBuilderOpen(true); }, [closeAllTabs]);
  const selectActivityTab = useCallback(() => { closeAllTabs(); setHistoryOpen(true); }, [closeAllTabs]);
  const selectGuideTab = useCallback(() => { closeAllTabs(); setGuideIsFirstRun(false); setGuideOpen(true); }, [closeAllTabs]);
  const selectSettingsTab = useCallback(() => { closeAllTabs(); setSettingsInitialTab('audio'); setSettingsOpen(true); }, [closeAllTabs]);
  const openCoachSettings = useCallback((tab: 'audio' | 'workout') => {
    closeAllTabs();
    setSettingsInitialTab(tab);
    setSettingsOpen(true);
  }, [closeAllTabs]);

  // Stable callbacks to preserve React.memo on RecordingAlerts & RecordingOverlays across 1 Hz ticks
  const dismissInAppHint = useCallback(() => setInAppBrowserHint(false), []);
  const openPlanSheet = useCallback(() => setPlanSheetOpen(true), []);
  const dismissNextRun = useCallback(() => setRecoveryNoticeDismissed(true), []);
  const dismissGpxError = useCallback(() => setGpxError(null), []);
  const recoverAudio = useCallback(() => {
    manager?.recoverAudio();
  }, [manager]);
  const applyNextRunAction = useCallback(
    (action: NextRunApplyAction) => {
      void handleApplyNextRun(action);
    },
    [handleApplyNextRun]
  );
  const closeDetail = useCallback(() => setDetailActivityId(null), []);
  const selectDetailActivity = useCallback((act: SavedActivityRecord) => {
    setHistoryOpen(false);
    setDetailActivityId(act.id);
  }, []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const closeRouteBuilder = useCallback(() => {
    setRouteBuilderOpen(false);
    setSharedRouteInitial(null);
  }, []);
  const useRouteForWorkout = useCallback((rt: ImportedGpxRoute) => {
    setGuideRoute(rt);
    setRouteBuilderOpen(false);
    setSharedRouteInitial(null);
  }, []);
  const closeLaps = useCallback(() => setLapsOpen(false), []);
  const closePlanSheet = useCallback(() => setPlanSheetOpen(false), []);
  const closeRunWalkSheet = useCallback(() => setRunWalkSheetOpen(false), []);
  const closeStructuredSheet = useCallback(() => setStructuredSheetOpen(false), []);
  const closeHistory = useCallback(() => setHistoryOpen(false), []);

  const requestDeleteActivity = useCallback(
    (activityId: string) => {
      setConfirmConfig({
        title: tr('Delete Saved Activity?', 'Hapus Aktivitas Tersimpan?'),
        desc: tr(
          'This saved workout will be permanently removed from local storage.',
          'Aktivitas ini akan dihapus permanen dari penyimpanan HP.'
        ),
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
      desc: tr(
        'You will enter the activity summary screen where you can save or discard this workout.',
        'Kamu akan masuk ke halaman ringkasan untuk menyimpan atau membuang sesi ini.'
      ),
      acceptLabel: tr('Finish', 'Selesai'),
      onAccept: () => {
        manager?.finishWorkout();
      },
    });
  }, [manager, tr]);

  const handleImportGpxFile = useCallback((file: File) => {
    setGpxError(null);
    if (file.size > MAX_GPX_FILE_BYTES) {
      setGpxError(tr('GPX file is too large (max 5 MB).', 'File GPX terlalu besar (maks 5 MB).'));
      return;
    }
    file
      .text()
      .then((xml) => {
        const res = parseGpxRouteXml(xml, file.name);
        if (res.ok && res.route) {
          setGuideRoute(res.route);
        } else {
          setGpxError(res.error || tr('Could not read GPX file.', 'File GPX tidak dapat dibaca.'));
        }
      })
      .catch(() => {
        setGpxError(tr('Failed to read selected GPX file.', 'Gagal membaca file GPX yang dipilih.'));
      });
  }, [tr]);

  const handleClearGuideRoute = useCallback(() => {
    setGuideRoute(null);
    setGpxError(null);
  }, []);

  useEffect(() => {
    if (!snap?.bannerNotice && dismissedBannerKey !== null) {
      setDismissedBannerKey(null);
    }
  }, [snap?.bannerNotice, dismissedBannerKey]);

  const pendingRecovery = snap?.pendingRecovery;
  const anyModalOpen = Boolean(
    guideOpen ||
      routeBuilderOpen ||
      settingsOpen ||
      lapsOpen ||
      historyOpen ||
      runWalkSheetOpen ||
      structuredSheetOpen ||
      planSheetOpen ||
      confirmConfig ||
      pendingRecovery ||
      snap?.state === WORKOUT_STATES.FINISHED ||
      detailActivityId
  );

  useShellDocumentSync(isDaylight, isScreenLocked, anyModalOpen);

  const handleEscape = useCallback(() => {
    if (pendingRecovery) return;
    if (confirmConfig) setConfirmConfig(null);
    else if (guideOpen) closeGuide();
    else if (routeBuilderOpen) {
      setRouteBuilderOpen(false);
      setSharedRouteInitial(null);
    } else if (runWalkSheetOpen) setRunWalkSheetOpen(false);
    else if (structuredSheetOpen) setStructuredSheetOpen(false);
    else if (planSheetOpen) setPlanSheetOpen(false);
    else if (settingsOpen) setSettingsOpen(false);
    else if (lapsOpen) setLapsOpen(false);
    else if (historyOpen) setHistoryOpen(false);
    else if (detailActivityId) setDetailActivityId(null);
  }, [
    pendingRecovery,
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

  useEscapeKeyHandler(anyModalOpen, handleEscape);

  useAutoScreenLock({
    isRecording: snap?.state === WORKOUT_STATES.RECORDING,
    autoLockEnabled,
    isScreenLocked,
    anyModalOpen,
    onLock: lockScreen,
  });

  if (loadingSharedRoute || !snap || !manager) {
    return (
      <AppSplashScreen
        label={
          loadingSharedRoute
            ? tr('Loading route…', 'Memuat rute…')
            : tr('Loading PACELINE…', 'Memuat PACELINE…')
        }
      />
    );
  }

  const detailActivity: SavedActivityRecord | null = detailActivityId
    ? loadedDetailActivity?.id === detailActivityId
      ? loadedDetailActivity
      : snap.savedActivities.find((a) => a.id === detailActivityId) || null
    : null;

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

      {globalAnnouncement && snap.state !== WORKOUT_STATES.RECORDING && (
        <div className="shell-alerts">
          <div className="warning-strip warning-strip-between" role="status">
            <span>
              <i className="ri-megaphone-line" aria-hidden="true" />{' '}
              {tr(
                globalAnnouncement.en || globalAnnouncement.id,
                globalAnnouncement.id || globalAnnouncement.en
              )}
            </span>
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              aria-label={tr('Dismiss announcement', 'Tutup pengumuman')}
              onClick={() => {
                try {
                  window.localStorage.setItem('paceline_dismissed_announcement', globalAnnouncement.version);
                } catch {
                  // Ignore storage errors
                }
                setGlobalAnnouncement(null);
              }}
            >
              <i className="ri-close-line" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <RecordingAlerts
        snap={snap}
        isCoPilotSession={isCoPilotSession}
        inAppBrowserHint={inAppBrowserHint}
        showNextRunCard={showNextRunCard}
        nextRunRec={nextRunRec}
        trainingPlan={trainingPlan}
        appliedHint={appliedHint}
        gpxError={gpxError}
        dismissedBannerKey={dismissedBannerKey}
        onDismissInAppHint={dismissInAppHint}
        onApplyNextRun={applyNextRunAction}
        onOpenPlanSheet={openPlanSheet}
        onDismissNextRun={dismissNextRun}
        onDismissGpxError={dismissGpxError}
        onDismissBanner={setDismissedBannerKey}
        onRecoverAudio={recoverAudio}
      />

      {stravaBanner && (
        <div
          className="strava-toast"
          data-tone={stravaBanner.kind === 'notice' ? stravaBanner.tone : 'neutral'}
          role="status"
          aria-live="polite"
        >
          <span className="strava-toast-text">
            {stravaBanner.kind === 'countdown'
              ? tr(
                  `Auto-syncing to Strava in ${stravaBanner.secondsLeft}s...`,
                  `Auto-sync ke Strava dalam ${stravaBanner.secondsLeft} dtk...`
                )
              : stravaBanner.kind === 'uploading'
                ? tr('Syncing activity to Strava...', 'Menyinkronkan aktivitas ke Strava...')
                : stravaBanner.text}
          </span>
          <div className="strava-toast-actions">
            {stravaBanner.kind === 'countdown' && (
              <button
                type="button"
                className="chip-btn chip-btn-sm"
                onClick={cancelPendingStravaAutoSync}
              >
                {tr('Cancel', 'Batal')}
              </button>
            )}
            {stravaBanner.kind === 'notice' && typeof stravaBanner.activityId === 'number' && (
              <a
                href={getStravaActivityUrl(stravaBanner.activityId)}
                target="_blank"
                rel="noopener noreferrer"
                className="chip-btn chip-btn-sm strava-view-link"
              >
                View on Strava
              </a>
            )}
            {stravaBanner.kind === 'notice' && (
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                aria-label={tr('Dismiss', 'Tutup')}
                onClick={() => setStravaBanner(null)}
              >
                <i className="ri-close-line" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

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
        activeTab={
          (routeBuilderOpen
            ? 'route'
            : historyOpen
              ? 'activity'
              : guideOpen
                ? 'guide'
                : settingsOpen
                  ? 'settings'
                  : 'record') as NavTabId
        }
        activityCount={snap.savedActivities.length}
        onSelectRecord={selectRecordTab}
        onSelectRoute={selectRouteTab}
        onSelectActivity={selectActivityTab}
        onSelectGuide={selectGuideTab}
        onSelectSettings={selectSettingsTab}
      />

      <RecordingOverlays
        snap={snap}
        manager={manager}
        isDaylight={isDaylight}
        detailActivity={detailActivity}
        confirmConfig={confirmConfig}
        settingsOpen={settingsOpen}
        settingsInitialTab={settingsInitialTab}
        guideOpen={guideOpen}
        guideIsFirstRun={guideIsFirstRun}
        routeBuilderOpen={routeBuilderOpen}
        sharedRouteInitial={sharedRouteInitial}
        guideRoute={guideRoute}
        lapsOpen={lapsOpen}
        planSheetOpen={planSheetOpen}
        trainingPlan={trainingPlan}
        runWalkSheetOpen={runWalkSheetOpen}
        structuredSheetOpen={structuredSheetOpen}
        historyOpen={historyOpen}
        onCloseDetail={closeDetail}
        onSelectDetailActivity={selectDetailActivity}
        onActivitySaved={handleActivitySaved}
        onActivityMetadataUpdated={setLoadedDetailActivity}
        onSetConfirmConfig={setConfirmConfig}
        onRequestDeleteHistory={requestDeleteActivity}
        onCloseSettings={closeSettings}
        onCloseGuide={closeGuide}
        onCloseRouteBuilder={closeRouteBuilder}
        onUseRouteForWorkout={useRouteForWorkout}
        onCloseLaps={closeLaps}
        onUpdateTrainingPlan={handleUpdateTrainingPlan}
        onClosePlanSheet={closePlanSheet}
        onCloseRunWalkSheet={closeRunWalkSheet}
        onCloseStructuredSheet={closeStructuredSheet}
        onCloseHistory={closeHistory}
      />
    </div>
  );
}
