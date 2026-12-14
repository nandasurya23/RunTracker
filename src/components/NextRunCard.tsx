'use client';

import { memo } from 'react';
import { useI18n } from '@/lib/i18n';
import type {
  NextRunApplyAction,
  NextRunRecommendation,
  UserTrainingPlanConfig,
} from '@/lib/training-plan';

interface NextRunCardProps {
  recommendation: NextRunRecommendation;
  trainingPlan: UserTrainingPlanConfig;
  appliedHint: boolean;
  onApply: (action: NextRunApplyAction) => void;
  onOpenPlanSheet: () => void;
  onDismiss: () => void;
}

export const NextRunCard = memo(function NextRunCard({
  recommendation,
  trainingPlan,
  appliedHint,
  onApply,
  onOpenPlanSheet,
  onDismiss,
}: NextRunCardProps) {
  const { tr } = useI18n();

  return (
    <div className={`next-run-card tone-${recommendation.tone}`}>
      <div className="next-run-head">
        <span className="next-run-badge">
          <i
            className={
              recommendation.tone === 'rest'
                ? 'ri-heart-pulse-line'
                : recommendation.tone === 'caution'
                  ? 'ri-alert-line'
                  : 'ri-compass-3-line'
            }
            aria-hidden="true"
          />
          <span>{tr(recommendation.badgeEn, recommendation.badgeId)}</span>
        </span>
        <div className="next-run-head-right">
          {recommendation.weekProgressEn && (
            <span className="next-run-progress tabular-nums">
              {tr(
                recommendation.weekProgressEn,
                recommendation.weekProgressId || recommendation.weekProgressEn
              )}
            </span>
          )}
          <button
            type="button"
            className="banner-close"
            aria-label={tr('Hide next run suggestion', 'Sembunyikan saran latihan')}
            onClick={onDismiss}
          >
            <i className="ri-close-line" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="next-run-title">
        {tr(recommendation.titleEn, recommendation.titleId)}
      </div>
      <div className="next-run-desc">
        {tr(recommendation.detailEn, recommendation.detailId)}
      </div>

      <div className="next-run-actions">
        {recommendation.applyAction && (
          <button
            type="button"
            className="setting-pill-btn"
            aria-pressed={appliedHint}
            onClick={() => onApply(recommendation.applyAction!)}
          >
            <i
              className={appliedHint ? 'ri-check-line' : 'ri-play-circle-line'}
              aria-hidden="true"
            />
            <span>
              {appliedHint
                ? tr('Applied!', 'Diterapkan!')
                : tr(
                    recommendation.applyLabelEn || 'Apply',
                    recommendation.applyLabelId || 'Terapkan'
                  )}
            </span>
          </button>
        )}
        <button
          type="button"
          className="setting-pill-btn"
          onClick={onOpenPlanSheet}
        >
          <i className="ri-calendar-schedule-line" aria-hidden="true" />
          <span>
            {trainingPlan.planId === 'none'
              ? tr('Set Plan', 'Atur Program')
              : tr('Change Plan', 'Ubah Program')}
          </span>
        </button>
      </div>
    </div>
  );
});
