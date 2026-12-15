'use client';

import { memo } from 'react';
import type {
  IntervalSplit,
  LapRecord,
  RouteSegment,
} from '@/engines/workout-manager';
import { StaticRouteCanvas } from '@/components/RouteMapView';
import { PaceCurveChart } from '@/components/PaceCurveChart';
import { SplitsTable, type SplitsTabMode } from '@/components/SplitsTable';
import { useI18n } from '@/lib/i18n';

interface ActivityRoutePreviewProps {
  totalRoutePoints: number;
  segments: ReadonlyArray<RouteSegment>;
  isOnline: boolean;
  isDaylight: boolean;
  isRunWalk: boolean;
  renderKey: string;
  onExpandMap: () => void;
}

export const ActivityRoutePreview = memo(function ActivityRoutePreview({
  totalRoutePoints,
  segments,
  isOnline,
  isDaylight,
  isRunWalk,
  renderKey,
  onExpandMap,
}: ActivityRoutePreviewProps) {
  const { tr } = useI18n();

  return (
    <>
      {totalRoutePoints > 0 && (
        <div
          className="summary-map-box summary-map-interactive"
          role="button"
          tabIndex={0}
          aria-label="Expand route map for evaluation"
          onClick={onExpandMap}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onExpandMap();
            }
          }}
        >
          <StaticRouteCanvas
            segments={segments}
            isOnline={isOnline}
            isDaylight={isDaylight}
            renderKey={renderKey}
          />
          <div className="summary-map-legend">
            <span>
              <span className="legend-dot legend-start" />
              {tr('Start', 'Mulai')}
            </span>
            <span>
              <span className="legend-dot legend-finish" />
              {tr('Finish', 'Finis')}
            </span>
            <span className="summary-phase-legend" hidden={!isRunWalk}>
              <span className="legend-dot legend-run" />
              {tr('Run', 'Lari')}
              <span className="legend-dot legend-walk" />
              {tr('Walk', 'Jalan')}
              <span className="legend-dot legend-cool" />
              {tr('Cool', 'Pendinginan')}
            </span>
          </div>
          <span className="summary-map-expand-pill" aria-hidden="true">
            <i className="ri-fullscreen-line" />
            <span>{tr('Expand', 'Perbesar')}</span>
          </span>
        </div>
      )}
    </>
  );
});

interface ActivitySplitsSectionProps {
  laps: ReadonlyArray<LapRecord>;
  intervalSplits: ReadonlyArray<IntervalSplit>;
  distanceMeters: number;
  movingTimeMs: number;
  hasStructuredSplits: boolean;
  effectiveTab: SplitsTabMode;
  targetPaceSecPerKm?: number | null;
  onSelectSplitsTab: (tab: SplitsTabMode) => void;
}

export const ActivitySplitsSection = memo(function ActivitySplitsSection({
  laps,
  intervalSplits,
  distanceMeters,
  movingTimeMs,
  hasStructuredSplits,
  effectiveTab,
  targetPaceSecPerKm,
  onSelectSplitsTab,
}: ActivitySplitsSectionProps) {
  const { tr } = useI18n();

  return (
    <>
      <PaceCurveChart laps={laps} targetPaceSecPerKm={targetPaceSecPerKm} />

      <div className="splits-section">
        <div className="splits-header-bar">
          <h2 className="section-heading">
            {effectiveTab === 'intervals'
              ? tr('INTERVAL SPLITS', 'SPLIT INTERVAL')
              : tr('SPLIT SUMMARY (AUTO LAP 1 KM)', 'RINGKASAN SPLIT (AUTO LAP 1 KM)')}
          </h2>
          <div className="segmented-tabs" hidden={!hasStructuredSplits}>
            <button
              type="button"
              className="tab-chip"
              aria-pressed={effectiveTab === 'intervals'}
              onClick={() => onSelectSplitsTab('intervals')}
            >
              {tr('Intervals', 'Interval')}
            </button>
            <button
              type="button"
              className="tab-chip"
              aria-pressed={effectiveTab === 'laps'}
              onClick={() => onSelectSplitsTab('laps')}
            >
              {tr('1 KM Laps', 'Lap 1 KM')}
            </button>
          </div>
        </div>

        <SplitsTable
          mode={effectiveTab}
          laps={laps}
          intervalSplits={intervalSplits}
          totalDistanceMeters={distanceMeters}
          movingTimeMs={movingTimeMs}
        />
      </div>
    </>
  );
});
