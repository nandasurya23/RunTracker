'use client';

import { memo } from 'react';
import { ACCURACY_LEVELS } from '@/engines/gps-engine';
import { ACTIVITY_MODES } from '@/engines/interval-guide';
import { WORKOUT_STATES, type WorkoutSnapshot } from '@/engines/workout-manager';
import { BrandLogo } from '@/components/BrandLogo';

interface TopStatusBarProps {
  snap: WorkoutSnapshot;
  isScreenLocked: boolean;
  onOpenLaps: () => void;
  onLockScreen: () => void;
  onOpenGuide: () => void;
  onOpenHistory: () => void;
  onOpenSettings: () => void;
}

function getStatePillMeta(
  state: WorkoutSnapshot['state'],
  isAutoPaused: boolean
): { cls: string; text: string } {
  switch (state) {
    case WORKOUT_STATES.READY:
      return { cls: 'pill pill-ready', text: state };
    case WORKOUT_STATES.RECORDING:
      return { cls: 'pill pill-recording', text: '● REC' };
    case WORKOUT_STATES.PAUSED:
      return {
        cls: 'pill pill-paused',
        text: isAutoPaused ? '⏸ AUTO-PAUSED' : '⏸ PAUSED',
      };
    case WORKOUT_STATES.FINISHED:
      return { cls: 'pill pill-finished', text: state };
    default:
      return { cls: 'pill pill-idle', text: state };
  }
}

function getGpsBadgeMeta(snap: WorkoutSnapshot): { cls: string; text: string } {
  if (!snap.gpsSupported || snap.gpsPermissionStatus === 'denied') {
    return {
      cls: 'pill tabular-nums pill-gps-unavailable',
      text: snap.gpsPermissionStatus === 'denied' ? 'GPS Denied' : 'GPS N/A',
    };
  }
  if (snap.gpsStale) {
    return { cls: 'pill tabular-nums pill-gps-poor', text: 'GPS Stale' };
  }
  if (snap.gpsError && snap.accuracyMeters === null) {
    return { cls: 'pill tabular-nums pill-gps-unavailable', text: 'Searching...' };
  }
  const accText =
    typeof snap.accuracyMeters === 'number' && Number.isFinite(snap.accuracyMeters)
      ? ` ±${Math.round(snap.accuracyMeters)}m`
      : '';

  switch (snap.accuracyLevel) {
    case ACCURACY_LEVELS.GOOD:
      return { cls: 'pill tabular-nums pill-gps-good', text: `GPS${accText}` };
    case ACCURACY_LEVELS.FAIR:
      return { cls: 'pill tabular-nums pill-gps-fair', text: `GPS${accText}` };
    case ACCURACY_LEVELS.POOR:
      return { cls: 'pill tabular-nums pill-gps-poor', text: `GPS${accText}` };
    default:
      return {
        cls: 'pill tabular-nums pill-gps-unavailable',
        text: accText ? `GPS${accText}` : 'Searching...',
      };
  }
}

function TopStatusBarBase({
  snap,
  isScreenLocked,
  onOpenLaps,
  onLockScreen,
  onOpenGuide,
  onOpenHistory,
  onOpenSettings,
}: TopStatusBarProps) {
  const hasSession =
    snap.state === WORKOUT_STATES.RECORDING || snap.state === WORKOUT_STATES.PAUSED;
  const stateMeta = getStatePillMeta(snap.state, snap.isAutoPaused);
  const gpsMeta = getGpsBadgeMeta(snap);
  const lapCount =
    snap.activityMode === ACTIVITY_MODES.RUN_WALK
      ? (snap.intervalSplits || []).length
      : snap.laps.length;

  return (
    <header className="top-bar">
      <div className="top-bar-left">
        <BrandLogo size={24} />
        <span className={stateMeta.cls}>{stateMeta.text}</span>
        <span className={gpsMeta.cls} title="GPS Accuracy Status">
          <span className="gps-dot" aria-hidden="true" />
          <span>{gpsMeta.text}</span>
        </span>
      </div>
      <div className="top-bar-right">
        <button
          type="button"
          className="chip-btn tabular-nums"
          aria-label="View Auto Laps"
          hidden={!hasSession}
          onClick={onOpenLaps}
        >
          <i className="ri-flag-line" aria-hidden="true" />
          <span>
            Lap <span>{lapCount}</span>
          </span>
        </button>
        <button
          type="button"
          className="icon-btn icon-btn-sm"
          aria-label="Lock touch controls"
          title="Touch Lock"
          hidden={snap.state !== WORKOUT_STATES.RECORDING || isScreenLocked}
          onClick={onLockScreen}
        >
          <i className="ri-lock-line" aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Quick start guide and features"
          title="Guide & Features"
          hidden={hasSession}
          onClick={onOpenGuide}
        >
          <i className="ri-question-line" aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Saved activity history"
          title="History"
          hidden={hasSession}
          onClick={onOpenHistory}
        >
          <i className="ri-history-line" aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Audio and Haptic settings"
          title="Settings"
          onClick={onOpenSettings}
        >
          <i className="ri-settings-3-line" aria-hidden="true" />
        </button>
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
