import type { AccuracyLevel, GpsConfig, GpsFilterReasons, LapSplit } from './gps-math';
import type {
  AudioCoachStyle,
  CoachVolumeLevel,
  FeedbackCapabilities,
  FeedbackPreferences,
  TwsAudioMode,
  VoiceCoachLanguage,
} from './audio-patterns';
import type { CadenceMetronomeConfig } from './cadence-metronome';
import type {
  PaceGuardrailConfig,
  PaceGuardrailSnapshot,
  WorkoutGoalConfig,
  WorkoutGoalSnapshot,
} from './sportwatch-coach';
import type {
  ActivityMode,
  IntervalCue,
  IntervalGuideSnapshot,
  IntervalPhase,
  IntervalSplit,
  PhaseSummary,
  PhaseSummaryBucket,
  RunWalkConfig,
} from './interval-presets';
import type { StepSnapshot } from './step-counter';
import type {
  IntervalWorkoutConfig,
  StructuredGuideSnapshot,
  TempoPaceZone,
  TempoWorkoutConfig,
} from './structured-guide';

import type {
  HydrationAlertConfig,
  VirtualPacerConfig,
  VirtualPacerSnapshot,
} from './virtual-pacer';
import type { StravaSyncMeta, StravaSyncStatus } from './storage-types';

export type {
  AccuracyLevel,
  ActivityMode,
  AudioCoachStyle,
  CadenceMetronomeConfig,
  CoachVolumeLevel,
  FeedbackCapabilities,
  FeedbackPreferences,
  GpsConfig,
  HydrationAlertConfig,
  IntervalCue,
  IntervalGuideSnapshot,
  IntervalPhase,
  IntervalSplit,
  IntervalWorkoutConfig,
  PaceGuardrailConfig,
  PaceGuardrailSnapshot,
  PhaseSummary,
  PhaseSummaryBucket,
  RunWalkConfig,
  StepSnapshot,
  StravaSyncMeta,
  StravaSyncStatus,
  StructuredGuideSnapshot,
  TempoPaceZone,
  TempoWorkoutConfig,
  TwsAudioMode,
  VirtualPacerConfig,
  VirtualPacerSnapshot,
  VoiceCoachLanguage,
  WorkoutGoalConfig,
  WorkoutGoalSnapshot,
};

export const WORKOUT_STATES = Object.freeze({
  IDLE: 'IDLE',
  READY: 'READY',
  RECORDING: 'RECORDING',
  PAUSED: 'PAUSED',
  FINISHED: 'FINISHED',
} as const);

export type WorkoutState = (typeof WORKOUT_STATES)[keyof typeof WORKOUT_STATES];
export type EffortRating = 'easy' | 'moderate' | 'hard' | null;
export type BodyFeelRating = 'fresh' | 'sore' | 'pain' | null;
export type RunContextTag = 'normal' | 'hot' | 'tired';
export type RunIntent = 'general' | 'easy' | 'long' | 'race';
export type RecoveryAction = 'resume' | 'save_last' | 'discard';

export type GpsPermissionStatus =
  | 'prompt'
  | 'unsupported'
  | 'checking'
  | 'acquiring'
  | 'granted'
  | 'denied';

export interface RawGpsPosition {
  lat: number;
  lng: number;
  accuracy: number;
  timestampMs: number;
  speedMps?: number | null;
  headingDeg?: number | null;
  altitudeMeters?: number | null;
  altitudeAccuracyMeters?: number | null;
}

export interface GpsErrorInfo {
  code: string | number;
  message: string;
}

export interface UserPosition {
  lat: number;
  lng: number;
  accuracy: number;
  timestampMs: number;
}

export interface BannerNotice {
  eventType: string;
  tone: string;
  title: string;
  detail: string;
}

export type ExperienceLevel = 'beginner' | 'standard' | 'pro';

export interface UiPreferences {
  countdownEnabled: boolean;
  daylightMode: boolean;
  focusMetricsMode: boolean;
  talkTestEnabled: boolean;
  autoLockEnabled: boolean;
  autoPauseEnabled: boolean;
  experienceLevel?: ExperienceLevel;
  reference5kSec?: number | null;
}

export interface RoutePoint {
  lat: number;
  lng: number;
  rawLat?: number;
  rawLng?: number;
  accuracy: number;
  timestampMs: number;
  cumulativeDistanceMeters: number;
  speedMps?: number | null;
  phaseType: string;
  altitudeMeters?: number | null;
}

export interface RouteSegment {
  segmentIndex: number;
  points: RoutePoint[];
}

export interface TrackPoint extends RoutePoint {
  sessionId: string | null;
  seq: number;
  segmentIndex: number;
  movingTimeMs: number;
}

export type LapRecord = LapSplit;

export interface StorageStatusInfo {
  available: boolean;
  status: string;
  lastSavedAtMs: number | null;
  lastError: { code: string; message: string } | null;
}

export interface SavedActivityRecord {
  id: string;
  schemaVersion: number;
  activityMode: ActivityMode;
  startedAtMs: number | null;
  finishedAtMs: number;
  savedAtMs: number;
  movingTimeMs: number;
  elapsedTimeMs: number;
  distanceMeters: number;
  distanceSource?: 'gps' | 'manual';
  averagePaceSecPerKm: number | null;
  elapsedPaceSecPerKm?: number | null;
  averageSpeedKmh?: number | null;
  maxSpeedKmh?: number | null;
  steps: number | null;
  stepSource: string;
  laps: LapRecord[];
  elevationGainMeters?: number | null;
  effortRating: EffortRating;
  bodyFeel?: BodyFeelRating;
  runContext?: RunContextTag;
  runIntent?: RunIntent;
  shoeId?: string | null;
  notes?: string | null;
  stravaSync?: StravaSyncMeta | null;
  runWalkConfig: RunWalkConfig | null;
  intervalSplits: IntervalSplit[];
  phaseSummary: PhaseSummary | null;
  segments: RouteSegment[];
}

export interface ActiveSessionRecord {
  id: 'current';
  schemaVersion: number;
  activityMode: ActivityMode;
  isTimerOnly?: boolean;
  sessionId: string | null;
  status: WorkoutState;
  startedAtMs: number | null;
  finishedAtMs: number | null;
  updatedAtMs: number;
  lastActiveSegmentStartMs: number | null;
  lastPausedAtMs: number | null;
  accumulatedMovingTimeMs: number;
  accumulatedPausedTimeMs: number;
  stationaryMs?: number;
  movingDistanceMeters: number;
  steps: number | null;
  stepSensorConfirmed: boolean;
  segmentIndex: number;
  pointCount: number;
  laps: LapRecord[];
  elevationGainMeters?: number | null;
  lastCompletedLapBoundaryMs: number;
  lastBreathCheckIndex: number;
  lastPacerCheckIndex?: number;
  lastHydrationCheckIndex?: number;
  lastSplitCueIndex?: number;
  goalCoachState?: {
    halfwayTriggered: boolean;
    finalKickTriggered: boolean;
    goalTriggered: boolean;
  } | null;
  effortRating: EffortRating;
  bodyFeel?: BodyFeelRating;
  runContext?: RunContextTag;
  runIntent?: RunIntent;
  shoeId?: string | null;
  notes?: string | null;
  stravaSync?: StravaSyncMeta | null;
  runWalkConfig: RunWalkConfig | null;
  intervalState: Record<string, unknown> | null;
  structuredState?: Record<string, unknown> | null;
  revision: number;
}

export interface PendingRecovery {
  corrupted?: boolean;
  session?: Partial<ActiveSessionRecord>;
  points?: TrackPoint[];
  integrityRepaired?: boolean;
  error?: { code: string; message: string };
}

export interface DebugStats {
  rawGpsPoints: number;
  acceptedGpsPoints: number;
  filteredGpsPoints: number;
  filterReasons: GpsFilterReasons;
  signalState?: string;
  motionState?: string;
  preciseLocationSuspectedOff?: boolean;
  telemetryCount?: number;
  gpsAccuracyMeters: number | null;
  lastGpsUpdateMs: number | null;
  recordingState: WorkoutState;
  totalDistanceMeters: number;
  storageStatus: string;
  lastSavedAtMs: number | null;
}

export interface WorkoutSnapshot {
  state: WorkoutState;
  isAutoPaused: boolean;
  isTimerOnly: boolean;
  activityMode: ActivityMode;
  runWalkConfig: RunWalkConfig;
  intervalConfig: IntervalWorkoutConfig;
  tempoConfig: TempoWorkoutConfig;
  virtualPacer: VirtualPacerConfig;
  virtualPacerStatus: VirtualPacerSnapshot | null;
  hydrationAlert: HydrationAlertConfig;
  paceGuardrail: PaceGuardrailConfig;
  paceGuardrailStatus: PaceGuardrailSnapshot | null;
  workoutGoal: WorkoutGoalConfig;
  workoutGoalStatus: WorkoutGoalSnapshot | null;
  metronome: CadenceMetronomeConfig;
  structuredGuide: StructuredGuideSnapshot | null;
  elevationGainMeters: number | null;
  bestLap: LapRecord | null;
  gpsSupported: boolean;
  gpsPermissionStatus: GpsPermissionStatus;
  gpsError: GpsErrorInfo | null;
  gpsStale: boolean;
  gpsSignalState?: string;
  motionState?: string;
  locomotionState?: string;
  preciseLocationSuspectedOff?: boolean;
  accuracyMeters: number | null;
  accuracyLevel: AccuracyLevel;
  lastGpsUpdateMs: number | null;
  userPosition: UserPosition | null;
  isOnline: boolean;
  wakeLockSupported: boolean;
  wakeLockActive: boolean;
  wakeLockNotice: string | null;
  bannerNotice: BannerNotice | null;
  pendingRecovery: PendingRecovery | null;
  sessionId: string | null;
  startedAtMs: number | null;
  finishedAtMs: number | null;
  movingDistanceMeters: number;
  movingTimeMs: number;
  elapsedTimeMs: number;
  currentPaceSecPerKm: number | null;
  averagePaceSecPerKm: number | null;
  elapsedPaceSecPerKm?: number | null;
  currentSpeedKmh?: number | null;
  averageSpeedKmh?: number | null;
  maxSpeedKmh?: number | null;
  laps: LapRecord[];
  intervalGuide: IntervalGuideSnapshot | null;
  intervalSplits: IntervalSplit[];
  phaseSummary: PhaseSummary | null;
  effortRating: EffortRating;
  bodyFeel?: BodyFeelRating;
  runContext?: RunContextTag;
  runIntent?: RunIntent;
  shoeId?: string | null;
  notes?: string | null;
  steps: number | null;
  stepSensor: StepSnapshot;
  segments: RouteSegment[];
  routeVersion: number;
  positionVersion: number;
  historyVersion: number;
  pointCount: number;
  feedbackPreferences: FeedbackPreferences;
  uiPreferences: UiPreferences;
  feedbackCapabilities: FeedbackCapabilities;
  storageStatus: StorageStatusInfo;
  savedActivities: SavedActivityRecord[];
  debugStats: DebugStats;
}

export type WorkoutListener = (snapshot: WorkoutSnapshot) => void;

export interface PreferencesPatch {
  audioEnabled?: boolean;
  voiceEnabled?: boolean;
  hapticEnabled?: boolean;
  voiceLanguage?: VoiceCoachLanguage;
  coachStyle?: AudioCoachStyle;
  splitCueMeters?: 500 | 1000 | 2000;
  twsMode?: TwsAudioMode;
  coachVolume?: CoachVolumeLevel;
  coPilotCheckInMinutes?: 0 | 5 | 10 | 15;
  formCuesEnabled?: boolean;
  countdownEnabled?: boolean;
  daylightMode?: boolean;
  focusMetricsMode?: boolean;
  talkTestEnabled?: boolean;
  autoLockEnabled?: boolean;
  autoPauseEnabled?: boolean;
  experienceLevel?: ExperienceLevel;
  reference5kSec?: number | null;
  activityMode?: ActivityMode;
  runWalkConfig?: RunWalkConfig;
  intervalConfig?: IntervalWorkoutConfig;
  tempoConfig?: TempoWorkoutConfig;
  virtualPacer?: VirtualPacerConfig;
  hydrationAlert?: HydrationAlertConfig;
  paceGuardrail?: PaceGuardrailConfig;
  workoutGoal?: WorkoutGoalConfig;
  metronome?: CadenceMetronomeConfig;
}

export interface FeedbackDispatchResult {
  visualNotice?: BannerNotice | null;
  [key: string]: unknown;
}

export interface GpsWatcherLike {
  isSupported(): boolean;
  checkPermissionState(): Promise<string>;
  start(
    onPosition: (rawPos: RawGpsPosition) => void,
    onError: (err: GpsErrorInfo) => void
  ): boolean;
  stop(): void;
  nudge?: () => boolean;
  restart?: () => boolean;
}

export interface AudioManagerLike {
  getPreferences(): FeedbackPreferences;
  setPreferences(nextPrefs: Partial<PreferencesPatch>): void;
  getCapabilities(): FeedbackCapabilities;
  unlockAudio(): boolean;
  setOnHealthChange?(cb: (() => void) | null): void;
  dispatch(eventType: string, payload?: Record<string, unknown>): FeedbackDispatchResult;
  testFeedback(): FeedbackDispatchResult;
  playCountdownTick(step: number): void;
  triggerHapticPulse(durationMs?: number): boolean;
  announceLiveStatus(
    payload: Record<string, unknown>,
    options?: { interrupt?: boolean }
  ): FeedbackDispatchResult;
  stopAll?(options?: { includeMetronome?: boolean }): void;
  destroy?(): void;
  resolveVoicePackLang?(): 'id' | 'en';
  getOfflineVoicePackStatus?(lang?: 'id' | 'en'): Promise<{
    lang: 'id' | 'en';
    cachedCount: number;
    totalCount: number;
    ready: boolean;
    supported: boolean;
  }>;
  downloadOfflineVoicePack?(
    lang?: 'id' | 'en',
    onProgress?: (done: number, total: number) => void
  ): Promise<{
    lang: 'id' | 'en';
    cachedCount: number;
    totalCount: number;
    ready: boolean;
    supported: boolean;
  }>;
  getMetronomeConfig?(): CadenceMetronomeConfig;
  setMetronomeConfig?(next: Partial<CadenceMetronomeConfig>): CadenceMetronomeConfig;
  startMetronomeContinuous?(): void;
  triggerMetronomeKmCheck?(): void;
  previewMetronomeBurst?(durationSec?: number): void;
  stopMetronome?(): void;
}

export interface StorageManagerLike {
  init(): Promise<StorageStatusInfo>;
  getStatus(): StorageStatusInfo;
  loadPreferences(): Promise<Record<string, unknown>>;
  savePreferences(prefs: Record<string, unknown>): Promise<boolean>;
  listCompletedActivities(options?: { includeSegments?: boolean }): Promise<SavedActivityRecord[]>;
  getCompletedActivity?(activityId: string): Promise<SavedActivityRecord | null>;
  loadPendingSession(): Promise<PendingRecovery | null>;
  saveActiveSnapshot(
    record: ActiveSessionRecord,
    batch: TrackPoint[]
  ): Promise<{ ok: boolean; status?: StorageStatusInfo }>;
  saveCompletedActivity(
    record: SavedActivityRecord
  ): Promise<{ ok: boolean; status?: StorageStatusInfo }>;
  discardActiveSession(sessionId?: string | null): Promise<unknown>;
  deleteCompletedActivity(activityId: string): Promise<boolean>;
  updateCompletedActivityMetadata?(
    activityId: string,
    patch: {
      effortRating?: EffortRating;
      bodyFeel?: BodyFeelRating;
      runContext?: RunContextTag;
      shoeId?: string | null;
      notes?: string | null;
      stravaSync?: StravaSyncMeta | null;
    }
  ): Promise<SavedActivityRecord | null>;
  importCompletedActivities?(records: ReadonlyArray<SavedActivityRecord>): Promise<number>;
  requestPersistentStorage?(): Promise<void>;
}

export interface StepCounterLike {
  steps: number;
  sensorConfirmed: boolean;
  status: string;
  initPassiveProbe(): void;
  startCounting(initialSteps?: number): void;
  pauseCounting(): void;
  resumeCounting(): void;
  stopAndReset(): void;
  destroy?(): void;
  requestPermission(): Promise<boolean>;
  getSnapshot(): StepSnapshot;
  requiresPermission?: boolean;
}

export interface WorkoutManagerOptions {
  config?: Partial<GpsConfig>;
  autoSaveIntervalMs?: number;
  uiTickIntervalMs?: number;
  gpsWatcher?: GpsWatcherLike;
  audioManager?: AudioManagerLike;
  storageManager?: StorageManagerLike;
  stepCounter?: StepCounterLike;
}

export interface SaveActivityResult {
  ok: boolean;
  activity?: SavedActivityRecord;
  error?: unknown;
}

const VALID_TRANSITIONS: Readonly<Record<WorkoutState, readonly WorkoutState[]>> = Object.freeze({
  [WORKOUT_STATES.IDLE]: [WORKOUT_STATES.READY],
  [WORKOUT_STATES.READY]: [WORKOUT_STATES.IDLE, WORKOUT_STATES.RECORDING],
  [WORKOUT_STATES.RECORDING]: [WORKOUT_STATES.PAUSED, WORKOUT_STATES.FINISHED],
  [WORKOUT_STATES.PAUSED]: [WORKOUT_STATES.RECORDING, WORKOUT_STATES.FINISHED],
  [WORKOUT_STATES.FINISHED]: [WORKOUT_STATES.IDLE, WORKOUT_STATES.READY],
});

export function canTransition(fromState: WorkoutState, toState: WorkoutState): boolean {
  const allowed = VALID_TRANSITIONS[fromState];
  return Array.isArray(allowed) && allowed.includes(toState);
}

export function generateSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `run_${Date.now()}_${Math.random().toString(16).slice(2, 10)}`;
}

export function formatPaceShort(secPerKm: number | null | undefined): string {
  if (secPerKm == null || !Number.isFinite(secPerKm) || secPerKm <= 0 || secPerKm > 3600) {
    return '--:--';
  }
  const totalSec = Math.round(secPerKm);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
