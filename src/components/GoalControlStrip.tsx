'use client';

import { useState } from 'react';
import { NumericStepperInput } from '@/components/NumericStepperInput';
import {
  WORKOUT_STATES,
  type WorkoutGoalConfig,
  type WorkoutManager,
  type WorkoutSnapshot,
} from '@/engines/workout-manager';

interface GoalControlStripProps {
  snap: WorkoutSnapshot;
  manager: WorkoutManager;
}

const PRESET_CHIPS: ReadonlyArray<{
  id: string;
  label: string;
  goal: Partial<WorkoutGoalConfig>;
}> = [
  { id: 'none', label: 'Off', goal: { type: 'none' } },
  { id: 'd3', label: '3K', goal: { type: 'distance', targetDistanceMeters: 3000 } },
  { id: 'd5', label: '5K', goal: { type: 'distance', targetDistanceMeters: 5000 } },
  { id: 'd10', label: '10K', goal: { type: 'distance', targetDistanceMeters: 10000 } },
  { id: 't30', label: '30m', goal: { type: 'time', targetDurationSec: 1800 } },
  { id: 't45', label: '45m', goal: { type: 'time', targetDurationSec: 2700 } },
];

function isPresetActive(
  current: WorkoutGoalConfig,
  preset: Partial<WorkoutGoalConfig>
): boolean {
  if (preset.type === 'none') return current.type === 'none';
  if (preset.type === 'distance') {
    return current.type === 'distance' && current.targetDistanceMeters === preset.targetDistanceMeters;
  }
  if (preset.type === 'time') {
    return current.type === 'time' && current.targetDurationSec === preset.targetDurationSec;
  }
  return false;
}

export function GoalControlStrip({ snap, manager }: GoalControlStripProps) {
  const [customOpen, setCustomOpen] = useState(false);
  const [customType, setCustomType] = useState<'distance' | 'time'>('distance');
  const [customVal, setCustomVal] = useState<number>(5);

  const isPreRun =
    snap.state === WORKOUT_STATES.IDLE || snap.state === WORKOUT_STATES.READY;
  const hasSession =
    snap.state === WORKOUT_STATES.RECORDING || snap.state === WORKOUT_STATES.PAUSED;

  const goal = snap.workoutGoal;
  const progress = snap.goalProgress;
  const isCustomGoal =
    goal.type !== 'none' && !PRESET_CHIPS.some((c) => isPresetActive(goal, c.goal));

  const openCustomEditor = () => {
    if (!customOpen) {
      if (goal.type === 'time') {
        setCustomType('time');
        setCustomVal(Math.max(1, Math.round(goal.targetDurationSec / 60)));
      } else {
        setCustomType('distance');
        setCustomVal(Math.max(0.5, Number((goal.targetDistanceMeters / 1000).toFixed(1))));
      }
    }
    setCustomOpen((prev) => !prev);
  };

  const applyCustomGoal = () => {
    if (!Number.isFinite(customVal) || customVal <= 0) return;
    if (customType === 'distance') {
      void manager.updateWorkoutGoal({
        type: 'distance',
        targetDistanceMeters: Math.round(customVal * 1000),
      });
    } else {
      void manager.updateWorkoutGoal({
        type: 'time',
        targetDurationSec: Math.round(customVal * 60),
      });
    }
    setCustomOpen(false);
  };

  if (isPreRun) {
    return (
      <section className="goal-setup-strip" aria-label="Run Goal Setup">
        <div className="goal-chip-row">
          <span className="goal-row-label">
            <i className="ri-focus-3-line" aria-hidden="true" />
            <span>Goal</span>
          </span>
          {PRESET_CHIPS.map((chip) => (
            <button
              key={chip.id}
              type="button"
              className="preset-pill goal-pill"
              aria-pressed={isPresetActive(goal, chip.goal)}
              onClick={() => {
                setCustomOpen(false);
                void manager.updateWorkoutGoal(chip.goal);
              }}
            >
              {chip.label}
            </button>
          ))}
          <button
            type="button"
            className="preset-pill goal-pill"
            aria-pressed={customOpen || isCustomGoal}
            onClick={openCustomEditor}
          >
            {isCustomGoal && !customOpen
              ? goal.type === 'distance'
                ? `${Number((goal.targetDistanceMeters / 1000).toFixed(1))}K`
                : `${Math.round(goal.targetDurationSec / 60)}m`
              : 'Custom'}
          </button>
        </div>

        {customOpen && (
          <div className="goal-custom-row">
            <div className="goal-type-toggle">
              <button
                type="button"
                className="preset-pill"
                aria-pressed={customType === 'distance'}
                onClick={() => {
                  setCustomType('distance');
                  setCustomVal(5);
                }}
              >
                KM
              </button>
              <button
                type="button"
                className="preset-pill"
                aria-pressed={customType === 'time'}
                onClick={() => {
                  setCustomType('time');
                  setCustomVal(30);
                }}
              >
                Min
              </button>
            </div>
            <NumericStepperInput
              value={customVal}
              min={customType === 'distance' ? 0.5 : 1}
              max={customType === 'distance' ? 100 : 720}
              step={customType === 'distance' ? 0.5 : 5}
              allowDecimal={customType === 'distance'}
              ariaLabel={customType === 'distance' ? 'Target kilometers' : 'Target minutes'}
              compact
              onChange={setCustomVal}
            />
            <button
              type="button"
              className="btn btn-primary btn-xs"
              onClick={applyCustomGoal}
            >
              Set
            </button>
          </div>
        )}
      </section>
    );
  }

  if (hasSession && progress?.active) {
    return (
      <section
        className={`goal-progress-bar-card${progress.goalReached ? ' goal-reached' : ''}`}
        aria-label="Run Goal Progress"
      >
        <div className="goal-progress-meta">
          <span className="goal-progress-title">
            <i
              className={progress.goalReached ? 'ri-trophy-line' : 'ri-focus-3-line'}
              aria-hidden="true"
            />
            <span>{progress.label}</span>
          </span>
          <span className="goal-progress-rem tabular-nums">{progress.remainingLabel}</span>
        </div>
        <div className="goal-progress-track" aria-hidden="true">
          <span className="goal-halfway-tick" />
          <div
            className="goal-progress-fill"
            style={{ width: `${Math.min(100, Math.max(0, progress.progressPct)).toFixed(1)}%` }}
          />
        </div>
      </section>
    );
  }

  return null;
}
