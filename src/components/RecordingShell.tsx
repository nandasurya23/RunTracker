'use client';

import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { ACCURACY_LEVELS, GPS_ERROR_CODES } from '@/engines/gps-engine';
import { parseGpxRouteXml, type ImportedGpxRoute } from '@/engines/gpx-importer';
import {
  WORKOUT_STATES,
  type SavedActivityRecord,
  type WorkoutSnapshot,
} from '@/engines/workout-manager';
import { useWorkout } from '@/hooks/useWorkout';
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

const AUTO_LOCK_IDLE_MS = 15000;
const MAX_GPX_FILE_BYTES = 5 * 1024 * 1024;
const GUIDE_SEEN_STORAGE_KEY = 'paceline_guide_seen_v1';

const WelcomeGuideModal = dynamic(() => import('@/components/WelcomeGuideModal').then((m) => m.WelcomeGuideModal), { ssr: false });
const LapListDrawer = dynamic(() => import('@/components/LapListDrawer').then((m) => m.LapListDrawer), { ssr: false });
const FeedbackSettingsSheet = dynamic(() => import('@/components/FeedbackSettingsSheet').then((m) => m.FeedbackSettingsSheet), { ssr: false });
const RunWalkSheet = dynamic(() => import('@/components/RunWalkSheet').then((m) => m.RunWalkSheet), { ssr: false });
const StructuredSetupSheet = dynamic(() => import('@/components/StructuredSetupSheet').then((m) => m.StructuredSetupSheet), { ssr: false });
const SavedHistorySheet = dynamic(() => import('@/components/SavedHistorySheet').then((m) => m.SavedHistorySheet), { ssr: false });
const ActivitySummaryModal = dynamic(() => import('@/components/ActivitySummaryModal').then((m) => m.ActivitySummaryModal), { ssr: false });

function computeWarningMessage(snap: WorkoutSnapshot): string | null {
  if (!snap.storageStatus.available && snap.storageStatus.lastError) {
    return snap.storageStatus.lastError.message;
  }
  if (snap.storageStatus.status === 'error' && snap.storageStatus.lastError) {
    return snap.storageStatus.lastError.message;
  }
  if (snap.state === WORKOUT_STATES.RECORDING && snap.wakeLockNotice) {
    return snap.wakeLockNotice;
  }
  if (
    snap.gpsError &&
    (snap.gpsError.code === GPS_ERROR_CODES.POSITION_UNAVAILABLE ||
      snap.gpsError.code === GPS_ERROR_CODES.TIMEOUT) &&
    snap.state !== WORKOUT_STATES.IDLE
  ) {
    return snap.gpsError.message;
  }
  if (
    snap.gpsStale &&
    (snap.state === WORKOUT_STATES.RECORDING || snap.state === WORKOUT_STATES.READY)
  ) {
    return 'GPS signal stalled (15s+). Reconnecting... Ensure open sky & Precise Location ON.';
  }
  if (
    snap.state === WORKOUT_STATES.IDLE &&
    snap.gpsPermissionStatus === 'acquiring' &&
    typeof snap.accuracyMeters === 'number' &&
    Number.isFinite(snap.accuracyMeters)
  ) {
    return `GPS accuracy is still coarse (±${Math.round(snap.accuracyMeters)}m). Move to an open area until accuracy is ≤ 35m.`;
  }
  if (snap.state === WORKOUT_STATES.READY && snap.accuracyLevel === ACCURACY_LEVELS.POOR) {
    return `GPS accuracy is weak (±${Math.round(snap.accuracyMeters ?? 0)}m). Moving to an open area improves accuracy.`;
  }
  return null;
}

export function RecordingShell() {
  const { snap, manager } = useWorkout();

  const [isScreenLocked, setIsScreenLocked] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [lapsOpen, setLapsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [runWalkSheetOpen, setRunWalkSheetOpen] = useState(false);
  const [structuredSheetOpen, setStructuredSheetOpen] = useState(false);
  const [detailActivityId, setDetailActivityId] = useState<string | null>(null);
  const [dismissedBannerKey, setDismissedBannerKey] = useState<string | null>(null);
  const [confirmConfig, setConfirmConfig] = useState<ConfirmModalConfig | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideRoute, setGuideRoute] = useState<ImportedGpxRoute | null>(null);
  const [gpxError, setGpxError] = useState<string | null>(null);
  const [inAppBrowserHint, setInAppBrowserHint] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (window.localStorage.getItem(GUIDE_SEEN_STORAGE_KEY) !== '1') {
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
      meta.setAttribute('content', isScreenLocked ? '#000000' : isDaylight ? '#f3f5f8' : '#0b0d10');
    }
  }, [isDaylight, isScreenLocked]);

  useEffect(() => {
    if (snap && snap.state !== WORKOUT_STATES.RECORDING && isScreenLocked) {
      setIsScreenLocked(false);
    }
  }, [snap, isScreenLocked]);

  const openLaps = useCallback(() => setLapsOpen(true), []);
  const lockScreen = useCallback(() => setIsScreenLocked(true), []);
  const unlockScreen = useCallback(() => setIsScreenLocked(false), []);
  const openRunWalkSheet = useCallback(() => setRunWalkSheetOpen(true), []);
  const openStructuredSheet = useCallback(() => setStructuredSheetOpen(true), []);
  const closeGuide = useCallback(() => {
    setGuideOpen(false);
    try { window.localStorage.setItem(GUIDE_SEEN_STORAGE_KEY, '1'); } catch { /* ignore */ }
  }, []);
  const selectRecordTab = useCallback(() => { setHistoryOpen(false); setGuideOpen(false); setSettingsOpen(false); }, []);
  const selectActivityTab = useCallback(() => { setGuideOpen(false); setSettingsOpen(false); setHistoryOpen(true); }, []);
  const selectGuideTab = useCallback(() => { setHistoryOpen(false); setSettingsOpen(false); setGuideOpen(true); }, []);
  const selectSettingsTab = useCallback(() => { setHistoryOpen(false); setGuideOpen(false); setSettingsOpen(true); }, []);
  const requestPausedFinish = useCallback(() => {
    setConfirmConfig({
      title: 'Finish Workout?',
      desc: 'You will enter the activity summary screen where you can save or discard this workout.',
      acceptLabel: 'Finish',
      onAccept: () => { manager?.finishWorkout(); },
    });
  }, [manager]);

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
    guideOpen ||
      settingsOpen ||
      lapsOpen ||
      historyOpen ||
      runWalkSheetOpen ||
      structuredSheetOpen ||
      confirmConfig ||
      snap?.pendingRecovery ||
      snap?.state === WORKOUT_STATES.FINISHED ||
      detailActivityId
  );

  useEffect(() => {
    if (!anyModalOpen || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (confirmConfig) setConfirmConfig(null);
      else if (guideOpen) closeGuide();
      else if (runWalkSheetOpen) setRunWalkSheetOpen(false);
      else if (structuredSheetOpen) setStructuredSheetOpen(false);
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
    runWalkSheetOpen,
    structuredSheetOpen,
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
    ? snap.savedActivities.find((a) => a.id === detailActivityId) || null
    : null;

  const warningText = gpxError || computeWarningMessage(snap);
  const banner = snap.bannerNotice;
  const bannerKey = banner ? `${banner.eventType}:${banner.title}:${banner.detail}` : null;
  const showBanner = Boolean(banner && bannerKey !== dismissedBannerKey);

  const shellClasses = [
    'app-shell',
    isFocusMetrics ? 'focus-metrics' : '',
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
      />

      <div className="paused-banner" hidden={snap.state !== WORKOUT_STATES.PAUSED}>
        <i className="ri-pause-circle-fill" aria-hidden="true" />
        <span>
          {snap.isAutoPaused
            ? 'AUTO-PAUSED — START MOVING TO RESUME'
            : 'PAUSED — RECORDING PAUSED'}
        </span>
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

      <div className="warning-strip" hidden={!inAppBrowserHint}>
        <i className="ri-external-link-line" aria-hidden="true" />
        <span>
          Opened in an in-app browser. Tap ⋯ and choose <strong>Open in Safari / Chrome</strong>{' '}
          for full GPS, Wake Lock &amp; Story downloads.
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

      <div className="warning-strip" hidden={!warningText}>
        <i className="ri-alert-line" aria-hidden="true" />
        <span>{warningText}</span>
      </div>

      <ModeAndIntervalControls
        snap={snap}
        manager={manager}
        onOpenRunWalkSheet={openRunWalkSheet}
        onOpenStructuredSheet={openStructuredSheet}
      />

      <RouteMapView
        snap={snap}
        manager={manager}
        guideRoute={guideRoute}
        onImportGpxFile={handleImportGpxFile}
        onClearGuideRoute={handleClearGuideRoute}
      />

      <MetricsGrid snap={snap} manager={manager} />

      <ActionControls
        snap={snap}
        manager={manager}
        isScreenLocked={isScreenLocked}
        onUnlockScreen={unlockScreen}
        onRequestPausedFinish={requestPausedFinish}
      />

      <BottomNavBar
        visible={snap.state === WORKOUT_STATES.IDLE || snap.state === WORKOUT_STATES.READY}
        activeTab={(historyOpen ? 'activity' : guideOpen ? 'guide' : settingsOpen ? 'settings' : 'record') as NavTabId}
        activityCount={snap.savedActivities.length}
        onSelectRecord={selectRecordTab}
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
              title: 'Discard Activity?',
              desc: 'This workout has not been saved and will be permanently removed from this device.',
              acceptLabel: 'Discard',
              onAccept: async () => {
                await manager.discardActivity();
              },
            })
          }
          onRequestDeleteHistory={(activityId) =>
            setConfirmConfig({
              title: 'Delete Saved Activity?',
              desc: 'This saved workout will be permanently removed from local storage.',
              acceptLabel: 'Delete',
              onAccept: async () => {
                await manager.deleteSavedActivity(activityId);
                if (detailActivityId === activityId) {
                  setDetailActivityId(null);
                }
              },
            })
          }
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

      <RecoveryDialog
        recovery={snap.pendingRecovery}
        onResolve={(action) => void manager.recoverSession(action)}
      />

      <ConfirmDialog config={confirmConfig} onCancel={() => setConfirmConfig(null)} />

      {settingsOpen && (
        <FeedbackSettingsSheet
          open
          onClose={() => setSettingsOpen(false)}
          snap={snap}
          manager={manager}
        />
      )}

      {guideOpen && <WelcomeGuideModal open={guideOpen} onClose={closeGuide} />}

      {lapsOpen && (
        <LapListDrawer open onClose={() => setLapsOpen(false)} snap={snap} />
      )}

      {runWalkSheetOpen && (
        <RunWalkSheet
          open
          config={snap.runWalkConfig}
          manager={manager}
          onClose={() => setRunWalkSheetOpen(false)}
        />
      )}

      {historyOpen && (
        <SavedHistorySheet
          open
          onClose={() => setHistoryOpen(false)}
          activities={snap.savedActivities}
          onSelectActivity={(act) => {
            setHistoryOpen(false);
            setDetailActivityId(act.id);
          }}
          onRequestDelete={(activityId) =>
            setConfirmConfig({
              title: 'Delete Saved Activity?',
              desc: 'This saved workout will be permanently removed from local storage.',
              acceptLabel: 'Delete',
              onAccept: async () => {
                await manager.deleteSavedActivity(activityId);
                if (detailActivityId === activityId) {
                  setDetailActivityId(null);
                }
              },
            })
          }
        />
      )}
    </div>
  );
}
