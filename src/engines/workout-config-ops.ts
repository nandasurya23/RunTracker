import { getGpsConfigForMode, type GpsConfig, type GpsTrackProcessor } from './gps-engine';
import type { CadenceMetronomeConfig } from './audio-manager';
import {
  ACTIVITY_MODES,
  type ActivityMode,
  type IntervalGuideEngine,
  type RunWalkConfig,
} from './interval-guide';
import type {
  IntervalWorkoutConfig,
  StructuredWorkoutEngine,
  TempoWorkoutConfig,
} from './structured-guide';
import { normalizeMetronomeConfig } from './cadence-metronome';
import { isActiveRunningPhase } from './workout-helpers';
import type { MediaSessionController } from './media-session-controller';
import type { StepCounterEngine } from './step-counter';
import type {
  AudioManagerLike,
  BodyFeelRating,
  EffortRating,
  HydrationAlertConfig,
  PaceGuardrailConfig,
  PreferencesPatch,
  RunContextTag,
  SavedActivityRecord,
  StravaSyncMeta,
  StorageManagerLike,
  UiPreferences,
  VirtualPacerConfig,
  WorkoutGoalConfig,
  WorkoutState,
} from './workout-types';
import { WORKOUT_STATES } from './workout-types';

export interface ConfigOpsHost {
  state: WorkoutState;
  sessionId: string | null;
  activityMode: ActivityMode;
  config: GpsConfig;
  isTimerOnly: boolean;
  movingDistanceMeters: number;
  userMutatedBeforeInit: boolean;
  runWalkConfig: RunWalkConfig;
  intervalConfig: IntervalWorkoutConfig;
  tempoConfig: TempoWorkoutConfig;
  virtualPacer: VirtualPacerConfig;
  hydrationAlert: HydrationAlertConfig;
  paceGuardrail: PaceGuardrailConfig;
  workoutGoal: WorkoutGoalConfig;
  metronome: CadenceMetronomeConfig;
  uiPreferences: UiPreferences;
  savedActivities: SavedActivityRecord[];
  historyVersion: number;
  audioManager: AudioManagerLike;
  storageManager: StorageManagerLike;
  trackProcessor: GpsTrackProcessor;
  stepCounter: StepCounterEngine;
  intervalGuide: IntervalGuideEngine;
  structuredGuide: StructuredWorkoutEngine;
  mediaSession: MediaSessionController;
  emit(): void;
  resumeWorkout(): boolean;
  pauseWorkout(isAuto?: boolean): boolean;
  announceLiveStatus(): unknown;
  recordManualLap(): boolean;
  updatePreferences(partial: PreferencesPatch): Promise<void>;
}

export function syncWorkoutMediaSession(host: ConfigOpsHost): void {
  const prefs = host.audioManager.getPreferences();
  const isHandsFree = prefs.twsMode === 'hands_free';
  const isActiveState =
    host.state === WORKOUT_STATES.RECORDING || host.state === WORKOUT_STATES.PAUSED;

  if (!isHandsFree || !isActiveState) {
    host.mediaSession.deactivate();
    return;
  }

  const playbackState = host.state === WORKOUT_STATES.RECORDING ? 'playing' : 'paused';
  const distKm = (host.movingDistanceMeters / 1000).toFixed(2);
  const title =
    host.state === WORKOUT_STATES.PAUSED
      ? `PACELINE · Paused (${distKm} km)`
      : host.isTimerOnly
        ? 'PACELINE · Co-Pilot Active'
        : `PACELINE · Running (${distKm} km)`;

  if (!host.mediaSession.isActive()) {
    host.mediaSession.activate(
      {
        onPlay: () => {
          host.resumeWorkout();
        },
        onPause: () => {
          host.pauseWorkout();
        },
        onNextTrack: () => {
          host.announceLiveStatus();
        },
        onPreviousTrack: () => {
          host.recordManualLap();
        },
      },
      { title },
      playbackState
    );
  } else {
    host.mediaSession.updateState(playbackState, { title });
  }
}

export async function runSetActivityMode(
  host: ConfigOpsHost,
  mode: ActivityMode
): Promise<boolean> {
  if (host.state !== WORKOUT_STATES.IDLE && host.state !== WORKOUT_STATES.READY) return false;
  if (!new Set<string>(Object.values(ACTIVITY_MODES)).has(mode)) return false;
  host.activityMode = mode;
  host.config = getGpsConfigForMode(mode);
  host.trackProcessor.setConfig(host.config);
  if (mode === ACTIVITY_MODES.WALK) host.stepCounter.initPassiveProbe();
  if (mode === ACTIVITY_MODES.RUN_WALK) host.intervalGuide.configure(host.runWalkConfig);
  if (mode === ACTIVITY_MODES.INTERVAL) host.structuredGuide.configureInterval(host.intervalConfig);
  if (mode === ACTIVITY_MODES.TEMPO) host.structuredGuide.configureTempo(host.tempoConfig);
  await host.updatePreferences({ activityMode: mode });
  return true;
}

export async function runUpdateMetronome(
  host: ConfigOpsHost,
  partial: Partial<CadenceMetronomeConfig>
): Promise<void> {
  host.metronome = normalizeMetronomeConfig(partial, host.metronome);
  host.audioManager.setMetronomeConfig?.(host.metronome);
  if (host.state === WORKOUT_STATES.RECORDING) {
    if (
      host.metronome.enabled &&
      host.metronome.mode === 'continuous' &&
      isActiveRunningPhase(host)
    ) {
      host.audioManager.startMetronomeContinuous?.();
    } else {
      host.audioManager.stopMetronome?.();
    }
  }
  await host.updatePreferences({ metronome: host.metronome });
}

export async function runUpdatePreferences(
  host: ConfigOpsHost,
  partial: PreferencesPatch
): Promise<void> {
  host.userMutatedBeforeInit = true;
  host.audioManager.unlockAudio();
  host.audioManager.setPreferences(partial);
  if (partial.twsMode !== undefined) {
    syncWorkoutMediaSession(host);
  }
  host.uiPreferences = {
    countdownEnabled: partial.countdownEnabled ?? host.uiPreferences.countdownEnabled,
    daylightMode: partial.daylightMode ?? host.uiPreferences.daylightMode,
    focusMetricsMode: partial.focusMetricsMode ?? host.uiPreferences.focusMetricsMode,
    talkTestEnabled: partial.talkTestEnabled ?? host.uiPreferences.talkTestEnabled,
    autoLockEnabled: partial.autoLockEnabled ?? host.uiPreferences.autoLockEnabled,
    autoPauseEnabled: partial.autoPauseEnabled ?? host.uiPreferences.autoPauseEnabled,
    experienceLevel:
      partial.experienceLevel === 'beginner' ||
      partial.experienceLevel === 'standard' ||
      partial.experienceLevel === 'pro'
        ? partial.experienceLevel
        : host.uiPreferences.experienceLevel ?? 'standard',
    reference5kSec:
      partial.reference5kSec === null
        ? null
        : typeof partial.reference5kSec === 'number' &&
            Number.isFinite(partial.reference5kSec) &&
            partial.reference5kSec >= 900 &&
            partial.reference5kSec <= 3600
          ? Math.round(partial.reference5kSec)
          : host.uiPreferences.reference5kSec ?? null,
  };
  host.emit();
  await host.storageManager.savePreferences({
    ...host.audioManager.getPreferences(),
    ...host.uiPreferences,
    activityMode: host.activityMode,
    runWalkConfig: host.runWalkConfig,
    intervalConfig: host.intervalConfig,
    tempoConfig: host.tempoConfig,
    virtualPacer: host.virtualPacer,
    hydrationAlert: host.hydrationAlert,
    paceGuardrail: host.paceGuardrail,
    workoutGoal: host.workoutGoal,
    metronome: host.metronome,
  });
}

export async function runUpdateSavedActivityMetadata(
  host: ConfigOpsHost,
  activityId: string,
  patch: {
    effortRating?: EffortRating;
    bodyFeel?: BodyFeelRating;
    runContext?: RunContextTag;
    shoeId?: string | null;
    notes?: string | null;
    stravaSync?: StravaSyncMeta | null;
  }
): Promise<SavedActivityRecord | null> {
  const updated = await host.storageManager.updateCompletedActivityMetadata?.(activityId, patch);
  if (updated) {
    host.savedActivities = await host.storageManager.listCompletedActivities({
      includeSegments: false,
    });
    host.historyVersion += 1;
    host.emit();
  }
  return updated ?? null;
}

export async function runRestoreActivitiesFromBackup(
  host: ConfigOpsHost,
  records: ReadonlyArray<SavedActivityRecord>
): Promise<number> {
  const count = (await host.storageManager.importCompletedActivities?.(records)) ?? 0;
  if (count > 0) {
    host.savedActivities = await host.storageManager.listCompletedActivities({
      includeSegments: false,
    });
    host.historyVersion += 1;
    host.emit();
  }
  return count;
}

export function buildRawGpsTelemetryJson(host: ConfigOpsHost): string {
  return JSON.stringify(
    {
      engineVersion: '3.0',
      exportedAt: new Date().toISOString(),
      sessionId: host.sessionId,
      activityMode: host.activityMode,
      config: host.config,
      stats: host.trackProcessor.getDebugStats(),
      movingDistanceMeters: host.movingDistanceMeters,
      entries: host.trackProcessor.getRawTelemetry(),
    },
    null,
    2
  );
}
