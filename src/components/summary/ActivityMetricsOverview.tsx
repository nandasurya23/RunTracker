'use client';

import { ACTIVITY_MODES } from '@/engines/interval-guide';
import type { WorkoutGoalSnapshot } from '@/engines/sportwatch-coach';
import type { LapRecord } from '@/engines/workout-manager';
import type { ActivityCoachingTakeaway } from '@/lib/activity-analytics';
import {
  formatDistanceKm,
  formatDuration,
  formatPaceShort,
  formatSpeedKmh,
} from '@/lib/formatters';
import { useI18n } from '@/lib/i18n';

interface ActivityMetricsOverviewProps {
  activeMode: string;
  isFinished: boolean;
  totalRoutePoints: number;
  distanceMeters: number;
  movingTimeMs: number;
  elapsedTimeMs: number;
  averagePaceSecPerKm: number | null;
  averageSpeedKmh: number | null;
  maxSpeedKmh: number | null;
  elevationGainMeters: number | null;
  steps: number | null;
  bestLap: LapRecord | null;
  workoutGoalStatus: WorkoutGoalSnapshot | null;
  coachTakeaway: ActivityCoachingTakeaway | null;
}

export function ActivityMetricsOverview({
  activeMode,
  isFinished,
  totalRoutePoints,
  distanceMeters,
  movingTimeMs,
  elapsedTimeMs,
  averagePaceSecPerKm,
  averageSpeedKmh,
  maxSpeedKmh,
  elevationGainMeters,
  steps,
  bestLap,
  workoutGoalStatus,
  coachTakeaway,
}: ActivityMetricsOverviewProps) {
  const { tr } = useI18n();

  return (
    <>
      <div className="summary-hero-block">
        {totalRoutePoints === 0 && distanceMeters < 10 && movingTimeMs > 0 ? (
          <>
            <span className="metric-label">
              {tr('CO-PILOT SESSION · MOVING TIME', 'SESI CO-PILOT · WAKTU GERAK')}
            </span>
            <div className="hero-metric-row">
              <span className="metric-hero tabular-nums">{formatDuration(movingTimeMs)}</span>
            </div>
          </>
        ) : (
          <>
            <span className="metric-label">{tr('TOTAL DISTANCE', 'TOTAL JARAK')}</span>
            <div className="hero-metric-row">
              <span className="metric-hero tabular-nums">{formatDistanceKm(distanceMeters)}</span>
              <span className="metric-unit-hero">KM</span>
            </div>
          </>
        )}
      </div>

      <div className="summary-stats-grid">
        <div className="summary-stat-item">
          <span className="metric-label">{tr('AVG PACE', 'PACE RATA-RATA')}</span>
          <div className="metric-value-row">
            <span className="summary-stat-val tabular-nums">{formatPaceShort(averagePaceSecPerKm)}</span>
            <span className="metric-unit">/km</span>
          </div>
        </div>
        <div className="summary-stat-item">
          <span className="metric-label">{tr('MOVING', 'GERAK')}</span>
          <div className="metric-value-row">
            <span className="summary-stat-val tabular-nums">{formatDuration(movingTimeMs)}</span>
          </div>
        </div>
        <div className="summary-stat-item">
          <span className="metric-label">{tr('ELAPSED', 'TOTAL')}</span>
          <div className="metric-value-row">
            <span className="summary-stat-val tabular-nums">{formatDuration(elapsedTimeMs)}</span>
          </div>
        </div>
        <div className="summary-stat-item">
          <span className="metric-label">{tr('BEST KM', 'KM TERCEPAT')}</span>
          <div className="metric-value-row">
            <span className="summary-stat-val tabular-nums">
              {bestLap ? formatPaceShort(bestLap.splitPaceSecPerKm) : '--:--'}
            </span>
            {bestLap && <span className="metric-unit">/km · KM {bestLap.lapNumber}</span>}
          </div>
        </div>
        <div className="summary-stat-item">
          <span className="metric-label">{tr('ELEV GAIN', 'ELEVASI NAIK')}</span>
          <div className="metric-value-row">
            <span className="summary-stat-val tabular-nums">
              {typeof elevationGainMeters === 'number' ? `+${elevationGainMeters}` : '--'}
            </span>
            {typeof elevationGainMeters === 'number' && <span className="metric-unit">m</span>}
          </div>
        </div>
        <div className="summary-stat-item">
          <span className="metric-label">{tr('AVG SPEED', 'KEC. RATA-RATA')}</span>
          <div className="metric-value-row">
            <span className="summary-stat-val tabular-nums">{formatSpeedKmh(averageSpeedKmh)}</span>
            {averageSpeedKmh !== null && <span className="metric-unit">km/h</span>}
          </div>
        </div>
        {maxSpeedKmh !== null && (
          <div className="summary-stat-item">
            <span className="metric-label">{tr('MAX SPEED', 'KEC. MAKS')}</span>
            <div className="metric-value-row">
              <span className="summary-stat-val tabular-nums">{formatSpeedKmh(maxSpeedKmh)}</span>
              <span className="metric-unit">km/h</span>
            </div>
          </div>
        )}
      </div>

      <div className="walk-steps-row" hidden={activeMode !== ACTIVITY_MODES.WALK}>
        <div className="walk-steps-left">
          <span className="metric-label">
            <i className="ri-footprint-line" aria-hidden="true" /> {tr('TOTAL STEPS', 'TOTAL LANGKAH')}
          </span>
          <span className="walk-steps-status">
            {typeof steps === 'number' && Number.isFinite(steps)
              ? tr('Recorded via device motion sensor', 'Tercatat lewat sensor gerak HP')
              : tr('Motion sensor unavailable / not permitted', 'Sensor gerak tidak tersedia / tidak diizinkan')}
          </span>
        </div>
        <span className="metric-secondary tabular-nums">
          {typeof steps === 'number' && Number.isFinite(steps)
            ? steps.toLocaleString('en-US')
            : '--'}
        </span>
      </div>

      {isFinished && workoutGoalStatus && (
        <div className="walk-steps-row">
          <div className="walk-steps-left">
            <span className="metric-label">
              <i className="ri-flag-2-line" aria-hidden="true" />{' '}
              {tr('SESSION GOAL', 'TARGET SESI')}
            </span>
            <span className="walk-steps-status tabular-nums">
              {workoutGoalStatus.goalReached
                ? tr(
                    `${workoutGoalStatus.label} goal reached (${Math.round(workoutGoalStatus.progressPct)}%).`,
                    `Target ${workoutGoalStatus.label} tercapai (${Math.round(workoutGoalStatus.progressPct)}%).`
                  )
                : tr(
                    `${workoutGoalStatus.label} target · ${Math.round(workoutGoalStatus.progressPct)}% completed.`,
                    `Target ${workoutGoalStatus.label} · ${Math.round(workoutGoalStatus.progressPct)}% tercapai.`
                  )}
            </span>
          </div>
        </div>
      )}

      {coachTakeaway && (
        <div className={`coach-takeaway-strip${coachTakeaway.tone === 'caution' ? ' tone-caution' : ''}`}>
          <i
            className={
              coachTakeaway.tone === 'caution' ? 'ri-error-warning-line' : 'ri-chat-check-line'
            }
            aria-hidden="true"
          />
          <div className="walk-steps-left">
            <span className="metric-label">{tr('COACH TAKEAWAY', 'CATATAN COACH')}</span>
            <span className="walk-steps-status">{tr(coachTakeaway.en, coachTakeaway.id)}</span>
          </div>
        </div>
      )}
    </>
  );
}
