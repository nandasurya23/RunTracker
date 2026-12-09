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
}

function getGpsSignalMeta(snap: WorkoutSnapshot): {
  cls: string;
  icon: string;
  label: string;
} {
  if (!snap.gpsSupported || snap.gpsPermissionStatus === 'denied') {
    return {
      cls: 'gps-signal-btn signal-off',
      icon: 'ri-signal-wifi-off-line',
      label: snap.gpsPermissionStatus === 'denied' ? 'GPS Permission Denied' : 'GPS Unavailable',
    };
  }
  if (snap.gpsStale) {
    return {
      cls: 'gps-signal-btn signal-poor',
      icon: 'ri-signal-wifi-error-line',
      label: 'GPS Signal Weak',
    };
  }
  if (snap.gpsError && snap.accuracyMeters === null) {
    return {
      cls: 'gps-signal-btn signal-searching',
      icon: 'ri-radar-line',
      label: 'Searching GPS Signal',
    };
  }
  switch (snap.accuracyLevel) {
    case ACCURACY_LEVELS.GOOD:
      return {
        cls: 'gps-signal-btn signal-good',
        icon: 'ri-signal-wifi-fill',
        label: 'GPS Signal Strong',
      };
    case ACCURACY_LEVELS.FAIR:
      return {
        cls: 'gps-signal-btn signal-fair',
        icon: 'ri-signal-wifi-2-fill',
        label: 'GPS Signal Fair',
      };
    case ACCURACY_LEVELS.POOR:
      return {
        cls: 'gps-signal-btn signal-poor',
        icon: 'ri-signal-wifi-1-fill',
        label: 'GPS Signal Weak',
      };
    default:
      return {
        cls: 'gps-signal-btn signal-searching',
        icon: 'ri-radar-line',
        label: 'Searching GPS Signal',
      };
  }
}

function TopStatusBarBase({
  snap,
  isScreenLocked,
  onOpenLaps,
  onLockScreen,
}: TopStatusBarProps) {
  const { lang, setLang, tr } = useI18n();
  const hasSession =
    snap.state === WORKOUT_STATES.RECORDING || snap.state === WORKOUT_STATES.PAUSED;
  const isRecording = snap.state === WORKOUT_STATES.RECORDING;
  const isPaused = snap.state === WORKOUT_STATES.PAUSED;
  const signalMeta = getGpsSignalMeta(snap);

  const lapCount =
    snap.activityMode === ACTIVITY_MODES.RUN_WALK ||
    snap.activityMode === ACTIVITY_MODES.INTERVAL ||
    snap.activityMode === ACTIVITY_MODES.TEMPO
      ? (snap.intervalSplits || []).length
      : snap.laps.length;

  return (
    <header className="top-bar top-bar-centered">
      <div className="top-bar-slot top-bar-slot-left">
        {!hasSession && (
          <div className="guide-lang-switch top-lang-switch" role="group" aria-label={tr('App language', 'Bahasa aplikasi')}>
            <button
              type="button"
              className="guide-lang-btn"
              aria-pressed={lang === 'id'}
              onClick={() => setLang('id')}
            >
              ID
            </button>
            <button
              type="button"
              className="guide-lang-btn"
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
            {snap.isAutoPaused ? '⏸ AUTO' : tr('⏸ PAUSED', '⏸ JEDA')}
          </span>
        )}
        {hasSession && (
          <button
            type="button"
            className="chip-btn chip-btn-xs tabular-nums"
            aria-label="View Splits"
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
          aria-label="Lock touch controls"
          title="Touch Lock"
          hidden={!(isRecording && !isScreenLocked)}
          onClick={onLockScreen}
        >
          <i className="ri-lock-line" aria-hidden="true" />
        </button>
        <span
          className={signalMeta.cls}
          role="status"
          aria-label={signalMeta.label}
          title={signalMeta.label}
        >
          <i className={signalMeta.icon} aria-hidden="true" />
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
    a.state === b.state &&
    a.isAutoPaused === b.isAutoPaused &&
    a.activityMode === b.activityMode &&
    a.gpsSupported === b.gpsSupported &&
    a.gpsPermissionStatus === b.gpsPermissionStatus &&
    a.gpsStale === b.gpsStale &&
    a.gpsError === b.gpsError &&
    a.accuracyLevel === b.accuracyLevel &&
    a.accuracyMeters === b.accuracyMeters &&
    a.laps.length === b.laps.length &&
    (a.intervalSplits?.length || 0) === (b.intervalSplits?.length || 0)
  );
});
