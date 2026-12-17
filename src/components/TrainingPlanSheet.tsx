'use client';

import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import {
  TRAINING_PLAN_TEMPLATES,
  type PlanQualityMode,
  type TrainingPlanId,
  type UserTrainingPlanConfig,
} from '@/lib/training-plan';
import { NumericStepperInput } from '@/components/NumericStepperInput';

interface TrainingPlanSheetProps {
  open: boolean;
  plan: UserTrainingPlanConfig;
  onSelectPlan: (next: UserTrainingPlanConfig) => void;
  onClose: () => void;
}

export function TrainingPlanSheet({
  open,
  plan,
  onSelectPlan,
  onClose,
}: TrainingPlanSheetProps) {
  const { tr } = useI18n();
  const [pendingSwitch, setPendingSwitch] = useState<{ planId: TrainingPlanId; defaultDays: 3 | 4 | 5 } | null>(null);
  if (!open) return null;

  const applyPlanNow = (planId: TrainingPlanId, defaultDays: 3 | 4 | 5 = 3) => {
    setPendingSwitch(null);
    const keepDays =
      planId === 'build_42k' || planId === 'custom'
        ? plan.daysPerWeek || defaultDays
        : planId === 'build_10k' || planId === 'build_21k'
          ? plan.daysPerWeek === 4
            ? 4
            : defaultDays === 4
              ? 4
              : 3
          : 3;
    const extraCustom: Partial<UserTrainingPlanConfig> =
      planId === 'build_42k'
        ? {
            customTargetKm: plan.planId === 'build_42k' ? (plan.customTargetKm ?? 42.2) : 42.2,
            customTotalWeeks: plan.planId === 'build_42k' ? (plan.customTotalWeeks ?? 16) : 16,
            customPeakLongKm: plan.planId === 'build_42k' ? (plan.customPeakLongKm ?? 32) : 32,
            customQualityMode: plan.planId === 'build_42k' ? (plan.customQualityMode ?? 'tempo') : 'tempo',
          }
        : planId === 'custom'
          ? {
              customTargetKm: plan.planId === 'custom' ? (plan.customTargetKm ?? 10) : 10,
              customTotalWeeks: plan.planId === 'custom' ? (plan.customTotalWeeks ?? 8) : 8,
              customPeakLongKm: plan.planId === 'custom' ? (plan.customPeakLongKm ?? 10) : 10,
              customQualityMode: plan.planId === 'custom' ? (plan.customQualityMode ?? 'tempo') : 'tempo',
            }
          : {};
    onSelectPlan({
      planId,
      daysPerWeek: keepDays,
      startedAtMs: plan.planId === planId ? plan.startedAtMs : Date.now(),
      ...extraCustom,
    });
  };

  const pickPlan = (planId: TrainingPlanId, defaultDays: 3 | 4 | 5 = 3) => {
    if (plan.planId !== 'none' && plan.planId !== planId) {
      setPendingSwitch({ planId, defaultDays });
      return;
    }
    applyPlanNow(planId, defaultDays);
  };

  return (
    <div
      className="bottom-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="plan-sheet-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bottom-sheet-card">
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="sheet-header">
          <h2 id="plan-sheet-title" className="sheet-title">
            {tr('Weekly Training Plan', 'Program Latihan Mingguan')}
          </h2>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            aria-label={tr('Close plan settings', 'Tutup pengaturan program')}
            onClick={onClose}
          >
            <i className="ri-close-line" aria-hidden="true" />
          </button>
        </div>

        <div className="settings-panel">
          <p className="setting-desc" style={{ margin: 0 }}>
            {tr(
              'Stored privately on your phone. Suggestions automatically ease off if you log discomfort or miss a day.',
              'Tersimpan pribadi di HP kamu. Saran otomatis melonggar jika kamu menandai nyeri atau sempat istirahat.'
            )}
          </p>
          {pendingSwitch && (
            <div className="warning-strip" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
              <span>
                {tr(
                  'Switching plans will reset your current week counter to Week 1. Saved runs stay safe.',
                  'Mengganti program akan mereset hitungan minggu ke Minggu 1. Riwayat larimu tetap aman.'
                )}
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-compact"
                  onClick={() => applyPlanNow(pendingSwitch.planId, pendingSwitch.defaultDays)}
                >
                  {tr('Switch Plan', 'Ganti Program')}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-compact"
                  onClick={() => setPendingSwitch(null)}
                >
                  {tr('Cancel', 'Batal')}
                </button>
              </div>
            </div>
          )}

          <div className="settings-list-group">
            {TRAINING_PLAN_TEMPLATES.map((tpl) => {
              const selected = plan.planId === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  className="setting-item setting-item-btn"
                  aria-pressed={selected}
                  onClick={() => pickPlan(tpl.id, tpl.defaultDays)}
                >
                  <div className="setting-row-left">
                    <span className="setting-icon-inline" aria-hidden="true">
                      <i
                        className={selected ? 'ri-checkbox-circle-fill' : 'ri-checkbox-blank-circle-line'}
                        style={selected ? { color: 'var(--color-accent-primary)' } : undefined}
                      />
                    </span>
                    <div className="setting-copy">
                      <div className="setting-title">
                        {tr(tpl.nameEn, tpl.nameId)}{' '}
                        <span className="setting-inline-label" style={{ marginLeft: 4 }}>
                          {tr(tpl.levelHintEn, tpl.levelHintId)}
                        </span>
                      </div>
                      <div className="setting-desc">{tr(tpl.descEn, tpl.descId)}</div>
                    </div>
                  </div>
                </button>
              );
            })}

            <button
              type="button"
              className="setting-item setting-item-btn"
              aria-pressed={plan.planId === 'none'}
              onClick={() => pickPlan('none', 3)}
            >
              <div className="setting-row-left">
                <span className="setting-icon-inline" aria-hidden="true">
                  <i
                    className={
                      plan.planId === 'none'
                        ? 'ri-checkbox-circle-fill'
                        : 'ri-checkbox-blank-circle-line'
                    }
                    style={plan.planId === 'none' ? { color: 'var(--color-accent-primary)' } : undefined}
                  />
                </span>
                <div className="setting-copy">
                  <div className="setting-title">{tr('No Fixed Plan (Flexible)', 'Tanpa Program (Fleksibel)')}</div>
                  <div className="setting-desc">
                    {tr(
                      'Keep smart next-run recovery tips without a weekly schedule.',
                      'Tetap tampilkan saran sesi berikutnya tanpa jadwal mingguan.'
                    )}
                  </div>
                </div>
              </div>
            </button>
          </div>

          {(plan.planId === 'build_10k' || plan.planId === 'build_21k') && (
            <div className="settings-list-group">
              <div className="setting-item-block">
                <div className="setting-control-row">
                  <span className="setting-inline-label">
                    {tr('Runs Per Week', 'Sesi Per Minggu')}
                  </span>
                  <div className="setting-segment-grid-2">
                    {([3, 4] as const).map((days) => (
                      <button
                        key={days}
                        type="button"
                        className="setting-pill-btn"
                        aria-pressed={plan.daysPerWeek === days}
                        onClick={() => onSelectPlan({ ...plan, daysPerWeek: days })}
                      >
                        {days}× / {tr('week', 'minggu')}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {(plan.planId === 'build_42k' || plan.planId === 'custom') && (() => {
            const isMarathon = plan.planId === 'build_42k';
            const totalWeeks = plan.customTotalWeeks ?? (isMarathon ? 16 : 8);
            const targetKm = plan.customTargetKm ?? (isMarathon ? 42.2 : 10);
            const peakLongKm = plan.customPeakLongKm ?? (isMarathon ? 32 : 10);
            const qualityMode: PlanQualityMode = plan.customQualityMode ?? 'tempo';
            const currentWeek = Math.min(
              totalWeeks,
              Math.max(1, Math.floor(Math.max(0, Date.now() - plan.startedAtMs) / (7 * 24 * 60 * 60 * 1000)) + 1)
            );
            return (
              <div className="settings-list-group">
                <div className="setting-item-block">
                  <div className="setting-inline-stack">
                    <div className="setting-pill-row" role="group" aria-label="Runs per week">
                      <span className="setting-inline-label">
                        {tr('Runs / Week', 'Sesi / Minggu')}
                      </span>
                      {([3, 4, 5] as const).map((days) => (
                        <button
                          key={days}
                          type="button"
                          className="setting-pill-btn"
                          aria-pressed={plan.daysPerWeek === days}
                          onClick={() => onSelectPlan({ ...plan, daysPerWeek: days })}
                        >
                          {days}×
                        </button>
                      ))}
                    </div>

                    {plan.planId === 'custom' && (
                      <div className="rw-input-pair setting-inline-controls">
                        <span>{tr('Target Distance (KM)', 'Target Jarak (KM)')}</span>
                        <NumericStepperInput
                          value={targetKm}
                          min={1}
                          max={50}
                          step={0.5}
                          allowDecimal
                          ariaLabel="Custom plan target distance km"
                          compact
                          onChange={(km) =>
                            onSelectPlan({
                              ...plan,
                              customTargetKm: km,
                              customPeakLongKm: Math.min(36, Math.max(4, Math.round(km * 0.85))),
                            })
                          }
                        />
                      </div>
                    )}

                    <div className="rw-input-pair setting-inline-controls">
                      <span>{tr('Duration (Weeks)', 'Durasi (Minggu)')}</span>
                      <NumericStepperInput
                        value={totalWeeks}
                        min={4}
                        max={20}
                        step={1}
                        ariaLabel="Plan duration weeks"
                        compact
                        onChange={(wks) => onSelectPlan({ ...plan, customTotalWeeks: wks })}
                      />
                    </div>

                    <div className="rw-input-pair setting-inline-controls">
                      <span>{tr('Peak Long Run (KM)', 'Long Run Puncak (KM)')}</span>
                      <NumericStepperInput
                        value={peakLongKm}
                        min={4}
                        max={36}
                        step={1}
                        ariaLabel="Peak long run km"
                        compact
                        onChange={(km) => onSelectPlan({ ...plan, customPeakLongKm: km })}
                      />
                    </div>

                    <div className="rw-input-pair setting-inline-controls">
                      <span>{tr('Current Week', 'Minggu Berjalan')}</span>
                      <NumericStepperInput
                        value={currentWeek}
                        min={1}
                        max={totalWeeks}
                        step={1}
                        ariaLabel="Current training week"
                        compact
                        onChange={(wk) =>
                          onSelectPlan({
                            ...plan,
                            startedAtMs: Date.now() - (wk - 1) * 7 * 24 * 60 * 60 * 1000,
                          })
                        }
                      />
                    </div>

                    <div className="setting-pill-row" role="group" aria-label="Quality workout style">
                      <span className="setting-inline-label">
                        {tr('Quality Day', 'Sesi Kualitas')}
                      </span>
                      {(
                        [
                          ['tempo', 'Tempo'],
                          ['interval', 'Interval'],
                          ['easy', tr('Easy Only', 'Santai Saja')],
                        ] as const
                      ).map(([mode, label]) => (
                        <button
                          key={mode}
                          type="button"
                          className="setting-pill-btn"
                          aria-pressed={qualityMode === mode}
                          onClick={() => onSelectPlan({ ...plan, customQualityMode: mode })}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          <button type="button" className="btn btn-primary" onClick={onClose}>
            {tr('Done', 'Selesai')}
          </button>
        </div>
      </div>
    </div>
  );
}
