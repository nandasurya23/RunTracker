'use client';

import { useState } from 'react';
import { ACTIVITY_MODES } from '@/engines/interval-guide';
import type { WorkoutSnapshot } from '@/engines/workout-manager';
import { SplitsTable, type SplitsTabMode } from '@/components/SplitsTable';
import { useI18n } from '@/lib/i18n';

interface LapListDrawerProps {
  open: boolean;
  onClose: () => void;
  snap: WorkoutSnapshot;
}

export function LapListDrawer({ open, onClose, snap }: LapListDrawerProps) {
  const { tr } = useI18n();
  const [tab, setTab] = useState<SplitsTabMode>('intervals');
  if (!open) return null;
  const hasStructuredSplits =
    snap.activityMode === ACTIVITY_MODES.RUN_WALK ||
    snap.activityMode === ACTIVITY_MODES.INTERVAL ||
    snap.activityMode === ACTIVITY_MODES.TEMPO;
  const activeTab: SplitsTabMode = hasStructuredSplits ? tab : 'laps';

  return (
    <div
      className="bottom-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="laps-title"
      hidden={!open}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bottom-sheet-card">
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="sheet-header">
          <h2 id="laps-title" className="sheet-title">
            {tr('Splits & Laps', 'Split & Lap')}
          </h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close laps drawer"
            onClick={onClose}
          >
            <i className="ri-close-line" aria-hidden="true" />
          </button>
        </div>

        <div className="segmented-tabs" hidden={!hasStructuredSplits}>
          <button
            type="button"
            className="tab-chip"
            aria-pressed={activeTab === 'intervals'}
            onClick={() => setTab('intervals')}
          >
            {tr('Intervals', 'Interval')}
          </button>
          <button
            type="button"
            className="tab-chip"
            aria-pressed={activeTab === 'laps'}
            onClick={() => setTab('laps')}
          >
            {tr('1 KM Laps', 'Lap 1 KM')}
          </button>
        </div>

        <div className="laps-scroll-body">
          <SplitsTable
            mode={activeTab}
            laps={snap.laps}
            intervalSplits={snap.intervalSplits}
            totalDistanceMeters={snap.movingDistanceMeters}
            movingTimeMs={snap.movingTimeMs}
          />
        </div>
      </div>
    </div>
  );
}
