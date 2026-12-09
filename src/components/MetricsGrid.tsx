'use client';

import { ACTIVITY_MODES } from '@/engines/interval-guide';
import { STEP_SENSOR_STATUS } from '@/engines/step-counter';
import { useSmoothNumber } from '@/hooks/useSmoothNumber';
import {
  WORKOUT_STATES,
  type WorkoutManager,
  type WorkoutSnapshot,
} from '@/engines/workout-manager';
import {
  formatDistanceKm,
  formatDuration,
  formatPaceShort,
  getModeLabel,
} from '@/lib/formatters';

interface MetricsGridProps {
  snap: WorkoutSnapshot;
  manager: WorkoutManager;
}

export function MetricsGrid({ snap, manager }: MetricsGridProps) {
  const hasSession =
    snap.state === WORKOUT_STATES.RECORDING || snap.state === WORKOUT_STATES.PAUSED;
  const isPaused = snap.state === WORKOUT_STATES.PAUSED;
  const isFocusMetrics = Boolean(snap.uiPreferences?.focusMetricsMode);
  const isWalkMode = snap.activityMode === ACTIVITY_MODES.WALK;
  const smoothDistanceMeters = useSmoothNumber(snap.movingDistanceMeters, 320) ?? 0;
  const smoothCurrentPace = useSmoothNumber(snap.currentPaceSecPerKm, 360);

  const remMeters = snap.movingDistanceMeters % 1000;
  const kmPct = Math.min(100, Math.max(0, (remMeters / 1000) * 100));

  const sensor = snap.stepSensor;
  let stepsValue = '--';
  let stepsStatus =
    snap.state === WORKOUT_STATES.RECORDING
      ? 'Waiting for motion sensor...'
      : 'Counts during Walk (if sensor supported)';
  let showEnableMotion = false;

  if (sensor?.sensorConfirmed && typeof snap.steps === 'number' && Number.isFinite(snap.steps)) {
    stepsValue = snap.steps.toLocaleString('en-US');
    stepsStatus = isPaused ? 'Paused • Motion sensor active' : 'Real motion sensor';
  } else if (sensor?.insecureContext) {
    stepsStatus = 'HTTPS required for motion sensor';
  } else if (sensor?.status === STEP_SENSOR_STATUS.PROMPT) {
    stepsStatus = 'Motion permission needed';
    showEnableMotion = true;
  } else if (sensor?.status === STEP_SENSOR_STATUS.DENIED) {
    stepsStatus = 'Motion permission denied';
  } else if (sensor?.status === STEP_SENSOR_STATUS.UNSUPPORTED) {
    stepsStatus = 'Sensor N/A on this device';
  }

  return (
    <main className="metrics-section" aria-label="Running Metrics">
      <div className="hero-metric-card">
        <div className="hero-card-header">
          <div className="hero-card-title-group">
            <span className="metric-label">DISTANCE</span>
            <span
              className="pill pill-mode pill-compact"
              data-mode={snap.activityMode}
              hidden={!hasSession}
            >
              {getModeLabel(snap.activityMode)}
            </span>
          </div>
          <div className="hero-card-actions">
            <button
              type="button"
              className="hero-micro-btn"
              aria-label="Announce current distance and pace"
              title="Tap to Announce Status"
              hidden={!hasSession}
              onClick={() => manager.announceLiveStatus()}
            >
              <i className="ri-volume-up-line" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="hero-micro-btn"
              aria-label="Toggle Focus Metrics mode"
              title="Hide / Show Map"
              onClick={() =>
                void manager.updatePreferences({ focusMetricsMode: !isFocusMetrics })
              }
            >
              <i
                className={isFocusMetrics ? 'ri-map-2-line' : 'ri-eye-off-line'}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
        <div className="hero-metric-row">
          <span className="metric-hero tabular-nums">
            {formatDistanceKm(smoothDistanceMeters)}
          </span>
          <span className="metric-unit-hero">KM</span>
        </div>
        <div className="km-progress-wrap" hidden={!hasSession}>
          <div className="km-progress-bar">
            <div className="km-progress-fill" style={{ width: `${kmPct.toFixed(1)}%` }} />
          </div>
          <span className="km-progress-text tabular-nums">
            {(remMeters / 1000).toFixed(2)} / 1.00 km
          </span>
        </div>
        {hasSession && snap.virtualPacerStatus && (
          <div className={`pacer-live-strip pacer-${snap.virtualPacerStatus.status}`}>
            <span className="pacer-live-target tabular-nums">
              <i className="ri-ghost-line" aria-hidden="true" />
              <span>Pacer {formatPaceShort(snap.virtualPacerStatus.targetPaceSecPerKm)}/km</span>
            </span>
            <strong className="pacer-live-delta tabular-nums">
              {snap.virtualPacerStatus.label}
            </strong>
          </div>
        )}
      </div>

      <div className="secondary-grid">
        <div className="metric-card">
          <div className="metric-label-row">
            <span className="metric-label">
              <i className="ri-speed-up-line" aria-hidden="true" /> CURRENT PACE
            </span>
          </div>
          <div className="metric-value-row">
            <span className="metric-primary tabular-nums">
              {formatPaceShort(smoothCurrentPace)}
            </span>
            <span className="metric-unit">/km</span>
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-label-row">
            <span className="metric-label">
              <i className="ri-dashboard-3-line" aria-hidden="true" /> AVG PACE
            </span>
          </div>
          <div className="metric-value-row">
            <span className="metric-secondary tabular-nums">
              {formatPaceShort(snap.averagePaceSecPerKm)}
            </span>
            <span className="metric-unit">/km</span>
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-label-row">
            <span className="metric-label">
              <i className="ri-timer-line" aria-hidden="true" /> MOVING
            </span>
            <span className="metric-subhint" hidden={!isPaused}>
              Paused
            </span>
          </div>
          <div className="metric-value-row">
            <span className="metric-primary tabular-nums">
              {formatDuration(snap.movingTimeMs)}
            </span>
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-label-row">
            <span className="metric-label">
              <i className="ri-time-line" aria-hidden="true" /> ELAPSED
            </span>
            <span className="metric-subhint" hidden={!isPaused}>
              Running
            </span>
          </div>
          <div className="metric-value-row">
            <span className="metric-secondary tabular-nums">
              {formatDuration(snap.elapsedTimeMs)}
            </span>
          </div>
        </div>
      </div>

      <div className="walk-steps-card" hidden={!isWalkMode}>
        <div className="walk-steps-left">
          <span className="metric-label">
            <i className="ri-footprint-line" aria-hidden="true" /> STEPS
          </span>
          <span className="walk-steps-status">{stepsStatus}</span>
        </div>
        <div className="walk-steps-right">
          <span className="metric-secondary tabular-nums">{stepsValue}</span>
          <button
            type="button"
            className="chip-btn chip-btn-sm"
            hidden={!showEnableMotion}
            onClick={() => void manager.requestMotionPermission()}
          >
            Enable Steps
          </button>
        </div>
      </div>
    </main>
  );
}
