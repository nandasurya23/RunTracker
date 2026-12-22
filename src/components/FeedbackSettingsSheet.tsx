'use client';

import { memo, useEffect, useState } from 'react';
import type { WorkoutManager, WorkoutSnapshot } from '@/engines/workout-manager';
import { SettingsAudioTab } from '@/components/settings/SettingsAudioTab';
import { SettingsWorkoutTab } from '@/components/settings/SettingsWorkoutTab';
import { SettingsDisplayTab } from '@/components/settings/SettingsDisplayTab';
import { useI18n } from '@/lib/i18n';

type SettingsTab = 'audio' | 'workout' | 'display';

interface FeedbackSettingsSheetProps {
  open: boolean;
  initialTab?: SettingsTab;
  onClose: () => void;
  snap: WorkoutSnapshot;
  manager: WorkoutManager;
}

function FeedbackSettingsSheetInner({
  open,
  initialTab = 'audio',
  onClose,
  snap,
  manager,
}: FeedbackSettingsSheetProps) {
  const { tr } = useI18n();
  const [tab, setTab] = useState<SettingsTab>(initialTab);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  if (!open) return null;

  return (
    <div
      className="bottom-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bottom-sheet-card">
        <div className="sheet-grabber" aria-hidden="true" />

        <div className="sheet-header">
          <h2 id="settings-title" className="sheet-title">
            {tr('Settings', 'Pengaturan')}
          </h2>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            aria-label={tr('Close settings', 'Tutup pengaturan')}
            onClick={onClose}
          >
            <i className="ri-close-line" aria-hidden="true" />
          </button>
        </div>

        <div className="segmented-tabs" role="tablist" aria-label="Settings sections">
          <button
            type="button"
            id="settings-tab-audio"
            role="tab"
            className="segmented-tab"
            aria-selected={tab === 'audio'}
            aria-controls="settings-panel-audio"
            onClick={() => setTab('audio')}
          >
            <i className="ri-volume-up-line" aria-hidden="true" />
            <span>{tr('Audio', 'Audio')}</span>
          </button>
          <button
            type="button"
            id="settings-tab-workout"
            role="tab"
            className="segmented-tab"
            aria-selected={tab === 'workout'}
            aria-controls="settings-panel-workout"
            onClick={() => setTab('workout')}
          >
            <i className="ri-run-line" aria-hidden="true" />
            <span>{tr('Workout', 'Latihan')}</span>
          </button>
          <button
            type="button"
            id="settings-tab-display"
            role="tab"
            className="segmented-tab"
            aria-selected={tab === 'display'}
            aria-controls="settings-panel-display"
            onClick={() => setTab('display')}
          >
            <i className="ri-smartphone-line" aria-hidden="true" />
            <span>{tr('Device', 'Perangkat')}</span>
          </button>
        </div>

        <div
          id={`settings-panel-${tab}`}
          className="settings-panel"
          role="tabpanel"
          aria-labelledby={`settings-tab-${tab}`}
        >
          {tab === 'audio' && <SettingsAudioTab snap={snap} manager={manager} />}
          {tab === 'workout' && <SettingsWorkoutTab snap={snap} manager={manager} />}
          {tab === 'display' && <SettingsDisplayTab snap={snap} manager={manager} />}
        </div>
      </div>
    </div>
  );
}

export const FeedbackSettingsSheet = memo(
  FeedbackSettingsSheetInner,
  (prev, next) =>
    prev.open === next.open &&
    prev.initialTab === next.initialTab &&
    prev.snap.feedbackPreferences === next.snap.feedbackPreferences &&
    prev.snap.feedbackCapabilities === next.snap.feedbackCapabilities &&
    prev.snap.uiPreferences === next.snap.uiPreferences &&
    prev.snap.metronome === next.snap.metronome &&
    prev.snap.workoutGoal === next.snap.workoutGoal &&
    prev.snap.paceGuardrail === next.snap.paceGuardrail &&
    prev.snap.virtualPacer === next.snap.virtualPacer &&
    prev.snap.hydrationAlert === next.snap.hydrationAlert &&
    prev.snap.activityMode === next.snap.activityMode &&
    prev.snap.tempoConfig === next.snap.tempoConfig &&
    prev.snap.debugStats === next.snap.debugStats
);
