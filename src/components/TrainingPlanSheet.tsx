'use client';

import { useI18n } from '@/lib/i18n';
import {
  TRAINING_PLAN_TEMPLATES,
  type TrainingPlanId,
  type UserTrainingPlanConfig,
} from '@/lib/training-plan';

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
  if (!open) return null;

  const pickPlan = (planId: TrainingPlanId, defaultDays: 3 | 4 = 3) => {
    onSelectPlan({
      planId,
      daysPerWeek: planId === 'build_10k' ? plan.daysPerWeek || defaultDays : 3,
      startedAtMs: plan.planId === planId ? plan.startedAtMs : Date.now(),
    });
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

          {plan.planId === 'build_10k' && (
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

          <button type="button" className="btn btn-primary" onClick={onClose}>
            {tr('Done', 'Selesai')}
          </button>
        </div>
      </div>
    </div>
  );
}
