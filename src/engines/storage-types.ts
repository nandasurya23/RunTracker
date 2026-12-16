/**
 * Local Storage Manager (Native IndexedDB Wrapper, Zero Dependencies)
 * Database: runners_db (version 1)
 * Object Stores:
 *   1. active_session       (keyPath: 'id', singleton key 'current')
 *   2. active_track_points  (keyPath: 'id', autoIncrement, indexes: by_session, by_session_seq)
 *   3. completed_activities (keyPath: 'id', index: by_startedAt)
 *   4. preferences          (keyPath: 'key')
 */

import {
  calculateHaversineMeters,
  computeInterpolatedLaps,
  isValidRawPosition,
  type LapSplit,
} from './gps-engine';
import {
  ACTIVITY_MODES,
  DEFAULT_RUN_WALK_CONFIG,
  normalizeRunWalkConfig,
} from './interval-guide';
import {
  DEFAULT_INTERVAL_CONFIG,
  DEFAULT_TEMPO_CONFIG,
  normalizeIntervalConfig,
  normalizeTempoConfig,
  type IntervalWorkoutConfig,
  type TempoWorkoutConfig,
} from './structured-guide';
import {
  DEFAULT_HYDRATION_ALERT,
  DEFAULT_VIRTUAL_PACER,
  normalizeHydrationConfig,
  normalizeVirtualPacerConfig,
  type HydrationAlertConfig,
  type VirtualPacerConfig,
} from './virtual-pacer';
import {
  DEFAULT_METRONOME_CONFIG,
  normalizeMetronomeConfig,
  type CadenceMetronomeConfig,
} from './cadence-metronome';
import {
  DEFAULT_PACE_GUARDRAIL,
  DEFAULT_WORKOUT_GOAL,
  normalizePaceGuardrailConfig,
  normalizeWorkoutGoalConfig,
  type PaceGuardrailConfig,
  type WorkoutGoalConfig,
} from './sportwatch-coach';
import type {
  AudioCoachStyle,
  CoachVolumeLevel,
  TwsAudioMode,
  VoiceCoachLanguage,
} from './audio-patterns';

export const DB_NAME = 'runners_db';
export const DB_VERSION = 1;

export const STORES = Object.freeze({
  ACTIVE_SESSION: 'active_session',
  ACTIVE_TRACK_POINTS: 'active_track_points',
  COMPLETED_ACTIVITIES: 'completed_activities',
  PREFERENCES: 'preferences',
} as const);

export const STORAGE_STATUS = Object.freeze({
  IDLE: 'idle',
  SAVING: 'saving',
  SAVED: 'saved',
  ERROR: 'error',
  UNAVAILABLE: 'unavailable',
} as const);

export type StorageStatusValue = (typeof STORAGE_STATUS)[keyof typeof STORAGE_STATUS];

export interface StorageError {
  code: string;
  message: string;
}

export interface StorageStatus {
  available: boolean;
  status: StorageStatusValue;
  lastSavedAtMs: number | null;
  lastError: StorageError | null;
}

export interface StoredTrackPoint {
  id?: number;
  sessionId: string;
  seq: number;
  segmentIndex: number;
  lat: number;
  lng: number;
  rawLat?: number;
  rawLng?: number;
  accuracy: number;
  timestampMs: number;
  cumulativeDistanceMeters: number;
  movingTimeMs?: number;
  speedMps?: number | null;
  altitudeMeters?: number | null;
  phaseType?: string;
}

export interface StoredRunWalkConfig {
  presetId: string;
  runDurationSec: number;
  walkDurationSec: number;
  cooldownDurationSec: number;
  targetRounds: number;
  startWith: 'run' | 'walk';
}

export interface StoredRoutePoint {
  lat: number;
  lng: number;
  rawLat?: number;
  rawLng?: number;
  accuracy?: number;
  timestampMs?: number;
  cumulativeDistanceMeters?: number;
  speedMps?: number | null;
  phaseType?: string;
  altitudeMeters?: number | null;
}

export interface StoredRouteSegment {
  segmentIndex?: number;
  points: StoredRoutePoint[];
}

export interface ActiveSessionRecord {
  id?: 'current' | string;
  schemaVersion?: number;
  activityMode?: string;
  isTimerOnly?: boolean;
  sessionId: string;
  status: string;
  startedAtMs: number | null;
  finishedAtMs: number | null;
  updatedAtMs: number;
  lastActiveSegmentStartMs: number | null;
  lastPausedAtMs: number | null;
  accumulatedMovingTimeMs: number;
  accumulatedPausedTimeMs: number;
  movingDistanceMeters: number;
  steps?: number;
  stepSensorConfirmed?: boolean;
  segmentIndex: number;
  pointCount: number;
  laps: unknown[];
  lastCompletedLapBoundaryMs?: number;
  lastBreathCheckIndex?: number;
  lastPacerCheckIndex?: number;
  lastHydrationCheckIndex?: number;
  lastSplitCueIndex?: number;
  goalCoachState?: {
    halfwayTriggered: boolean;
    finalKickTriggered: boolean;
    goalTriggered: boolean;
  } | null;
  effortRating?: 'easy' | 'moderate' | 'hard' | null;
  bodyFeel?: 'fresh' | 'sore' | 'pain' | null;
  runContext?: 'normal' | 'hot' | 'tired';
  shoeId?: string | null;
  notes?: string | null;
  runWalkConfig?: StoredRunWalkConfig | null;
  intervalState?: unknown | null;
  structuredState?: unknown | null;
  revision?: number;
}

export type RecoveredSession =
  | {
      corrupted?: false;
      session: ActiveSessionRecord;
      points: StoredTrackPoint[];
      integrityRepaired: boolean;
    }
  | {
      corrupted: true;
      error: StorageError;
      session?: undefined;
      points?: undefined;
      integrityRepaired?: undefined;
    };

export type StravaSyncStatus = 'idle' | 'uploading' | 'synced' | 'failed';

export interface StravaSyncMeta {
  status: StravaSyncStatus;
  uploadId?: number | null;
  activityId?: number | null;
  syncedAtMs?: number | null;
  lastError?: string | null;
}

export interface CompletedActivity {
  id: string;
  schemaVersion?: number;
  activityMode?: string;
  startedAtMs: number;
  finishedAtMs?: number;
  savedAtMs?: number;
  movingTimeMs?: number;
  elapsedTimeMs?: number;
  distanceMeters: number;
  distanceSource?: 'gps' | 'manual';
  averagePaceSecPerKm?: number | null;
  elapsedPaceSecPerKm?: number | null;
  averageSpeedKmh?: number | null;
  maxSpeedKmh?: number | null;
  steps?: number | null;
  stepSource?: string;
  laps?: unknown[];
  elevationGainMeters?: number | null;
  effortRating?: 'easy' | 'moderate' | 'hard' | null;
  bodyFeel?: 'fresh' | 'sore' | 'pain' | null;
  runContext?: 'normal' | 'hot' | 'tired';
  shoeId?: string | null;
  notes?: string | null;
  stravaSync?: StravaSyncMeta | null;
  runWalkConfig?: StoredRunWalkConfig | null;
  intervalSplits?: unknown[];
  phaseSummary?: unknown | null;
  segments: StoredRouteSegment[];
}

export interface UserPreferencesRecord {
  key: 'feedback_prefs' | string;
  audioEnabled: boolean;
  voiceEnabled: boolean;
  hapticEnabled: boolean;
  voiceLanguage: VoiceCoachLanguage;
  coachStyle: AudioCoachStyle;
  splitCueMeters: 500 | 1000 | 2000;
  twsMode: TwsAudioMode;
  coachVolume: CoachVolumeLevel;
  countdownEnabled: boolean;
  daylightMode: boolean;
  focusMetricsMode: boolean;
  talkTestEnabled: boolean;
  autoLockEnabled: boolean;
  autoPauseEnabled: boolean;
  experienceLevel: 'beginner' | 'standard' | 'pro';
  reference5kSec?: number | null;
  activityMode: string;
  runWalkConfig: StoredRunWalkConfig;
  intervalConfig: IntervalWorkoutConfig;
  tempoConfig: TempoWorkoutConfig;
  virtualPacer: VirtualPacerConfig;
  hydrationAlert: HydrationAlertConfig;
  paceGuardrail: PaceGuardrailConfig;
  workoutGoal: WorkoutGoalConfig;
  metronome: CadenceMetronomeConfig;
  updatedAtMs: number;
}

export interface SaveSnapshotResult {
  ok: boolean;
  status: StorageStatus;
}

export interface SaveCompletedResult {
  ok: boolean;
  status: StorageStatus;
}

export function promisifyRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
  });
}

export function promisifyTransaction(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

export function isValidTrackPoint(pt: unknown): pt is StoredTrackPoint {
  if (!pt || typeof pt !== 'object') return false;
  const candidate = pt as Partial<StoredTrackPoint>;
  return (
    isValidRawPosition(candidate as StoredTrackPoint) &&
    Number.isInteger(candidate.seq) &&
    (candidate.seq as number) >= 0 &&
    Number.isInteger(candidate.segmentIndex) &&
    (candidate.segmentIndex as number) >= 0 &&
    typeof candidate.cumulativeDistanceMeters === 'number' &&
    Number.isFinite(candidate.cumulativeDistanceMeters) &&
    candidate.cumulativeDistanceMeters >= 0
  );
}

/**
 * Replays valid points to recompute distance, segments, and 1 KM auto laps
 * deterministically if snapshot metadata lagged behind.
 */
export function replayDistanceAndSegments(points: StoredTrackPoint[]): {
  sortedPoints: StoredTrackPoint[];
  replayedDistanceMeters: number;
  maxSegmentIndex: number;
  replayedAutoLaps: LapSplit[];
  replayedLapBoundaryMovingMs: number;
} {
  const sorted = [...points].sort((a, b) => a.seq - b.seq);
  let totalDist = 0;
  let prev: StoredTrackPoint | null = null;
  let maxSeg = 0;
  const replayedAutoLaps: LapSplit[] = [];
  let lapBoundaryMovingMs = 0;
  let hasMovingTime = false;

  for (const pt of sorted) {
    if (pt.segmentIndex > maxSeg) maxSeg = pt.segmentIndex;
    const prevDist = totalDist;
    if (prev && prev.segmentIndex === pt.segmentIndex) {
      totalDist += calculateHaversineMeters(prev.lat, prev.lng, pt.lat, pt.lng);
      const prevMoving =
        typeof prev.movingTimeMs === 'number' && Number.isFinite(prev.movingTimeMs)
          ? prev.movingTimeMs
          : null;
      const curMoving =
        typeof pt.movingTimeMs === 'number' && Number.isFinite(pt.movingTimeMs)
          ? pt.movingTimeMs
          : null;
      if (prevMoving !== null && curMoving !== null && curMoving >= prevMoving) {
        hasMovingTime = true;
        const lapRes = computeInterpolatedLaps({
          prevDistMeters: prevDist,
          newDistMeters: totalDist,
          prevMovingMs: prevMoving,
          newMovingMs: curMoving,
          prevTimestampMs: prev.timestampMs,
          newTimestampMs: pt.timestampMs,
          existingLaps: replayedAutoLaps,
          lastLapBoundaryMovingMs: lapBoundaryMovingMs,
        });
        if (lapRes.newLaps.length > 0) {
          replayedAutoLaps.push(...lapRes.newLaps);
          lapBoundaryMovingMs = lapRes.updatedBoundaryMovingMs;
        }
      }
    }
    pt.cumulativeDistanceMeters = totalDist;
    prev = pt;
  }

  return {
    sortedPoints: sorted,
    replayedDistanceMeters: totalDist,
    maxSegmentIndex: maxSeg,
    replayedAutoLaps: hasMovingTime ? replayedAutoLaps : [],
    replayedLapBoundaryMovingMs: hasMovingTime ? lapBoundaryMovingMs : 0,
  };
}

export function createDefaultPreferences(): UserPreferencesRecord {
  return {
    key: 'feedback_prefs',
    audioEnabled: true,
    voiceEnabled: true,
    hapticEnabled: true,
    voiceLanguage: 'auto',
    coachStyle: 'standard',
    splitCueMeters: 1000,
    twsMode: 'with_music',
    coachVolume: 'normal',
    countdownEnabled: false,
    daylightMode: false,
    focusMetricsMode: false,
    talkTestEnabled: true,
    autoLockEnabled: true,
    autoPauseEnabled: false,
    experienceLevel: 'standard',
    reference5kSec: null,
    activityMode: ACTIVITY_MODES.RUN,
    runWalkConfig: { ...DEFAULT_RUN_WALK_CONFIG },
    intervalConfig: { ...DEFAULT_INTERVAL_CONFIG },
    tempoConfig: { ...DEFAULT_TEMPO_CONFIG },
    virtualPacer: { ...DEFAULT_VIRTUAL_PACER },
    hydrationAlert: { ...DEFAULT_HYDRATION_ALERT },
    paceGuardrail: { ...DEFAULT_PACE_GUARDRAIL },
    workoutGoal: { ...DEFAULT_WORKOUT_GOAL },
    metronome: { ...DEFAULT_METRONOME_CONFIG },
    updatedAtMs: Date.now(),
  };
}

export function normalizeStoredPreferences(
  saved: Partial<UserPreferencesRecord> | undefined
): UserPreferencesRecord {
  const defaults = createDefaultPreferences();
  if (!saved) return defaults;
  const validModes = new Set<string>(Object.values(ACTIVITY_MODES));
  const voiceLanguage: VoiceCoachLanguage =
    saved.voiceLanguage === 'auto' || saved.voiceLanguage === 'id' || saved.voiceLanguage === 'en'
      ? saved.voiceLanguage
      : 'auto';
  const coachStyle: AudioCoachStyle =
    saved.coachStyle === 'chime_only' ||
    saved.coachStyle === 'effort_only' ||
    saved.coachStyle === 'standard' ||
    saved.coachStyle === 'race'
      ? saved.coachStyle
      : 'standard';
  const splitCueMeters: 500 | 1000 | 2000 =
    saved.splitCueMeters === 500 || saved.splitCueMeters === 1000 || saved.splitCueMeters === 2000
      ? saved.splitCueMeters
      : 1000;
  const twsMode: TwsAudioMode =
    saved.twsMode === 'hands_free' ? 'hands_free' : 'with_music';
  const coachVolume: CoachVolumeLevel =
    saved.coachVolume === 'boost' ? 'boost' : 'normal';
  const experienceLevel: 'beginner' | 'standard' | 'pro' =
    saved.experienceLevel === 'beginner' ||
    saved.experienceLevel === 'standard' ||
    saved.experienceLevel === 'pro'
      ? saved.experienceLevel
      : 'standard';
  return {
    key: 'feedback_prefs',
    audioEnabled: typeof saved.audioEnabled === 'boolean' ? saved.audioEnabled : true,
    voiceEnabled: typeof saved.voiceEnabled === 'boolean' ? saved.voiceEnabled : true,
    hapticEnabled: typeof saved.hapticEnabled === 'boolean' ? saved.hapticEnabled : true,
    voiceLanguage,
    coachStyle,
    splitCueMeters,
    twsMode,
    coachVolume,
    countdownEnabled: typeof saved.countdownEnabled === 'boolean' ? saved.countdownEnabled : false,
    daylightMode: typeof saved.daylightMode === 'boolean' ? saved.daylightMode : false,
    focusMetricsMode: typeof saved.focusMetricsMode === 'boolean' ? saved.focusMetricsMode : false,
    talkTestEnabled: typeof saved.talkTestEnabled === 'boolean' ? saved.talkTestEnabled : true,
    autoLockEnabled: typeof saved.autoLockEnabled === 'boolean' ? saved.autoLockEnabled : true,
    autoPauseEnabled: typeof saved.autoPauseEnabled === 'boolean' ? saved.autoPauseEnabled : false,
    experienceLevel,
    reference5kSec:
      typeof saved.reference5kSec === 'number' &&
      Number.isFinite(saved.reference5kSec) &&
      saved.reference5kSec >= 900 &&
      saved.reference5kSec <= 3600
        ? Math.round(saved.reference5kSec)
        : null,
    activityMode:
      saved.activityMode && validModes.has(saved.activityMode)
        ? saved.activityMode
        : ACTIVITY_MODES.RUN,
    runWalkConfig: normalizeRunWalkConfig(saved.runWalkConfig, DEFAULT_RUN_WALK_CONFIG),
    intervalConfig: normalizeIntervalConfig(saved.intervalConfig, DEFAULT_INTERVAL_CONFIG),
    tempoConfig: normalizeTempoConfig(saved.tempoConfig, DEFAULT_TEMPO_CONFIG),
    virtualPacer: normalizeVirtualPacerConfig(saved.virtualPacer, DEFAULT_VIRTUAL_PACER),
    hydrationAlert: normalizeHydrationConfig(saved.hydrationAlert, DEFAULT_HYDRATION_ALERT),
    paceGuardrail: normalizePaceGuardrailConfig(saved.paceGuardrail, DEFAULT_PACE_GUARDRAIL),
    workoutGoal: normalizeWorkoutGoalConfig(saved.workoutGoal, DEFAULT_WORKOUT_GOAL),
    metronome: normalizeMetronomeConfig(saved.metronome, DEFAULT_METRONOME_CONFIG),
    updatedAtMs: saved.updatedAtMs || Date.now(),
  };
}

