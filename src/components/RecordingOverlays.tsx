'use client';

import dynamic from 'next/dynamic';
import type { ImportedGpxRoute } from '@/engines/gpx-importer';
import {
  WORKOUT_STATES,
  type SavedActivityRecord,
  type WorkoutManager,
  type WorkoutSnapshot,
} from '@/engines/workout-manager';
import type { UserTrainingPlanConfig } from '@/lib/training-plan';
import { useI18n } from '@/lib/i18n';
import {
  ConfirmDialog,
  RecoveryDialog,
  type ConfirmModalConfig,
} from '@/components/DialogsAndOverlays';
import { LapListDrawer } from '@/components/LapListDrawer';

const ActivitySummaryModal = dynamic(
  () => import('@/components/ActivitySummaryModal').then((m) => m.ActivitySummaryModal),
  { ssr: false }
);
const WelcomeGuideModal = dynamic(
  () => import('@/components/WelcomeGuideModal').then((m) => m.WelcomeGuideModal),
  { ssr: false }
);
const FeedbackSettingsSheet = dynamic(
  () => import('@/components/FeedbackSettingsSheet').then((m) => m.FeedbackSettingsSheet),
  { ssr: false }
);
const TrainingPlanSheet = dynamic(
  () => import('@/components/TrainingPlanSheet').then((m) => m.TrainingPlanSheet),
  { ssr: false }
);
const RunWalkSheet = dynamic(
  () => import('@/components/RunWalkSheet').then((m) => m.RunWalkSheet),
  { ssr: false }
);
const StructuredSetupSheet = dynamic(
  () => import('@/components/StructuredSetupSheet').then((m) => m.StructuredSetupSheet),
  { ssr: false }
);
const SavedHistorySheet = dynamic(
  () => import('@/components/SavedHistorySheet').then((m) => m.SavedHistorySheet),
  { ssr: false }
);
const RouteBuilderModal = dynamic(
  () => import('@/components/RouteBuilderModal').then((m) => m.RouteBuilderModal),
  { ssr: false }
);

interface RecordingOverlaysProps {
  snap: WorkoutSnapshot;
  manager: WorkoutManager;
  isDaylight: boolean;
  detailActivity: SavedActivityRecord | null;
  confirmConfig: ConfirmModalConfig | null;
  settingsOpen: boolean;
  settingsInitialTab: 'audio' | 'workout' | 'display';
  guideOpen: boolean;
  guideIsFirstRun: boolean;
  routeBuilderOpen: boolean;
  sharedRouteInitial: ImportedGpxRoute | null;
  guideRoute: ImportedGpxRoute | null;
  lapsOpen: boolean;
  planSheetOpen: boolean;
  trainingPlan: UserTrainingPlanConfig;
  runWalkSheetOpen: boolean;
  structuredSheetOpen: boolean;
  historyOpen: boolean;
  onCloseDetail: () => void;
  onSelectDetailActivity: (act: SavedActivityRecord) => void;
  onActivitySaved?: (activity: SavedActivityRecord, options: { trimPrivacyMeters: number }) => void;
  onActivityMetadataUpdated?: (activity: SavedActivityRecord) => void;
  onSetConfirmConfig: (cfg: ConfirmModalConfig | null) => void;
  onRequestDeleteHistory: (activityId: string) => void;
  onCloseSettings: () => void;
  onCloseGuide: () => void;
  onCloseRouteBuilder: () => void;
  onUseRouteForWorkout: (route: ImportedGpxRoute) => void;
  onCloseLaps: () => void;
  onUpdateTrainingPlan: (next: UserTrainingPlanConfig) => void;
  onClosePlanSheet: () => void;
  onCloseRunWalkSheet: () => void;
  onCloseStructuredSheet: () => void;
  onCloseHistory: () => void;
}

export function RecordingOverlays({
  snap,
  manager,
  isDaylight,
  detailActivity,
  confirmConfig,
  settingsOpen,
  settingsInitialTab,
  guideOpen,
  guideIsFirstRun,
  routeBuilderOpen,
  sharedRouteInitial,
  guideRoute,
  lapsOpen,
  planSheetOpen,
  trainingPlan,
  runWalkSheetOpen,
  structuredSheetOpen,
  historyOpen,
  onCloseDetail,
  onSelectDetailActivity,
  onActivitySaved,
  onActivityMetadataUpdated,
  onSetConfirmConfig,
  onRequestDeleteHistory,
  onCloseSettings,
  onCloseGuide,
  onCloseRouteBuilder,
  onUseRouteForWorkout,
  onCloseLaps,
  onUpdateTrainingPlan,
  onClosePlanSheet,
  onCloseRunWalkSheet,
  onCloseStructuredSheet,
  onCloseHistory,
}: RecordingOverlaysProps) {
  const { tr } = useI18n();

  return (
    <>
      {(snap.state === WORKOUT_STATES.FINISHED || Boolean(detailActivity)) && (
        <ActivitySummaryModal
          snap={snap}
          manager={manager}
          detailActivity={detailActivity}
          onCloseDetail={onCloseDetail}
          onActivitySaved={onActivitySaved}
          onActivityMetadataUpdated={onActivityMetadataUpdated}
          onRequestDiscard={() =>
            onSetConfirmConfig({
              title: tr('Discard Activity?', 'Buang Aktivitas?'),
              desc: tr(
                'This workout has not been saved and will be permanently removed from this device.',
                'Latihan ini belum disimpan dan akan dihapus permanen.'
              ),
              acceptLabel: tr('Discard', 'Buang'),
              onAccept: async () => {
                await manager.discardActivity();
              },
            })
          }
          onRequestDeleteHistory={onRequestDeleteHistory}
        />
      )}

      {structuredSheetOpen && (
        <StructuredSetupSheet
          open={structuredSheetOpen}
          mode={snap.activityMode}
          intervalConfig={snap.intervalConfig}
          tempoConfig={snap.tempoConfig}
          manager={manager}
          onClose={onCloseStructuredSheet}
        />
      )}

      <RecoveryDialog
        recovery={snap.pendingRecovery}
        onResolve={(action) => void manager.recoverSession(action)}
      />
      <ConfirmDialog config={confirmConfig} onCancel={() => onSetConfirmConfig(null)} />

      {settingsOpen && (
        <FeedbackSettingsSheet
          open
          initialTab={settingsInitialTab}
          onClose={onCloseSettings}
          snap={snap}
          manager={manager}
        />
      )}

      {guideOpen && (
        <WelcomeGuideModal
          open={guideOpen}
          isFirstRun={guideIsFirstRun}
          experienceLevel={snap.uiPreferences.experienceLevel ?? 'standard'}
          onSelectExperienceLevel={(level) =>
            void manager.updatePreferences({ experienceLevel: level })
          }
          onClose={onCloseGuide}
        />
      )}

      {routeBuilderOpen && (
        <RouteBuilderModal
          open
          isOnline={snap.isOnline}
          isDaylight={isDaylight}
          userPosition={snap.userPosition}
          initialRoute={sharedRouteInitial || guideRoute}
          isSharedPreview={Boolean(sharedRouteInitial)}
          onClose={onCloseRouteBuilder}
          onUseRouteForWorkout={onUseRouteForWorkout}
        />
      )}

      {lapsOpen && <LapListDrawer open onClose={onCloseLaps} snap={snap} />}

      {planSheetOpen && (
        <TrainingPlanSheet
          open
          plan={trainingPlan}
          onSelectPlan={onUpdateTrainingPlan}
          onClose={onClosePlanSheet}
        />
      )}

      {runWalkSheetOpen && (
        <RunWalkSheet
          open
          config={snap.runWalkConfig}
          activities={snap.savedActivities}
          manager={manager}
          onClose={onCloseRunWalkSheet}
        />
      )}

      {historyOpen && (
        <SavedHistorySheet
          open
          onClose={onCloseHistory}
          activities={snap.savedActivities}
          onSelectActivity={onSelectDetailActivity}
          onRequestDelete={onRequestDeleteHistory}
        />
      )}
    </>
  );
}
