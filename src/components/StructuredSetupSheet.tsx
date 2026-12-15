'use client';

import { useEffect, useState } from 'react';
import { ACTIVITY_MODES } from '@/engines/interval-guide';
import { NumericStepperInput } from '@/components/NumericStepperInput';
import {
  CUSTOM_WORKOUT_TEMPLATES,
  encodeCustomWorkoutToParam,
  type CustomWorkoutStep,
} from '@/engines/structured-guide';
import { useI18n } from '@/lib/i18n';
import {
  deleteCustomWorkout,
  loadSavedCustomWorkouts,
  saveCustomWorkout,
  type SavedCustomWorkout,
} from '@/lib/custom-workouts';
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
  const { tr } = useI18n();
  const isTempo = mode === ACTIVITY_MODES.TEMPO;

  // Interval state
  const [ivUnit, setIvUnit] = useState<'time' | 'distance' | 'steps'>('time');
  const [customSteps, setCustomSteps] = useState<CustomWorkoutStep[]>([
    ...CUSTOM_WORKOUT_TEMPLATES[0].steps,
  ]);
  const [savedWorkouts, setSavedWorkouts] = useState<SavedCustomWorkout[]>([]);
  const [workoutNameDraft, setWorkoutNameDraft] = useState('');
  const [confirmDeleteWkId, setConfirmDeleteWkId] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [ivWarmMin, setIvWarmMin] = useState(3);
  const [ivWorkMin, setIvWorkMin] = useState(1);
  const [ivWorkSec, setIvWorkSec] = useState(0);
  const [ivRecMin, setIvRecMin] = useState(1);
  const [ivRecSec, setIvRecSec] = useState(0);
  const [ivWorkDist, setIvWorkDist] = useState(400);
  const [ivRecDist, setIvRecDist] = useState(200);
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
    setSavedWorkouts(loadSavedCustomWorkouts());
    setConfirmDeleteWkId(null);
    if (isTempo) {
      setTpWarmMin(Math.floor(tempoConfig.warmupDurationSec / 60));
      setTpDurMin(Math.max(1, Math.round(tempoConfig.tempoDurationSec / 60)));
      setTpCoolMin(Math.floor(tempoConfig.cooldownDurationSec / 60));
      setTpPaceMin(Math.floor(tempoConfig.targetPaceSecPerKm / 60));
      setTpPaceSec(tempoConfig.targetPaceSecPerKm % 60);
    } else {
      if (intervalConfig.customSteps && intervalConfig.customSteps.length > 0) {
        setIvUnit('steps');
        setCustomSteps(intervalConfig.customSteps.map((s) => ({ ...s })));
      } else {
        setIvUnit(intervalConfig.unit === 'distance' ? 'distance' : 'time');
      }
      setShareCopied(false);
      setIvWarmMin(Math.floor(intervalConfig.warmupDurationSec / 60));
      setIvWorkMin(Math.floor(intervalConfig.workDurationSec / 60));
      setIvWorkSec(intervalConfig.workDurationSec % 60);
      setIvRecMin(Math.floor(intervalConfig.recoveryDurationSec / 60));
      setIvRecSec(intervalConfig.recoveryDurationSec % 60);
      setIvWorkDist(intervalConfig.workDistanceMeters ?? 400);
      setIvRecDist(intervalConfig.recoveryDistanceMeters ?? 200);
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
    } else if (ivUnit === 'steps') {
      void manager.updateIntervalConfig({
        customSteps: customSteps.length > 0 ? customSteps : [...CUSTOM_WORKOUT_TEMPLATES[0].steps],
      });
    } else {
      void manager.updateIntervalConfig({
        unit: ivUnit,
        warmupDurationSec: ivWarmMin * 60,
        workDurationSec: Math.max(15, ivWorkMin * 60 + ivWorkSec),
        recoveryDurationSec: Math.max(15, ivRecMin * 60 + ivRecSec),
        workDistanceMeters: Math.max(100, ivWorkDist),
        recoveryDistanceMeters: Math.max(50, ivRecDist),
        targetRounds: Math.max(1, ivRounds),
        cooldownDurationSec: ivCoolMin * 60,
        customSteps: [],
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
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="sheet-header">
          <h2 id="structured-sheet-title" className="sheet-title">
            {isTempo
              ? tr('Tempo Run Setup', 'Atur Tempo Run')
              : tr('Interval Workout Setup', 'Atur Latihan Interval')}
          </h2>
          <button
            type="button"
            className="icon-btn"
            aria-label={tr('Close setup', 'Tutup pengaturan')}
            onClick={onClose}
          >
            <i className="ri-close-line" aria-hidden="true" />
          </button>
        </div>

        <div className="settings-list">
          {isTempo ? (
            <>
              <div className="rw-field-row">
                <div className="setting-title">{tr('Target Tempo Pace (/km)', 'Target Pace Tempo (/km)')}</div>
                <div className="setting-desc">
                  {tr(
                    'Live pace zone alert (±15s/km tolerance) during the Tempo block.',
                    'Peringatan zona pace langsung (toleransi ±15d/km) selama blok Tempo.'
                  )}
                </div>
                <div className="rw-time-inputs">
                  <div className="rw-input-pair">
                    <span>{tr('Min', 'Mnt')}</span>
                    <NumericStepperInput
                      value={tpPaceMin}
                      min={3}
                      max={11}
                      step={1}
                      ariaLabel={tr('Target pace minutes', 'Menit target pace')}
                      compact
                      onChange={setTpPaceMin}
                    />
                  </div>
                  <div className="rw-input-pair">
                    <span>{tr('Sec', 'Dtk')}</span>
                    <NumericStepperInput
                      value={tpPaceSec}
                      min={0}
                      max={55}
                      step={5}
                      ariaLabel={tr('Target pace seconds', 'Detik target pace')}
                      compact
                      onChange={setTpPaceSec}
                    />
                  </div>
                </div>
              </div>

              <div className="rw-field-row">
                <div className="setting-title">{tr('Tempo Block (Min)', 'Blok Tempo (Menit)')}</div>
                <NumericStepperInput
                  value={tpDurMin}
                  min={5}
                  max={90}
                  step={5}
                  ariaLabel={tr('Tempo duration minutes', 'Durasi tempo dalam menit')}
                  compact
                  onChange={setTpDurMin}
                />
              </div>

              <div className="rw-field-row">
                <div className="setting-title">{tr('Warm-Up & Cool-Down (Min)', 'Pemanasan & Pendinginan (Menit)')}</div>
                <div className="rw-time-inputs">
                  <div className="rw-input-pair">
                    <span>{tr('Warm', 'Pemanasan')}</span>
                    <NumericStepperInput
                      value={tpWarmMin}
                      min={0}
                      max={30}
                      step={1}
                      ariaLabel={tr('Warm-up minutes', 'Menit pemanasan')}
                      compact
                      onChange={setTpWarmMin}
                    />
                  </div>
                  <div className="rw-input-pair">
                    <span>{tr('Cool', 'Pendinginan')}</span>
                    <NumericStepperInput
                      value={tpCoolMin}
                      min={0}
                      max={30}
                      step={1}
                      ariaLabel={tr('Cool-down minutes', 'Menit pendinginan')}
                      compact
                      onChange={setTpCoolMin}
                    />
                  </div>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="rw-field-row">
                <div className="setting-title">{tr('Interval Target Unit', 'Satuan Interval')}</div>
                <div className="setting-pill-row" role="group" aria-label="Interval target unit">
                  <button
                    type="button"
                    className="setting-pill-btn"
                    aria-pressed={ivUnit === 'time'}
                    onClick={() => setIvUnit('time')}
                  >
                    {tr('By Time (min:sec)', 'Waktu (mnt:dtk)')}
                  </button>
                  <button
                    type="button"
                    className="setting-pill-btn"
                    aria-pressed={ivUnit === 'distance'}
                    onClick={() => setIvUnit('distance')}
                  >
                    {tr('By Distance (meters)', 'Jarak (meter)')}
                  </button>
                  <button
                    type="button"
                    className="setting-pill-btn"
                    aria-pressed={ivUnit === 'steps'}
                    onClick={() => setIvUnit('steps')}
                  >
                    {tr('Custom Steps', 'Susun Step')}
                  </button>
                </div>
              </div>

              {ivUnit === 'steps' ? (
                <>
                  <div className="rw-field-row">
                    <div className="setting-title">{tr('Multi-Step Templates', 'Template Piramida & Fartlek')}</div>
                    <div className="setting-pill-row">
                      {CUSTOM_WORKOUT_TEMPLATES.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          className="setting-pill-btn"
                          onClick={() => setCustomSteps(tpl.steps.map((s) => ({ ...s })))}
                        >
                          {tpl.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="rw-field-row">
                    <div className="setting-title">
                      {tr('My Saved Workouts', 'Latihan Tersimpan')} ({savedWorkouts.length})
                    </div>
                    <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                      <input
                        type="text"
                        maxLength={48}
                        className="route-name-input"
                        placeholder={tr('Name this workout (e.g. 4x4m)', 'Nama latihan (mis. 4x4mnt)')}
                        value={workoutNameDraft}
                        onChange={(e) => setWorkoutNameDraft(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-secondary btn-compact"
                        disabled={!workoutNameDraft.trim() || customSteps.length === 0}
                        onClick={() => {
                          const updated = saveCustomWorkout(workoutNameDraft, customSteps);
                          setSavedWorkouts(updated);
                          setWorkoutNameDraft('');
                        }}
                      >
                        {tr('Save', 'Simpan')}
                      </button>
                    </div>
                    {savedWorkouts.length > 0 && (
                      <div className="setting-inline-stack" style={{ marginTop: 6 }}>
                        {savedWorkouts.map((wk) => (
                          <div key={wk.id} className="custom-step-row">
                            <button
                              type="button"
                              className="setting-pill-btn"
                              style={{ flex: 1, textAlign: 'left' }}
                              onClick={() => setCustomSteps(wk.steps.map((s) => ({ ...s })))}
                            >
                              {wk.name} · {wk.steps.length} {tr('steps', 'step')}
                            </button>
                            {confirmDeleteWkId === wk.id ? (
                              <button
                                type="button"
                                className="chip-btn chip-btn-xs"
                                onClick={() => {
                                  setSavedWorkouts(deleteCustomWorkout(wk.id));
                                  setConfirmDeleteWkId(null);
                                }}
                              >
                                {tr('Confirm', 'Hapus')}
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="icon-btn icon-btn-sm"
                                aria-label={tr(`Delete ${wk.name}`, `Hapus ${wk.name}`)}
                                onClick={() => setConfirmDeleteWkId(wk.id)}
                              >
                                <i className="ri-delete-bin-line" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="rw-field-row">
                    <div className="setting-title">
                      {tr('Steps', 'Urutan Step')} ({customSteps.length})
                    </div>
                    <div className="setting-inline-stack">
                      {customSteps.map((step, idx) => (
                        <div
                          key={`${step.phase}-${idx}`}
                          className="custom-step-row"
                        >
                          <span className="tabular-nums">
                            {idx + 1}. {step.phase.toUpperCase()} —{' '}
                            {step.distanceTargetMeters
                              ? `${step.distanceTargetMeters}m`
                              : `${Math.floor(step.durationSec / 60)}m${step.durationSec % 60 ? ` ${step.durationSec % 60}s` : ''}`}
                          </span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <button
                              type="button"
                              className="icon-btn icon-btn-sm"
                              aria-label="Decrease step target"
                              onClick={() =>
                                setCustomSteps((prev) =>
                                  prev.map((s, i) => {
                                    if (i !== idx) return s;
                                    if (s.distanceTargetMeters && s.distanceTargetMeters > 0) {
                                      return {
                                        ...s,
                                        distanceTargetMeters: Math.max(100, s.distanceTargetMeters - 100),
                                      };
                                    }
                                    return { ...s, durationSec: Math.max(15, s.durationSec - 15) };
                                  })
                                )
                              }
                            >
                              <i className="ri-subtract-line" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="icon-btn icon-btn-sm"
                              aria-label="Increase step target"
                              onClick={() =>
                                setCustomSteps((prev) =>
                                  prev.map((s, i) => {
                                    if (i !== idx) return s;
                                    if (s.distanceTargetMeters && s.distanceTargetMeters > 0) {
                                      return {
                                        ...s,
                                        distanceTargetMeters: Math.min(5000, s.distanceTargetMeters + 100),
                                      };
                                    }
                                    return { ...s, durationSec: Math.min(3600, s.durationSec + 15) };
                                  })
                                )
                              }
                            >
                              <i className="ri-add-line" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="icon-btn icon-btn-sm"
                              aria-label="Remove step"
                              disabled={customSteps.length <= 1}
                              onClick={() =>
                                setCustomSteps((prev) => prev.filter((_, i) => i !== idx))
                              }
                            >
                              <i className="ri-close-line" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="setting-pill-row" style={{ marginTop: 8 }}>
                      <button
                        type="button"
                        className="setting-pill-btn"
                        onClick={() =>
                          setCustomSteps((prev) => [{ phase: 'warmup', durationSec: 180 }, ...prev])
                        }
                      >
                        + Warm 3m
                      </button>
                      <button
                        type="button"
                        className="setting-pill-btn"
                        onClick={() =>
                          setCustomSteps((prev) => [...prev, { phase: 'work', durationSec: 60 }])
                        }
                      >
                        + Work 1m
                      </button>
                      <button
                        type="button"
                        className="setting-pill-btn"
                        onClick={() =>
                          setCustomSteps((prev) => [
                            ...prev,
                            { phase: 'work', durationSec: 0, distanceTargetMeters: 400 },
                          ])
                        }
                      >
                        + Work 400m
                      </button>
                      <button
                        type="button"
                        className="setting-pill-btn"
                        onClick={() =>
                          setCustomSteps((prev) => [
                            ...prev,
                            { phase: 'recovery', durationSec: 60 },
                          ])
                        }
                      >
                        + Rec 1m
                      </button>
                      <button
                        type="button"
                        className="setting-pill-btn"
                        onClick={() =>
                          setCustomSteps((prev) => [...prev, { phase: 'cooldown', durationSec: 180 }])
                        }
                      >
                        + Cool 3m
                      </button>
                      <button
                        type="button"
                        className="setting-pill-btn"
                        onClick={() => {
                          if (typeof window === 'undefined') return;
                          const encoded = encodeCustomWorkoutToParam(customSteps);
                          const url = `${window.location.origin}${window.location.pathname}?workout=${encodeURIComponent(encoded)}`;
                          void navigator.clipboard
                            ?.writeText(url)
                            .then(() => {
                              setShareCopied(true);
                              setTimeout(() => setShareCopied(false), 2500);
                            })
                            .catch(() => {
                              window.prompt(tr('Copy workout link:', 'Salin tautan latihan:'), url);
                            });
                        }}
                      >
                        <i className="ri-share-line" aria-hidden="true" />{' '}
                        {shareCopied ? tr('Copied!', 'Tersalin!') : tr('Share Link', 'Salin Link')}
                      </button>
                    </div>
                  </div>
                </>
              ) : ivUnit === 'distance' ? (
                <>
                  <div className="rw-field-row">
                    <div className="setting-title">{tr('Work Distance (Meters)', 'Jarak Lari Cepat (Meter)')}</div>
                    <NumericStepperInput
                      value={ivWorkDist}
                      min={100}
                      max={5000}
                      step={100}
                      ariaLabel={tr('Work distance meters', 'Jarak lari cepat dalam meter')}
                      compact
                      onChange={setIvWorkDist}
                    />
                  </div>
                  <div className="rw-field-row">
                    <div className="setting-title">{tr('Recovery Distance (Meters)', 'Jarak Pemulihan (Meter)')}</div>
                    <NumericStepperInput
                      value={ivRecDist}
                      min={50}
                      max={2000}
                      step={50}
                      ariaLabel={tr('Recovery distance meters', 'Jarak pemulihan dalam meter')}
                      compact
                      onChange={setIvRecDist}
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="rw-field-row">
                    <div className="setting-title">{tr('Work (Fast)', 'Lari Cepat (Work)')}</div>
                    <div className="rw-time-inputs">
                      <div className="rw-input-pair">
                        <span>{tr('Min', 'Mnt')}</span>
                        <NumericStepperInput
                          value={ivWorkMin}
                          min={0}
                          max={30}
                          step={1}
                          ariaLabel={tr('Work minutes', 'Menit lari cepat')}
                          compact
                          onChange={setIvWorkMin}
                        />
                      </div>
                      <div className="rw-input-pair">
                        <span>{tr('Sec', 'Dtk')}</span>
                        <NumericStepperInput
                          value={ivWorkSec}
                          min={0}
                          max={55}
                          step={5}
                          ariaLabel={tr('Work seconds', 'Detik lari cepat')}
                          compact
                          onChange={setIvWorkSec}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="rw-field-row">
                    <div className="setting-title">{tr('Recovery (Easy)', 'Pemulihan (Santai)')}</div>
                    <div className="rw-time-inputs">
                      <div className="rw-input-pair">
                        <span>{tr('Min', 'Mnt')}</span>
                        <NumericStepperInput
                          value={ivRecMin}
                          min={0}
                          max={30}
                          step={1}
                          ariaLabel={tr('Recovery minutes', 'Menit pemulihan')}
                          compact
                          onChange={setIvRecMin}
                        />
                      </div>
                      <div className="rw-input-pair">
                        <span>{tr('Sec', 'Dtk')}</span>
                        <NumericStepperInput
                          value={ivRecSec}
                          min={0}
                          max={55}
                          step={5}
                          ariaLabel={tr('Recovery seconds', 'Detik pemulihan')}
                          compact
                          onChange={setIvRecSec}
                        />
                      </div>
                    </div>
                  </div>
                </>
              )}

              {ivUnit !== 'steps' && (
                <>
                  <div className="rw-field-row">
                    <div className="setting-title">{tr('Rounds', 'Jumlah Ronde')}</div>
                    <NumericStepperInput
                      value={ivRounds}
                      min={1}
                      max={30}
                      step={1}
                      ariaLabel={tr('Interval rounds', 'Ronde interval')}
                      compact
                      onChange={setIvRounds}
                    />
                  </div>

                  <div className="rw-field-row">
                    <div className="setting-title">{tr('Warm-Up & Cool-Down (Min)', 'Pemanasan & Pendinginan (Menit)')}</div>
                    <div className="rw-time-inputs">
                      <div className="rw-input-pair">
                        <span>{tr('Warm', 'Pemanasan')}</span>
                        <NumericStepperInput
                          value={ivWarmMin}
                          min={0}
                          max={30}
                          step={1}
                          ariaLabel={tr('Warm-up minutes', 'Menit pemanasan')}
                          compact
                          onChange={setIvWarmMin}
                        />
                      </div>
                      <div className="rw-input-pair">
                        <span>{tr('Cool', 'Pendinginan')}</span>
                        <NumericStepperInput
                          value={ivCoolMin}
                          min={0}
                          max={30}
                          step={1}
                          ariaLabel={tr('Cool-down minutes', 'Menit pendinginan')}
                          compact
                          onChange={setIvCoolMin}
                        />
                      </div>
                    </div>
                  </div>
                </>
              )}
            </>
          )}
        </div>

        <button type="button" className="btn btn-primary btn-compact" onClick={handleApply}>
          {tr('Apply Setup', 'Terapkan Pengaturan')}
        </button>
      </div>
    </div>
  );
}
