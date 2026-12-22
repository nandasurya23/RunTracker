'use client';

import { memo, useMemo, useRef } from 'react';
import { ACTIVITY_MODES } from '@/engines/interval-guide';
import { STEP_SENSOR_STATUS } from '@/engines/step-counter';
import { computeLiveRaceDelta } from '@/engines/sportwatch-coach';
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
  formatPaceStabilized,
  formatSpeedKmh,
  getModeLabel,
} from '@/lib/formatters';
import { useI18n } from '@/lib/i18n';
import { GlossaryHint } from '@/components/GlossaryHint';

interface MetricsGridProps {
  snap: WorkoutSnapshot;
  manager: WorkoutManager;
  isScreenLocked?: boolean;
}

function AnimatedDistanceValue({
  meters,
  disabled,
}: {
  meters: number;
  disabled: boolean;
}) {
  const smooth = useSmoothNumber(meters, 320, disabled) ?? 0;
  return <>{formatDistanceKm(smooth)}</>;
}

function MetricsGridBase({ snap, manager, isScreenLocked = false }: MetricsGridProps) {
  const { tr } = useI18n();
  const lastTapMsRef = useRef(0);
  const lastAnnounceMsRef = useRef(0);

  const handleLockedDoubleTap = () => {
    if (!isScreenLocked || snap.state !== WORKOUT_STATES.RECORDING) return;
    const now = Date.now();
    if (now - lastTapMsRef.current <= 350) {
      lastTapMsRef.current = 0;
      if (now - lastAnnounceMsRef.current >= 2500) {
        lastAnnounceMsRef.current = now;
        manager.announceLiveStatus();
      }
    } else {
      lastTapMsRef.current = now;
    }
  };
  const hasSession =
    snap.state === WORKOUT_STATES.RECORDING || snap.state === WORKOUT_STATES.PAUSED;
  const isPaused = snap.state === WORKOUT_STATES.PAUSED;
  const isFocusMetrics = Boolean(snap.uiPreferences?.focusMetricsMode);
  const isWalkMode = snap.activityMode === ACTIVITY_MODES.WALK;
  const raceGoal = snap.workoutGoal;
  const isRacePacingActive =
    !isWalkMode &&
    !snap.isTimerOnly &&
    raceGoal?.type === 'distance' &&
    (raceGoal.pacingStrategy ?? 'none') !== 'none' &&
    typeof raceGoal.targetFinishMin === 'number' &&
    raceGoal.targetFinishMin > 0;
  const liveRace = useMemo(
    () =>
      isRacePacingActive
        ? computeLiveRaceDelta(
            snap.movingDistanceMeters,
            snap.movingTimeMs,
            raceGoal.targetDistanceKm,
            raceGoal.targetFinishMin!,
            raceGoal.pacingStrategy ?? 'even',
            snap.currentPaceSecPerKm,
            snap.averagePaceSecPerKm
          )
        : null,
    [
      isRacePacingActive,
      snap.movingDistanceMeters,
      snap.movingTimeMs,
      raceGoal?.targetDistanceKm,
      raceGoal?.targetFinishMin,
      raceGoal?.pacingStrategy,
      snap.currentPaceSecPerKm,
      snap.averagePaceSecPerKm,
    ]
  );

  const remMeters = snap.movingDistanceMeters % 1000;
  const kmPct = Math.min(100, Math.max(0, (remMeters / 1000) * 100));

  const sensor = snap.stepSensor;
  let stepsValue = '--';
  let stepsStatus =
    snap.state === WORKOUT_STATES.RECORDING
      ? tr('Waiting for motion sensor...', 'Menunggu sensor gerak...')
      : tr('Counts during Walk (if sensor supported)', 'Menghitung langkah saat Jalan');
  let showEnableMotion = false;

  if (sensor?.sensorConfirmed && typeof snap.steps === 'number' && Number.isFinite(snap.steps)) {
    stepsValue = snap.steps.toLocaleString('en-US');
    stepsStatus = isPaused
      ? tr('Paused • Motion sensor active', 'Jeda • Sensor gerak aktif')
      : tr('Motion sensor active', 'Sensor gerak aktif');
  } else if (sensor?.insecureContext) {
    stepsStatus = tr('Secure connection required for step sensor', 'Butuh koneksi aman untuk hitung langkah');
  } else if (sensor?.status === STEP_SENSOR_STATUS.PROMPT) {
    stepsStatus = tr('Motion permission needed', 'Perlu izin sensor gerak');
    showEnableMotion = true;
  } else if (sensor?.status === STEP_SENSOR_STATUS.DENIED) {
    stepsStatus = tr('Motion permission denied', 'Izin sensor gerak ditolak');
  } else if (sensor?.status === STEP_SENSOR_STATUS.UNSUPPORTED) {
    stepsStatus = tr('Step sensor unavailable on this phone', 'Sensor langkah tidak tersedia di HP ini');
  }

  return (
    <main
      className="metrics-section"
      aria-label="Running Metrics"
      onClick={handleLockedDoubleTap}
    >
      <div className="hero-metric-block">
        <div className="hero-card-header">
          <div className="hero-card-title-group">
            <span className="metric-label">{tr('DISTANCE', 'JARAK')}</span>
            <span
              className="pill pill-mode pill-compact"
              data-mode={snap.activityMode}
              hidden={!hasSession}
            >
              {getModeLabel(snap.activityMode)}
            </span>
            {hasSession && snap.runIntent && snap.runIntent !== 'general' && (
              <span className="pill pill-compact">
                {snap.runIntent === 'easy'
                  ? tr('EASY', 'SANTAI')
                  : snap.runIntent === 'long'
                    ? 'LONG'
                    : 'RACE'}
              </span>
            )}
            {hasSession && snap.isTimerOnly && (
              <span className="pill pill-warning pill-compact">
                {tr('CO-PILOT · NO GPS', 'CO-PILOT · TANPA GPS')}
              </span>
            )}
          </div>
          <div className="hero-card-actions">
            <button
              type="button"
              className="hero-micro-btn"
              aria-label={tr('Announce current distance and pace', 'Umumkan jarak dan pace saat ini')}
              title={tr('Tap to Announce Status', 'Ketuk untuk Info Suara')}
              hidden={!hasSession}
              onClick={() => manager.announceLiveStatus()}
            >
              <i className="ri-volume-up-line" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="hero-micro-btn"
              aria-label={tr('Toggle Focus Metrics mode', 'Sembunyikan / Tampilkan Peta')}
              title={tr('Hide / Show Map', 'Sembunyikan / Tampilkan Peta')}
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
            {hasSession && snap.isTimerOnly ? (
              '--.--'
            ) : (
              <AnimatedDistanceValue meters={snap.movingDistanceMeters} disabled={isScreenLocked} />
            )}
          </span>
          <span className="metric-unit-hero">KM</span>
        </div>
        <div className="km-progress-wrap" hidden={!hasSession || snap.isTimerOnly}>
          <div className="km-progress-bar">
            <div className="km-progress-fill" style={{ width: `${kmPct.toFixed(1)}%` }} />
          </div>
          <span className="km-progress-text tabular-nums">
            {(remMeters / 1000).toFixed(2)} / 1.00 km
          </span>
        </div>
        {(hasSession && (snap.virtualPacerStatus || snap.paceGuardrailStatus)) ||
        (snap.workoutGoalStatus && !liveRace) ? (
          <div className="live-coach-strips">
            {hasSession && snap.virtualPacerStatus && (
              <div className={`pacer-live-strip pacer-${snap.virtualPacerStatus.status}`}>
                <span className="pacer-live-target tabular-nums">
                  <i className="ri-ghost-line" aria-hidden="true" />
                  <span>Pacer {formatPaceShort(snap.virtualPacerStatus.targetPaceSecPerKm)}/km</span>
                </span>
                <strong className="pacer-live-delta tabular-nums">
                  {snap.virtualPacerStatus.status === 'on_target'
                    ? tr('On Target', 'Pas Target')
                    : snap.virtualPacerStatus.status === 'ahead'
                      ? `${snap.virtualPacerStatus.label.replace('Ahead', tr('Ahead', 'Depan'))}`
                      : `${snap.virtualPacerStatus.label.replace('Behind', tr('Behind', 'Tertinggal'))}`}
                </strong>
              </div>
            )}
            {hasSession && snap.paceGuardrailStatus && (
              <div
                className={`pacer-live-strip guardrail-${snap.paceGuardrailStatus.zone ?? 'idle'}`}
              >
                <span className="pacer-live-target tabular-nums">
                  <i className="ri-shield-check-line" aria-hidden="true" />
                  <span>
                    {formatPaceShort(snap.paceGuardrailStatus.minPaceSecPerKm)}–
                    {formatPaceShort(snap.paceGuardrailStatus.maxPaceSecPerKm)}/km
                  </span>
                </span>
                <strong className="pacer-live-delta">
                  {snap.paceGuardrailStatus.zone === 'on_pace'
                    ? tr('ON ZONE', 'PAS')
                    : snap.paceGuardrailStatus.zone === 'too_fast'
                      ? tr('TOO FAST', 'TERLALU CEPAT')
                      : snap.paceGuardrailStatus.zone === 'too_slow'
                        ? tr('TOO SLOW', 'TERLALU PELAN')
                        : '--'}
                </strong>
              </div>
            )}
            {snap.workoutGoalStatus && !liveRace && (
              <div className="pacer-live-strip goal-live-strip">
                <span className="pacer-live-target tabular-nums">
                  <i className="ri-flag-2-line" aria-hidden="true" />
                  <span>
                    {tr('Goal', 'Target')} {snap.workoutGoalStatus.label} ·{' '}
                    {Math.round(snap.workoutGoalStatus.progressPct)}%
                    {hasSession &&
                    snap.workoutGoalStatus.strategyTargetPaceSecPerKm &&
                    snap.workoutGoalStatus.strategyKmNumber
                      ? ` · KM ${snap.workoutGoalStatus.strategyKmNumber} @ ${formatPaceShort(snap.workoutGoalStatus.strategyTargetPaceSecPerKm)}`
                      : ''}
                  </span>
                </span>
                <strong className="pacer-live-delta tabular-nums">
                  {snap.workoutGoalStatus.goalReached
                    ? tr('DONE!', 'TERCAPAI!')
                    : snap.workoutGoalStatus.estimatedFinishSec !== null
                      ? `ETA ${formatDuration(snap.workoutGoalStatus.estimatedFinishSec * 1000)}`
                      : snap.workoutGoalStatus.remainingMs !== null
                        ? `${formatDuration(snap.workoutGoalStatus.remainingMs)} ${tr('left', 'sisa')}`
                        : `${((snap.workoutGoalStatus.remainingMeters ?? 0) / 1000).toFixed(2)} km`}
                </strong>
              </div>
            )}
          </div>
        ) : null}
      </div>

      <div className="secondary-grid">
        <div className="metric-cell">
          <div className="metric-label-row">
            <span className="metric-label metric-label-wrap">
              <span>{tr('CURRENT PACE', 'PACE SAAT INI')}</span>
              <GlossaryHint term="pace" hidden={snap.uiPreferences?.experienceLevel === 'pro'} />
            </span>
            {isWalkMode && snap.currentSpeedKmh !== null && snap.currentSpeedKmh !== undefined && (
              <span className="metric-subhint tabular-nums">
                {formatSpeedKmh(snap.currentSpeedKmh)} km/h
              </span>
            )}
          </div>
          <div className="metric-value-row">
            <span className="metric-primary tabular-nums">
              {formatPaceStabilized(snap.currentPaceSecPerKm, 5)}
            </span>
            <span className="metric-unit">/km</span>
          </div>
        </div>

        <div className="metric-cell">
          <div className="metric-label-row">
            <span className="metric-label">{tr('MOVING TIME', 'WAKTU GERAK')}</span>
            <span className="metric-subhint" hidden={!isPaused}>
              {tr('Paused', 'Jeda')}
            </span>
          </div>
          <div className="metric-value-row">
            <span className="metric-primary tabular-nums">
              {formatDuration(snap.movingTimeMs)}
            </span>
          </div>
        </div>

        <div className="metric-cell">
          <div className="metric-label-row">
            <span className="metric-label">{tr('AVG PACE', 'PACE RATA-RATA')}</span>
            {isWalkMode && snap.averageSpeedKmh !== null && snap.averageSpeedKmh !== undefined && (
              <span className="metric-subhint tabular-nums">
                {formatSpeedKmh(snap.averageSpeedKmh)} km/h
              </span>
            )}
          </div>
          <div className="metric-value-row">
            <span className="metric-secondary tabular-nums">
              {formatPaceShort(snap.averagePaceSecPerKm)}
            </span>
            <span className="metric-unit">/km</span>
          </div>
        </div>

        <div className="metric-cell">
          <div className="metric-label-row">
            <span className="metric-label">{tr('ELAPSED', 'TOTAL WAKTU')}</span>
            <span className="metric-subhint" hidden={!isPaused}>
              {tr('Incl. pause', 'Termasuk jeda')}
            </span>
          </div>
          <div className="metric-value-row">
            <span className="metric-secondary tabular-nums">
              {formatDuration(snap.elapsedTimeMs)}
            </span>
          </div>
        </div>
      </div>

      {liveRace && (
        <div className="race-hud-strip tabular-nums" aria-label="Race Day Pacing">
          <div className="race-hud-cell">
            <span className="race-hud-label">
              {hasSession
                ? `KM ${liveRace.currentKm}/${liveRace.totalKms}`
                : `RACE ${raceGoal.targetDistanceKm}K`}
            </span>
            <strong className="race-hud-val">
              {formatPaceShort(liveRace.kmTargetPaceSecPerKm)}/km
            </strong>
          </div>
          <div className="race-hud-cell">
            <span className="race-hud-label">
              {hasSession ? tr('VS TARGET', 'VS TARGET') : tr('GOAL TIME', 'TARGET')}
            </span>
            {hasSession && snap.movingDistanceMeters >= 100 ? (
              <strong
                className={`race-hud-val ${
                  liveRace.deltaSec <= -3
                    ? 'race-delta-ahead'
                    : liveRace.deltaSec >= 4
                      ? 'race-delta-behind'
                      : 'race-delta-even'
                }`}
              >
                {liveRace.deltaSec <= -3
                  ? `${liveRace.deltaSec}s ${tr('ahead', 'depan')}`
                  : liveRace.deltaSec >= 4
                    ? `+${liveRace.deltaSec}s ${tr('behind', 'belakang')}`
                    : tr('On target', 'Pas target')}
              </strong>
            ) : (
              <strong className="race-hud-val">
                {formatDuration((raceGoal.targetFinishMin ?? 30) * 60_000)}
              </strong>
            )}
          </div>
          <div className="race-hud-cell">
            <span className="race-hud-label">ETA</span>
            <strong className="race-hud-val">
              {liveRace.projectedFinishSec
                ? formatDuration(liveRace.projectedFinishSec * 1000)
                : formatDuration((raceGoal.targetFinishMin ?? 30) * 60_000)}
            </strong>
          </div>
        </div>
      )}

      <div className="walk-steps-row" hidden={!isWalkMode}>
        <div className="walk-steps-left">
          <span className="metric-label">
            <i className="ri-footprint-line" aria-hidden="true" /> {tr('STEPS', 'LANGKAH')}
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
            {tr('Enable Steps', 'Aktifkan Langkah')}
          </button>
        </div>
      </div>
    </main>
  );
}

export const MetricsGrid = memo(MetricsGridBase);
