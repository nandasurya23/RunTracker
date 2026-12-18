'use client';

import { memo } from 'react';
import { ACCURACY_LEVELS, GPS_ERROR_CODES } from '@/engines/gps-engine';
import { WORKOUT_STATES, type WorkoutSnapshot } from '@/engines/workout-manager';
import type {
  NextRunApplyAction,
  NextRunRecommendation,
  UserTrainingPlanConfig,
} from '@/lib/training-plan';
import { useI18n } from '@/lib/i18n';
import { BrandLogo } from '@/components/BrandLogo';
import { NextRunCard } from '@/components/NextRunCard';

export function computeWarningMessage(
  snap: WorkoutSnapshot,
  tr: (en: string, id: string) => string
): string | null {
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
    snap.isTimerOnly &&
    (snap.state === WORKOUT_STATES.RECORDING || snap.state === WORKOUT_STATES.PAUSED)
  ) {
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

export function RecordingSkeleton() {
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

interface RecordingAlertsProps {
  snap: WorkoutSnapshot;
  isCoPilotSession: boolean;
  inAppBrowserHint: boolean;
  showNextRunCard: boolean;
  nextRunRec: NextRunRecommendation | null;
  trainingPlan: UserTrainingPlanConfig;
  appliedHint: boolean;
  gpxError: string | null;
  dismissedBannerKey: string | null;
  onDismissInAppHint: () => void;
  onApplyNextRun: (action: NextRunApplyAction) => void;
  onOpenPlanSheet: () => void;
  onDismissNextRun: () => void;
  onDismissGpxError: () => void;
  onDismissBanner: (key: string | null) => void;
  onRecoverAudio?: () => void;
}

export const RecordingAlerts = memo(function RecordingAlerts({
  snap,
  isCoPilotSession,
  inAppBrowserHint,
  showNextRunCard,
  nextRunRec,
  trainingPlan,
  appliedHint,
  gpxError,
  dismissedBannerKey,
  onDismissInAppHint,
  onApplyNextRun,
  onOpenPlanSheet,
  onDismissNextRun,
  onDismissGpxError,
  onDismissBanner,
  onRecoverAudio,
}: RecordingAlertsProps) {
  const { tr } = useI18n();
  const warningText = gpxError || computeWarningMessage(snap, tr);
  const audioHealth = snap.feedbackCapabilities?.audioHealth;
  const audioNeedsRecovery =
    snap.state === WORKOUT_STATES.RECORDING &&
    (snap.feedbackPreferences.audioEnabled || snap.feedbackPreferences.voiceEnabled) &&
    (audioHealth === 'interrupted' ||
      (audioHealth === 'suspended' && snap.feedbackCapabilities.audioUnlocked));
  const banner = snap.bannerNotice;
  const bannerKey = banner ? `${banner.eventType}:${banner.title}:${banner.detail}` : null;
  const showBanner = Boolean(banner && bannerKey !== dismissedBannerKey);

  return (
    <>
      <div className="shell-alerts">
        <div className="paused-banner" hidden={snap.state !== WORKOUT_STATES.PAUSED}>
          <i className="ri-pause-circle-fill" aria-hidden="true" />
          <span>
            {snap.isAutoPaused
              ? tr('AUTO-PAUSED — START MOVING TO RESUME', 'JEDA OTOMATIS — BERGERAK UNTUK LANJUT')
              : tr('WORKOUT PAUSED', 'SESI DIJEDA')}
          </span>
        </div>

        <div className="pwa-tip-row" hidden={!isCoPilotSession}>
          <span>
            <i className="ri-headphone-line" aria-hidden="true" />{' '}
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
            aria-label={tr('Dismiss browser notice', 'Tutup pemberitahuan browser')}
            onClick={onDismissInAppHint}
          >
            <i className="ri-close-line" aria-hidden="true" />
          </button>
        </div>

        {showNextRunCard && nextRunRec && (
          <NextRunCard
            recommendation={nextRunRec}
            trainingPlan={trainingPlan}
            appliedHint={appliedHint}
            onApply={onApplyNextRun}
            onOpenPlanSheet={onOpenPlanSheet}
            onDismiss={onDismissNextRun}
          />
        )}

        <div className="warning-strip" hidden={!audioNeedsRecovery}>
          <i className="ri-volume-mute-line" aria-hidden="true" />
          <span>
            {tr(
              'Audio Coach paused by system. Tap to resume audio.',
              'Audio Coach dijeda sistem. Ketuk untuk mengaktifkan suara lagi.'
            )}
          </span>
          {onRecoverAudio && (
            <button
              type="button"
              className="setting-pill-btn"
              onClick={onRecoverAudio}
            >
              {tr('Resume', 'Aktifkan')}
            </button>
          )}
        </div>

        <div className="warning-strip" hidden={!warningText}>
          <i className="ri-alert-line" aria-hidden="true" />
          <span>{warningText}</span>
          {gpxError && (
            <button
              type="button"
              className="banner-close"
              aria-label={tr('Dismiss GPX error', 'Tutup pesan error GPX')}
              onClick={onDismissGpxError}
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
          onClick={() => onDismissBanner(bannerKey)}
        >
          <i className="ri-close-line" aria-hidden="true" />
        </button>
      </div>
    </>
  );
});
