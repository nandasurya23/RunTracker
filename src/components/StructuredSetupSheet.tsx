'use client';

import { useEffect, useState } from 'react';
import { ACTIVITY_MODES } from '@/engines/interval-guide';
import { NumericStepperInput } from '@/components/NumericStepperInput';
import type {
  ActivityMode,
  IntervalWorkoutConfig,
  TempoWorkoutConfig,
  WorkoutManager,
} from '@/engines/workout-manager';

interface StructuredSetupSheetProps {
  open: boolean;
  mode: ActivityMode;
  intervalConfig: IntervalWorkoutConfig;
  tempoConfig: TempoWorkoutConfig;
  manager: WorkoutManager;
  onClose: () => void;
}

export function StructuredSetupSheet({
  open,
  mode,
  intervalConfig,
  tempoConfig,
  manager,
  onClose,
}: StructuredSetupSheetProps) {
  const isTempo = mode === ACTIVITY_MODES.TEMPO;

  // Interval state
  const [ivWarmMin, setIvWarmMin] = useState(3);
  const [ivWorkMin, setIvWorkMin] = useState(1);
  const [ivWorkSec, setIvWorkSec] = useState(0);
  const [ivRecMin, setIvRecMin] = useState(1);
  const [ivRecSec, setIvRecSec] = useState(0);
  const [ivRounds, setIvRounds] = useState(8);
  const [ivCoolMin, setIvCoolMin] = useState(3);

  // Tempo state
  const [tpWarmMin, setTpWarmMin] = useState(5);
  const [tpDurMin, setTpDurMin] = useState(20);
  const [tpCoolMin, setTpCoolMin] = useState(5);
  const [tpPaceMin, setTpPaceMin] = useState(5);
  const [tpPaceSec, setTpPaceSec] = useState(30);

  useEffect(() => {
    if (!open) return;
    if (isTempo) {
      setTpWarmMin(Math.floor(tempoConfig.warmupDurationSec / 60));
      setTpDurMin(Math.max(1, Math.round(tempoConfig.tempoDurationSec / 60)));
      setTpCoolMin(Math.floor(tempoConfig.cooldownDurationSec / 60));
      setTpPaceMin(Math.floor(tempoConfig.targetPaceSecPerKm / 60));
      setTpPaceSec(tempoConfig.targetPaceSecPerKm % 60);
    } else {
      setIvWarmMin(Math.floor(intervalConfig.warmupDurationSec / 60));
      setIvWorkMin(Math.floor(intervalConfig.workDurationSec / 60));
      setIvWorkSec(intervalConfig.workDurationSec % 60);
      setIvRecMin(Math.floor(intervalConfig.recoveryDurationSec / 60));
      setIvRecSec(intervalConfig.recoveryDurationSec % 60);
      setIvRounds(intervalConfig.targetRounds);
      setIvCoolMin(Math.floor(intervalConfig.cooldownDurationSec / 60));
    }
  }, [open, isTempo, intervalConfig, tempoConfig]);

  if (!open) return null;

  const handleApply = () => {
    if (isTempo) {
      void manager.updateTempoConfig({
        warmupDurationSec: tpWarmMin * 60,
        tempoDurationSec: Math.max(60, tpDurMin * 60),
        cooldownDurationSec: tpCoolMin * 60,
        targetPaceSecPerKm: Math.max(180, tpPaceMin * 60 + tpPaceSec),
      });
    } else {
      void manager.updateIntervalConfig({
        warmupDurationSec: ivWarmMin * 60,
        workDurationSec: Math.max(15, ivWorkMin * 60 + ivWorkSec),
        recoveryDurationSec: Math.max(15, ivRecMin * 60 + ivRecSec),
        targetRounds: Math.max(1, ivRounds),
        cooldownDurationSec: ivCoolMin * 60,
      });
    }
    onClose();
  };

  return (
    <div
      className="bottom-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="structured-sheet-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bottom-sheet-card bottom-sheet-tall">
        <div className="sheet-header">
          <h2 id="structured-sheet-title" className="sheet-title">
            {isTempo ? 'Tempo Run Setup' : 'Interval Workout Setup'}
          </h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close setup"
            onClick={onClose}
          >
            <i className="ri-close-line" aria-hidden="true" />
          </button>
        </div>

        <div className="settings-list">
          {isTempo ? (
            <>
              <div className="rw-field-card">
                <div className="setting-title">Target Tempo Pace (/km)</div>
                <div className="setting-desc">
                  Live pace zone alert (±15s/km tolerance) during the Tempo block.
                </div>
                <div className="rw-time-inputs">
                  <div className="rw-input-pair">
                    <span>Min</span>
                    <NumericStepperInput
                      value={tpPaceMin}
                      min={3}
                      max={11}
                      step={1}
                      ariaLabel="Target pace minutes"
                      compact
                      onChange={setTpPaceMin}
                    />
                  </div>
                  <div className="rw-input-pair">
                    <span>Sec</span>
                    <NumericStepperInput
                      value={tpPaceSec}
                      min={0}
                      max={55}
                      step={5}
                      ariaLabel="Target pace seconds"
                      compact
                      onChange={setTpPaceSec}
                    />
                  </div>
                </div>
              </div>

              <div className="rw-field-card">
                <div className="setting-title">Tempo Block (Min)</div>
                <NumericStepperInput
                  value={tpDurMin}
                  min={5}
                  max={90}
                  step={5}
                  ariaLabel="Tempo duration minutes"
                  compact
                  onChange={setTpDurMin}
                />
              </div>

              <div className="rw-field-card">
                <div className="setting-title">Warm-Up &amp; Cool-Down (Min)</div>
                <div className="rw-time-inputs">
                  <div className="rw-input-pair">
                    <span>Warm</span>
                    <NumericStepperInput
                      value={tpWarmMin}
                      min={0}
                      max={30}
                      step={1}
                      ariaLabel="Warm-up minutes"
                      compact
                      onChange={setTpWarmMin}
                    />
                  </div>
                  <div className="rw-input-pair">
                    <span>Cool</span>
                    <NumericStepperInput
                      value={tpCoolMin}
                      min={0}
                      max={30}
                      step={1}
                      ariaLabel="Cool-down minutes"
                      compact
                      onChange={setTpCoolMin}
                    />
                  </div>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="rw-field-card">
                <div className="setting-title">Work (Fast)</div>
                <div className="rw-time-inputs">
                  <div className="rw-input-pair">
                    <span>Min</span>
                    <NumericStepperInput
                      value={ivWorkMin}
                      min={0}
                      max={30}
                      step={1}
                      ariaLabel="Work minutes"
                      compact
                      onChange={setIvWorkMin}
                    />
                  </div>
                  <div className="rw-input-pair">
                    <span>Sec</span>
                    <NumericStepperInput
                      value={ivWorkSec}
                      min={0}
                      max={55}
                      step={5}
                      ariaLabel="Work seconds"
                      compact
                      onChange={setIvWorkSec}
                    />
                  </div>
                </div>
              </div>

              <div className="rw-field-card">
                <div className="setting-title">Recovery (Easy)</div>
                <div className="rw-time-inputs">
                  <div className="rw-input-pair">
                    <span>Min</span>
                    <NumericStepperInput
                      value={ivRecMin}
                      min={0}
                      max={30}
                      step={1}
                      ariaLabel="Recovery minutes"
                      compact
                      onChange={setIvRecMin}
                    />
                  </div>
                  <div className="rw-input-pair">
                    <span>Sec</span>
                    <NumericStepperInput
                      value={ivRecSec}
                      min={0}
                      max={55}
                      step={5}
                      ariaLabel="Recovery seconds"
                      compact
                      onChange={setIvRecSec}
                    />
                  </div>
                </div>
              </div>

              <div className="rw-field-card">
                <div className="setting-title">Rounds</div>
                <NumericStepperInput
                  value={ivRounds}
                  min={1}
                  max={30}
                  step={1}
                  ariaLabel="Interval rounds"
                  compact
                  onChange={setIvRounds}
                />
              </div>

              <div className="rw-field-card">
                <div className="setting-title">Warm-Up &amp; Cool-Down (Min)</div>
                <div className="rw-time-inputs">
                  <div className="rw-input-pair">
                    <span>Warm</span>
                    <NumericStepperInput
                      value={ivWarmMin}
                      min={0}
                      max={30}
                      step={1}
                      ariaLabel="Warm-up minutes"
                      compact
                      onChange={setIvWarmMin}
                    />
                  </div>
                  <div className="rw-input-pair">
                    <span>Cool</span>
                    <NumericStepperInput
                      value={ivCoolMin}
                      min={0}
                      max={30}
                      step={1}
                      ariaLabel="Cool-down minutes"
                      compact
                      onChange={setIvCoolMin}
                    />
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        <button type="button" className="btn btn-primary btn-compact" onClick={handleApply}>
          Apply Setup
        </button>
      </div>
    </div>
  );
}
