'use client';

import { memo } from 'react';
import { ACCURACY_LEVELS } from '@/engines/gps-engine';
import { ACTIVITY_MODES } from '@/engines/interval-guide';
import { WORKOUT_STATES, type WorkoutSnapshot } from '@/engines/workout-manager';
import { BrandLogo } from '@/components/BrandLogo';
import { useI18n } from '@/lib/i18n';

interface TopStatusBarProps {
  snap: WorkoutSnapshot;
  isScreenLocked: boolean;
  onOpenLaps: () => void;
  onLockScreen: () => void;
  onOpenSettings: () => void;
}

function getGpsSignalMeta(
  snap: WorkoutSnapshot,
  tr: (en: string, id: string) => string
): {
  cls: string;
  shortText: string;
  label: string;
} {
  if (!snap.gpsSupported || snap.gpsPermissionStatus === 'denied') {
    return {
      cls: 'gps-status-indicator signal-off',
      shortText: tr('GPS OFF', 'GPS MATI'),
      label:
        snap.gpsPermissionStatus === 'denied'
          ? tr('GPS Permission Denied', 'Izin GPS Ditolak')
          : tr('GPS Unavailable', 'GPS Tidak Tersedia'),
    };
  }
  if (snap.gpsStale) {
    return {
      cls: 'gps-status-indicator signal-poor',
      shortText: tr('GPS WEAK', 'GPS LEMAH'),
      label: tr('GPS Signal Weak', 'Sinyal GPS Lemah'),
    };
  }
  if (snap.gpsError && snap.accuracyMeters === null) {
    return {
      cls: 'gps-status-indicator signal-searching',
      shortText: 'GPS …',
      label: tr('Searching GPS Signal', 'Mencari Sinyal GPS'),
    };
  }
  const accSuffix =
    typeof snap.accuracyMeters === 'number' && Number.isFinite(snap.accuracyMeters)
      ? ` ±${Math.round(snap.accuracyMeters)}m`
      : '';
  switch (snap.accuracyLevel) {
    case ACCURACY_LEVELS.GOOD:
      return {
        cls: 'gps-status-indicator signal-good',
        shortText: `GPS${accSuffix}`,
        label: tr('GPS Signal Strong', 'Sinyal GPS Kuat'),
      };
    case ACCURACY_LEVELS.FAIR:
      return {
        cls: 'gps-status-indicator signal-fair',
        shortText: `GPS${accSuffix}`,
        label: tr('GPS Signal Fair', 'Sinyal GPS Cukup'),
      };
    case ACCURACY_LEVELS.POOR:
      return {
        cls: 'gps-status-indicator signal-poor',
        shortText: `GPS${accSuffix}`,
        label: tr('GPS Signal Weak', 'Sinyal GPS Lemah'),
      };
    default:
      return {
        cls: 'gps-status-indicator signal-searching',
        shortText: 'GPS …',
        label: tr('Searching GPS Signal', 'Mencari Sinyal GPS'),
      };
  }
}

function TopStatusBarBase({
  snap,
  isScreenLocked,
  onOpenLaps,
  onLockScreen,
  onOpenSettings,
}: TopStatusBarProps) {
  const { lang, setLang, tr } = useI18n();
  const hasSession =
    snap.state === WORKOUT_STATES.RECORDING || snap.state === WORKOUT_STATES.PAUSED;
  const isRecording = snap.state === WORKOUT_STATES.RECORDING;
  const isPaused = snap.state === WORKOUT_STATES.PAUSED;
  const signalMeta = getGpsSignalMeta(snap, tr);

  const lapCount =
    snap.activityMode === ACTIVITY_MODES.RUN_WALK ||
    snap.activityMode === ACTIVITY_MODES.INTERVAL ||
    snap.activityMode === ACTIVITY_MODES.TEMPO
      ? (snap.intervalSplits || []).length
      : snap.laps.length;

  return (
    <header className="top-bar">
      <div className="top-bar-slot top-bar-slot-left">
        {!hasSession && (
          <div className="lang-switch" role="group" aria-label={tr('App language', 'Bahasa aplikasi')}>
            <button
              type="button"
              className="lang-btn"
              aria-pressed={lang === 'id'}
              onClick={() => setLang('id')}
            >
              ID
            </button>
            <button
              type="button"
              className="lang-btn"
              aria-pressed={lang === 'en'}
              onClick={() => setLang('en')}
            >
              EN
            </button>
          </div>
        )}
        {isRecording && (
          <span className="pill pill-recording pill-mini">● REC</span>
        )}
        {isPaused && (
          <span className="pill pill-paused pill-mini">
            {snap.isAutoPaused ? tr('⏸ AUTO', '⏸ AUTO-JEDA') : tr('⏸ PAUSED', '⏸ JEDA')}
          </span>
        )}
        {hasSession && (
          <button
            type="button"
            className="chip-btn chip-btn-xs tabular-nums"
            aria-label={tr('View Splits', 'Lihat Split & Lap')}
            onClick={onOpenLaps}
          >
            <i className="ri-flag-line" aria-hidden="true" />
            <span>{lapCount}</span>
          </button>
        )}
      </div>

      <div className="top-bar-brand-center">
        <BrandLogo size={24} showWordmark />
      </div>

      <div className="top-bar-slot top-bar-slot-right">
        <button
          type="button"
          className="icon-btn icon-btn-sm"
          aria-label={tr('Workout settings', 'Pengaturan latihan')}
          title={tr('Settings', 'Pengaturan')}
          hidden={!(hasSession && !isScreenLocked)}
          onClick={onOpenSettings}
        >
          <i className="ri-settings-3-line" aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-btn icon-btn-sm"
          aria-label={tr('Lock touch controls', 'Kunci layar sentuh')}
          title={tr('Touch Lock', 'Kunci Layar')}
          hidden={!(isRecording && !isScreenLocked)}
          onClick={onLockScreen}
        >
          <i className="ri-lock-line" aria-hidden="true" />
        </button>
        <span
          className={`${signalMeta.cls} tabular-nums`}
          role="status"
          aria-label={signalMeta.label}
          title={signalMeta.label}
        >
          <span className="gps-status-dot" aria-hidden="true" />
          <span>{signalMeta.shortText}</span>
        </span>
      </div>
    </header>
  );
}

export const TopStatusBar = memo(TopStatusBarBase, (prev, next) => {
  const a = prev.snap;
  const b = next.snap;
  return (
    prev.isScreenLocked === next.isScreenLocked &&
    prev.onOpenSettings === next.onOpenSettings &&
    a.state === b.state &&
    a.isAutoPaused === b.isAutoPaused &&
    a.activityMode === b.activityMode &&
    a.gpsSupported === b.gpsSupported &&
    a.gpsPermissionStatus === b.gpsPermissionStatus &&
    a.gpsStale === b.gpsStale &&
    a.gpsError === b.gpsError &&
    a.accuracyLevel === b.accuracyLevel &&
    Math.round(a.accuracyMeters ?? -1) === Math.round(b.accuracyMeters ?? -1) &&
    a.laps.length === b.laps.length &&
    (a.intervalSplits?.length || 0) === (b.intervalSplits?.length || 0)
  );
});
