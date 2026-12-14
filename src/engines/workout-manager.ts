/**
 * Workout State Manager & Session Coordinator
 * States: IDLE -> READY -> RECORDING <-> PAUSED -> FINISHED
 */

import {
  ACCURACY_LEVELS, DEFAULT_GPS_CONFIG, GPS_ERROR_CODES, GpsTrackProcessor, GpsWatcher, getGpsConfigForMode,
} from './gps-engine';
import { AudioHapticManager, WORKOUT_EVENTS } from './audio-manager';
import { StorageManager } from './storage-manager';
import { StepCounterEngine } from './step-counter';
import {
  ACTIVITY_MODES, DEFAULT_RUN_WALK_CONFIG, INTERVAL_PHASES, IntervalGuideEngine, computePhaseSummaryFromSplits,
} from './interval-guide';
import { WakeLockController } from './wake-lock';
import { MediaSessionController } from './media-session-controller';
import { AutoPauseDetector } from './workout-goals';
import { ElevationGainTracker } from './gps-elevation';
import {
  DEFAULT_INTERVAL_CONFIG, DEFAULT_TEMPO_CONFIG, StructuredWorkoutEngine,
  normalizeIntervalConfig, normalizeTempoConfig, type IntervalWorkoutConfig, type TempoWorkoutConfig,
} from './structured-guide';
import {
  DEFAULT_HYDRATION_ALERT, DEFAULT_VIRTUAL_PACER,
  normalizeHydrationConfig, normalizeVirtualPacerConfig,
  type HydrationAlertConfig, type VirtualPacerConfig,
} from './virtual-pacer';
import {
  DEFAULT_METRONOME_CONFIG, normalizeMetronomeConfig, type CadenceMetronomeConfig,
} from './cadence-metronome';
import {
  DEFAULT_PACE_GUARDRAIL, DEFAULT_WORKOUT_GOAL,
  GoalCoachTracker, PaceGuardrailTracker,
  normalizePaceGuardrailConfig, normalizeWorkoutGoalConfig,
  type PaceGuardrailConfig, type WorkoutGoalConfig,
} from './sportwatch-coach';
import {
  dispatchIntervalCues, isActiveRunningPhase, runAnnounceLiveStatus, runFinishWorkout, runPauseWorkout,
  runRecordManualLap, runResumeWorkout, runStartWorkout, runWorkoutTick, type TransitionHost,
} from './workout-helpers';
import { checkGpsWatchdog, handleGpsError, handleGpsPosition, type GpsSessionHost } from './workout-gps-handler';
import {
  buildWorkoutSnapshot, runDiscardActivity, runFlushActiveSnapshot,
  runInitSession, runRecoverSession, runSaveActivity, type SessionOpsHost,
} from './workout-session-ops';
import { WORKOUT_STATES } from './workout-types';
import type {
  AccuracyLevel, ActivityMode, AudioManagerLike, BannerNotice, BodyFeelRating, EffortRating,
  FeedbackDispatchResult, GpsConfig, GpsErrorInfo, GpsPermissionStatus, GpsWatcherLike,
  IntervalCue, IntervalSplit, LapRecord, PendingRecovery, PhaseSummary, PreferencesPatch,
  RecoveryAction, RouteSegment, RunContextTag, RunWalkConfig, SaveActivityResult, SavedActivityRecord,
  StepCounterLike, StorageManagerLike, TrackPoint, UiPreferences, UserPosition,
  WorkoutListener, WorkoutManagerOptions, WorkoutSnapshot, WorkoutState,
} from './workout-types';

export * from './workout-types';

export class WorkoutManager {
  config: GpsConfig;
  autoSaveIntervalMs: number;
  uiTickIntervalMs: number;
  gpsWatcher: GpsWatcherLike;
  trackProcessor: GpsTrackProcessor;
  audioManager: AudioManagerLike;
  storageManager: StorageManagerLike;
  stepCounter: StepCounterLike;
  intervalGuide: IntervalGuideEngine;
  wakeLock: WakeLockController;
  activityMode: ActivityMode = ACTIVITY_MODES.RUN;
  runWalkConfig: RunWalkConfig = { ...DEFAULT_RUN_WALK_CONFIG };
  intervalConfig: IntervalWorkoutConfig = { ...DEFAULT_INTERVAL_CONFIG };
  tempoConfig: TempoWorkoutConfig = { ...DEFAULT_TEMPO_CONFIG };
  virtualPacer: VirtualPacerConfig = { ...DEFAULT_VIRTUAL_PACER };
  hydrationAlert: HydrationAlertConfig = { ...DEFAULT_HYDRATION_ALERT };
  paceGuardrail: PaceGuardrailConfig = { ...DEFAULT_PACE_GUARDRAIL };
  workoutGoal: WorkoutGoalConfig = { ...DEFAULT_WORKOUT_GOAL };
  metronome: CadenceMetronomeConfig = { ...DEFAULT_METRONOME_CONFIG };
  paceGuardrailTracker = new PaceGuardrailTracker();
  goalCoachTracker = new GoalCoachTracker();
  lastPacerCheckIndex = 0;
  lastHydrationCheckIndex = 0;
  lastSplitCueIndex = 0;
  structuredGuide = new StructuredWorkoutEngine();
  elevationTracker = new ElevationGainTracker();
  autoPause = new AutoPauseDetector();
  listeners = new Set<WorkoutListener>();

  uiTickTimerId: ReturnType<typeof setInterval> | null = null;
  autoSaveTimerId: ReturnType<typeof setInterval> | null = null;
  gpsWatchdogTimerId: ReturnType<typeof setInterval> | null = null;
  bannerTimerId: ReturnType<typeof setTimeout> | null = null;

  state: WorkoutState = WORKOUT_STATES.IDLE;
  gpsSupported: boolean;
  gpsPermissionStatus: GpsPermissionStatus;
  gpsError: GpsErrorInfo | null = null;
  accuracyMeters: number | null = null;
  accuracyLevel: AccuracyLevel = ACCURACY_LEVELS.UNAVAILABLE;
  lastGpsUpdateMs: number | null = null;
  lastRawGpsCallbackMs: number | null = null;
  lastGpsNudgeMs = 0;
  lastGpsRestartMs = 0;
  gpsRestartBackoffMs = 15000;
  hiddenAtMs: number | null = null;
  userPosition: UserPosition | null = null;
  isOnline: boolean;
  bannerNotice: BannerNotice | null = null;
  pendingRecovery: PendingRecovery | null = null;
  savedActivities: SavedActivityRecord[] = [];
  historyVersion = 0;
  isSaving = false;
  isDiscarding = false;
  isRecovering = false;
  platformListenersBound = false;
  unbindPlatformListeners: (() => void) | null = null;
  userMutatedBeforeInit = false;
  uiPreferences: UiPreferences = {
    countdownEnabled: false,
    daylightMode: false,
    focusMetricsMode: false,
    talkTestEnabled: true,
    autoLockEnabled: true,
    autoPauseEnabled: false,
    experienceLevel: 'standard',
  };

  sessionId: string | null = null;
  isTimerOnly = false;
  startedAtMs: number | null = null;
  finishedAtMs: number | null = null;
  lastActiveSegmentStartMs: number | null = null;
  lastPausedAtMs: number | null = null;
  accumulatedMovingTimeMs = 0;
  accumulatedPausedTimeMs = 0;
  stationaryMs = 0;
  stationarySinceMs: number | null = null;
  movingDistanceMeters = 0;
  segmentIndex = 0;
  pointSeq = 0;
  revision = 0;
  laps: LapRecord[] = [];
  intervalSplits: IntervalSplit[] = [];
  phaseSummary: PhaseSummary | null = null;
  lastLapBoundaryMovingMs = 0;
  lastBreathCheckIndex = 0;
  private notesFlushTimerId: ReturnType<typeof setTimeout> | null = null;
  effortRating: EffortRating = null;
  bodyFeel: BodyFeelRating = null;
  runContext: RunContextTag = 'normal';
  shoeId: string | null = null;
  notes: string | null = null;
  dirtySnapshot = false;
  trackPoints: TrackPoint[] = [];
  bufferedPoints: TrackPoint[] = [];
  cachedSegments: RouteSegment[] = [];
  mediaSession: MediaSessionController;
  routeVersion = 0;
  positionVersion = 0;

  constructor(options: WorkoutManagerOptions = {}) {
    this.config = { ...DEFAULT_GPS_CONFIG, ...(options.config || {}) };
    this.autoSaveIntervalMs = options.autoSaveIntervalMs || 5000;
    this.uiTickIntervalMs = options.uiTickIntervalMs || 1000;
    this.gpsWatcher = options.gpsWatcher || new GpsWatcher(this.config);
    this.trackProcessor = new GpsTrackProcessor(this.config);
    this.audioManager =
      options.audioManager || (new AudioHapticManager() as unknown as AudioManagerLike);
    this.storageManager =
      options.storageManager || (new StorageManager() as unknown as StorageManagerLike);
    this.stepCounter =
      options.stepCounter ||
      new StepCounterEngine({
        onStep: () => {
          // Mark dirty without full-snapshot React re-render on every footstep (1 Hz UI tick refreshes display)
          this.dirtySnapshot = true;
        },
        onStatusChange: () => this.emit(),
      });
    this.intervalGuide = new IntervalGuideEngine(DEFAULT_RUN_WALK_CONFIG);
    this.wakeLock = new WakeLockController(() => this.emit());
    this.mediaSession = new MediaSessionController();
    this.gpsSupported = this.gpsWatcher.isSupported();
    this.gpsPermissionStatus = this.gpsSupported ? 'prompt' : 'unsupported';
    this.isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    this.resetSessionFields();
  }

  resetSessionFields(): void {
    this.sessionId = null;
    this.isTimerOnly = false;
    this.startedAtMs = null;
    this.finishedAtMs = null;
    this.lastActiveSegmentStartMs = null;
    this.lastPausedAtMs = null;
    this.accumulatedMovingTimeMs = 0;
    this.accumulatedPausedTimeMs = 0;
    this.stationaryMs = 0;
    this.stationarySinceMs = null;
    this.movingDistanceMeters = 0;
    this.segmentIndex = 0;
    this.pointSeq = 0;
    this.revision = 0;
    this.laps = [];
    this.intervalSplits = [];
    this.phaseSummary = null;
    this.lastLapBoundaryMovingMs = 0;
    this.lastBreathCheckIndex = 0;
    this.lastPacerCheckIndex = 0;
    this.lastHydrationCheckIndex = 0;
    this.lastSplitCueIndex = 0;
    if (this.notesFlushTimerId !== null) {
      clearTimeout(this.notesFlushTimerId);
      this.notesFlushTimerId = null;
    }
    this.effortRating = null;
    this.bodyFeel = null;
    this.runContext = 'normal';
    this.shoeId = null;
    this.notes = null;
    this.dirtySnapshot = false;
    this.trackPoints = [];
    this.bufferedPoints = [];
    this.cachedSegments = [];
    this.routeVersion += 1;
    this.positionVersion += 1;
    this.trackProcessor.reset();
    this.intervalGuide.reset();
    this.structuredGuide.reset();
    this.elevationTracker.reset();
    this.paceGuardrailTracker.reset();
    this.goalCoachTracker.reset();
    this.audioManager.stopMetronome?.();
    this.stepCounter.stopAndReset();
    this.autoPause.reset();
  }

  getCurrentPhaseType(): string {
    if (this.activityMode === ACTIVITY_MODES.WALK) return INTERVAL_PHASES.WALK;
    if (this.activityMode === ACTIVITY_MODES.RUN_WALK) {
      const p = this.intervalGuide.phase;
      if (p === INTERVAL_PHASES.WALK || p === INTERVAL_PHASES.COOLDOWN) return p;
    }
    if (
      this.activityMode === ACTIVITY_MODES.INTERVAL ||
      this.activityMode === ACTIVITY_MODES.TEMPO
    ) {
      return this.structuredGuide.getCurrentPhase();
    }
    return INTERVAL_PHASES.RUN;
  }

  subscribe(listener: WorkoutListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(): void {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) listener(snapshot);
  }

  showBanner(notice: BannerNotice | null | undefined, durationMs = 4500): void {
    if (this.bannerTimerId !== null) {
      clearTimeout(this.bannerTimerId);
      this.bannerTimerId = null;
    }
    this.bannerNotice = notice ?? null;
    if (notice && durationMs > 0) {
      this.bannerTimerId = setTimeout(() => {
        this.bannerNotice = null;
        this.bannerTimerId = null;
        this.emit();
      }, durationMs);
    }
  }

  computeMovingTimeMs(nowMs = Date.now()): number {
    if (this.state === WORKOUT_STATES.RECORDING && this.lastActiveSegmentStartMs !== null) {
      return this.accumulatedMovingTimeMs + Math.max(0, nowMs - this.lastActiveSegmentStartMs);
    }
    return this.accumulatedMovingTimeMs;
  }

  /**
   * Tracks time spent truly stationary (GPS motion state STATIONARY) while RECORDING,
   * so Average Pace can use real moving time without requiring the runner to press Pause.
   */
  updateStationary(motionState: string | undefined, nowMs: number): void {
    if (this.state !== WORKOUT_STATES.RECORDING) return;
    if (motionState === 'STATIONARY') {
      if (this.stationarySinceMs === null) this.stationarySinceMs = nowMs;
    } else {
      this.closeStationary(nowMs);
    }
  }

  closeStationary(nowMs: number): void {
    if (this.stationarySinceMs !== null) {
      this.stationaryMs += Math.max(0, nowMs - this.stationarySinceMs);
      this.stationarySinceMs = null;
    }
  }

  /** Moving time excluding stationary stops; used only for Average Pace / Speed. */
  computePaceTimeMs(nowMs = Date.now()): number {
    const ongoing =
      this.state === WORKOUT_STATES.RECORDING && this.stationarySinceMs !== null
        ? Math.max(0, nowMs - this.stationarySinceMs)
        : 0;
    return Math.max(0, this.computeMovingTimeMs(nowMs) - this.stationaryMs - ongoing);
  }

  computeElapsedTimeMs(nowMs = Date.now()): number {
    if (this.startedAtMs === null) return 0;
    if (this.state === WORKOUT_STATES.FINISHED && this.finishedAtMs !== null) {
      return Math.max(0, this.finishedAtMs - this.startedAtMs);
    }
    return Math.max(0, nowMs - this.startedAtMs);
  }

  acquireWakeLock(): Promise<void> {
    return this.wakeLock.acquire();
  }

  releaseWakeLock(): Promise<void> {
    return this.wakeLock.release();
  }

  init(): Promise<void> {
    return runInitSession(this as unknown as SessionOpsHost);
  }

  requestGpsAccess(): void {
    if (!this.gpsSupported) {
      this.gpsError = {
        code: GPS_ERROR_CODES.UNSUPPORTED,
        message: 'This browser or device does not support GPS tracking.',
      };
      this.emit();
      return;
    }
    this.gpsError = null;
    this.gpsPermissionStatus = 'checking';
    this.gpsWatcher.stop();
    this.startGpsWatcher();
    this.gpsWatcher.nudge?.();
    this.emit();
  }

  startGpsWatcher(): void {
    const host = this as unknown as GpsSessionHost;
    this.gpsWatcher.start(
      (rawPos) => handleGpsPosition(host, rawPos),
      (err) => handleGpsError(host, err)
    );
    if (this.gpsWatchdogTimerId !== null) clearInterval(this.gpsWatchdogTimerId);
    this.gpsWatchdogTimerId = setInterval(() => checkGpsWatchdog(host, Date.now()), 3000);
  }

  stopGpsWatchdog(): void {
    if (this.gpsWatchdogTimerId !== null) {
      clearInterval(this.gpsWatchdogTimerId);
      this.gpsWatchdogTimerId = null;
    }
  }

  startTimers(): void {
    this.stopTimers();
    this.uiTickTimerId = setInterval(() => {
      runWorkoutTick(this as unknown as TransitionHost, Date.now());
    }, this.uiTickIntervalMs);

    this.autoSaveTimerId = setInterval(() => {
      if (
        (this.state === WORKOUT_STATES.RECORDING || this.state === WORKOUT_STATES.PAUSED) &&
        (this.dirtySnapshot || this.bufferedPoints.length > 0)
      ) {
        void this.flushActiveSnapshot('periodic');
      }
    }, this.autoSaveIntervalMs);
  }

  stopTimers(): void {
    if (this.uiTickTimerId !== null) {
      clearInterval(this.uiTickTimerId);
      this.uiTickTimerId = null;
    }
    if (this.autoSaveTimerId !== null) {
      clearInterval(this.autoSaveTimerId);
      this.autoSaveTimerId = null;
    }
  }

  #handleIntervalCues(cues: IntervalCue[], phaseChanged: boolean): void {
    dispatchIntervalCues(cues, this.audioManager, this.uiPreferences.talkTestEnabled, (n, d) =>
      this.showBanner(n, d)
    );
    if (phaseChanged) {
      this.intervalSplits = [...this.intervalGuide.intervalSplits];
      this.phaseSummary = computePhaseSummaryFromSplits(this.intervalGuide.intervalSplits);
      this.dirtySnapshot = true;
      void this.flushActiveSnapshot('phase_switch');
    }
  }

  flushActiveSnapshot(_reason = 'manual'): Promise<void> {
    return runFlushActiveSnapshot(this as unknown as SessionOpsHost);
  }

  #syncMediaSession(): void {
    const prefs = this.audioManager.getPreferences();
    const isHandsFree = prefs.twsMode === 'hands_free';
    const isActiveState =
      this.state === WORKOUT_STATES.RECORDING || this.state === WORKOUT_STATES.PAUSED;

    if (!isHandsFree || !isActiveState) {
      this.mediaSession.deactivate();
      return;
    }

    const playbackState = this.state === WORKOUT_STATES.RECORDING ? 'playing' : 'paused';
    const distKm = (this.movingDistanceMeters / 1000).toFixed(2);
    const title =
      this.state === WORKOUT_STATES.PAUSED
        ? `PACELINE · Paused (${distKm} km)`
        : this.isTimerOnly
          ? 'PACELINE · Co-Pilot Active'
          : `PACELINE · Running (${distKm} km)`;

    if (!this.mediaSession.isActive()) {
      this.mediaSession.activate(
        {
          onPlay: () => {
            this.resumeWorkout();
          },
          onPause: () => {
            this.pauseWorkout();
          },
          onNextTrack: () => {
            this.announceLiveStatus();
          },
          onPreviousTrack: () => {
            this.recordManualLap();
          },
        },
        { title },
        playbackState
      );
    } else {
      this.mediaSession.updateState(playbackState, { title });
    }
  }

  startWorkout(options?: { timerOnly?: boolean }): boolean {
    const ok = runStartWorkout(this as unknown as TransitionHost, options);
    if (ok) this.#syncMediaSession();
    return ok;
  }
  pauseWorkout(isAuto = false): boolean {
    const ok = runPauseWorkout(this as unknown as TransitionHost, isAuto);
    if (ok) this.#syncMediaSession();
    return ok;
  }
  resumeWorkout(isAuto = false): boolean {
    const ok = runResumeWorkout(this as unknown as TransitionHost, isAuto);
    if (ok) this.#syncMediaSession();
    return ok;
  }
  finishWorkout(): boolean {
    const ok = runFinishWorkout(this as unknown as TransitionHost);
    if (ok) this.#syncMediaSession();
    return ok;
  }
  recordManualLap(): boolean { return runRecordManualLap(this as unknown as TransitionHost); }
  saveActivity(): Promise<SaveActivityResult> { return runSaveActivity(this as unknown as SessionOpsHost); }
  async discardActivity(): Promise<void> {
    await runDiscardActivity(this as unknown as SessionOpsHost);
    this.#syncMediaSession();
  }
  async recoverSession(action: RecoveryAction): Promise<void> {
    await runRecoverSession(this as unknown as SessionOpsHost, action);
    this.#syncMediaSession();
  }

  async deleteSavedActivity(activityId: string): Promise<boolean> {
    const ok = await this.storageManager.deleteCompletedActivity(activityId);
    if (ok) {
      this.savedActivities = await this.storageManager.listCompletedActivities({
        includeSegments: false,
      });
      this.historyVersion += 1;
      this.emit();
    }
    return ok;
  }

  async loadActivityDetail(activityId: string): Promise<SavedActivityRecord | null> {
    if (this.storageManager.getCompletedActivity) {
      const full = await this.storageManager.getCompletedActivity(activityId);
      if (full) return full;
    }
    return this.savedActivities.find((a) => a.id === activityId) || null;
  }

  async exportFullActivitiesForBackup(): Promise<SavedActivityRecord[]> {
    return this.storageManager.listCompletedActivities({ includeSegments: true });
  }

  testFeedback(): FeedbackDispatchResult {
    const res = this.audioManager.testFeedback();
    if (res.visualNotice) this.showBanner(res.visualNotice, 3200);
    this.emit();
    return res;
  }

  playCountdownTick(step: number): void {
    this.audioManager.unlockAudio();
    this.audioManager.playCountdownTick(step);
  }

  announceLiveStatus(): FeedbackDispatchResult {
    return runAnnounceLiveStatus(this as unknown as TransitionHost);
  }

  async setActivityMode(mode: ActivityMode): Promise<boolean> {
    if (this.state !== WORKOUT_STATES.IDLE && this.state !== WORKOUT_STATES.READY) return false;
    if (!new Set<string>(Object.values(ACTIVITY_MODES)).has(mode)) return false;
    this.activityMode = mode;
    this.config = getGpsConfigForMode(mode);
    this.trackProcessor.setConfig(this.config);
    if (mode === ACTIVITY_MODES.WALK) this.stepCounter.initPassiveProbe();
    if (mode === ACTIVITY_MODES.RUN_WALK) this.intervalGuide.configure(this.runWalkConfig);
    if (mode === ACTIVITY_MODES.INTERVAL) this.structuredGuide.configureInterval(this.intervalConfig);
    if (mode === ACTIVITY_MODES.TEMPO) this.structuredGuide.configureTempo(this.tempoConfig);
    await this.updatePreferences({ activityMode: mode });
    return true;
  }

  async updateRunWalkConfig(partial: Partial<RunWalkConfig>): Promise<boolean> {
    if (this.state !== WORKOUT_STATES.IDLE && this.state !== WORKOUT_STATES.READY) return false;
    this.runWalkConfig = this.intervalGuide.configure(partial);
    await this.updatePreferences({ runWalkConfig: this.runWalkConfig });
    return true;
  }

  async updateIntervalConfig(partial: Partial<IntervalWorkoutConfig>): Promise<boolean> {
    if (this.state !== WORKOUT_STATES.IDLE && this.state !== WORKOUT_STATES.READY) return false;
    this.intervalConfig = normalizeIntervalConfig(partial, this.intervalConfig);
    this.structuredGuide.configureInterval(this.intervalConfig);
    await this.updatePreferences({ intervalConfig: this.intervalConfig });
    return true;
  }

  async updateTempoConfig(partial: Partial<TempoWorkoutConfig>): Promise<boolean> {
    if (this.state !== WORKOUT_STATES.IDLE && this.state !== WORKOUT_STATES.READY) return false;
    this.tempoConfig = normalizeTempoConfig(partial, this.tempoConfig);
    this.structuredGuide.configureTempo(this.tempoConfig);
    await this.updatePreferences({ tempoConfig: this.tempoConfig });
    return true;
  }

  async requestMotionPermission(): Promise<boolean> {
    const granted = await this.stepCounter.requestPermission();
    this.emit();
    return granted;
  }

  triggerCooldownNow(): boolean {
    if (this.state !== WORKOUT_STATES.RECORDING || this.activityMode !== ACTIVITY_MODES.RUN_WALK) {
      return false;
    }
    const nowMs = Date.now();
    const res = this.intervalGuide.triggerCooldownNow(
      this.computeMovingTimeMs(nowMs),
      this.movingDistanceMeters
    );
    if (res.ok && res.cue) {
      this.#handleIntervalCues([res.cue], true);
      this.emit();
      return true;
    }
    return false;
  }

  setEffortRating(rating: EffortRating): void {
    if (this.state !== WORKOUT_STATES.FINISHED || this.isSaving || this.isDiscarding) return;
    if (rating !== 'easy' && rating !== 'moderate' && rating !== 'hard' && rating !== null) return;
    this.effortRating = this.effortRating === rating ? null : rating;
    this.dirtySnapshot = true;
    this.emit();
    void this.flushActiveSnapshot('effort_rating');
  }

  setBodyFeel(rating: BodyFeelRating): void {
    if (this.state !== WORKOUT_STATES.FINISHED || this.isSaving || this.isDiscarding) return;
    if (rating !== 'fresh' && rating !== 'sore' && rating !== 'pain' && rating !== null) return;
    this.bodyFeel = this.bodyFeel === rating ? null : rating;
    this.dirtySnapshot = true;
    this.emit();
    void this.flushActiveSnapshot('body_feel');
  }

  setRunContext(tag: RunContextTag): void {
    if (this.state !== WORKOUT_STATES.IDLE && this.state !== WORKOUT_STATES.READY) return;
    if (tag !== 'normal' && tag !== 'hot' && tag !== 'tired') return;
    this.runContext = this.runContext === tag ? 'normal' : tag;
    this.emit();
  }

  setShoeId(shoeId: string | null): void {
    if (this.state !== WORKOUT_STATES.FINISHED || this.isSaving || this.isDiscarding) return;
    this.shoeId = this.shoeId === shoeId ? null : shoeId;
    this.dirtySnapshot = true;
    this.emit();
    void this.flushActiveSnapshot('shoe_id');
  }

  setNotes(raw: string): void {
    if (this.state !== WORKOUT_STATES.FINISHED || this.isSaving || this.isDiscarding) return;
    const clean = raw.slice(0, 140);
    this.notes = clean.trim().length > 0 ? clean : null;
    this.dirtySnapshot = true;
    this.emit();
    if (this.notesFlushTimerId !== null) {
      clearTimeout(this.notesFlushTimerId);
    }
    this.notesFlushTimerId = setTimeout(() => {
      this.notesFlushTimerId = null;
      void this.flushActiveSnapshot('notes');
    }, 400);
  }

  async updateSavedActivityMetadata(
    activityId: string,
    patch: {
      effortRating?: EffortRating;
      bodyFeel?: BodyFeelRating;
      runContext?: RunContextTag;
      shoeId?: string | null;
      notes?: string | null;
    }
  ): Promise<SavedActivityRecord | null> {
    const updated = await this.storageManager.updateCompletedActivityMetadata?.(activityId, patch);
    if (updated) {
      this.savedActivities = await this.storageManager.listCompletedActivities({
        includeSegments: false,
      });
      this.historyVersion += 1;
      this.emit();
    }
    return updated ?? null;
  }

  async updateVirtualPacer(partial: Partial<VirtualPacerConfig>): Promise<void> {
    this.virtualPacer = normalizeVirtualPacerConfig(partial, this.virtualPacer);
    await this.updatePreferences({ virtualPacer: this.virtualPacer });
  }
  async updateHydrationAlert(partial: Partial<HydrationAlertConfig>): Promise<void> {
    this.hydrationAlert = normalizeHydrationConfig(partial, this.hydrationAlert);
    await this.updatePreferences({ hydrationAlert: this.hydrationAlert });
  }
  async updatePaceGuardrail(partial: Partial<PaceGuardrailConfig>): Promise<void> {
    this.paceGuardrail = normalizePaceGuardrailConfig(partial, this.paceGuardrail);
    await this.updatePreferences({ paceGuardrail: this.paceGuardrail });
  }
  async updateWorkoutGoal(partial: Partial<WorkoutGoalConfig>): Promise<void> {
    this.workoutGoal = normalizeWorkoutGoalConfig(partial, this.workoutGoal);
    // P1-12: Only reset milestone flags before a workout starts so mid-run edits never replay cues
    if (this.state === WORKOUT_STATES.IDLE || this.state === WORKOUT_STATES.READY) {
      this.goalCoachTracker.reset();
    }
    await this.updatePreferences({ workoutGoal: this.workoutGoal });
  }
  async updateMetronome(partial: Partial<CadenceMetronomeConfig>): Promise<void> {
    this.metronome = normalizeMetronomeConfig(partial, this.metronome);
    this.audioManager.setMetronomeConfig?.(this.metronome);
    if (this.state === WORKOUT_STATES.RECORDING) {
      if (
        this.metronome.enabled &&
        this.metronome.mode === 'continuous' &&
        isActiveRunningPhase(this)
      ) {
        this.audioManager.startMetronomeContinuous?.();
      } else {
        this.audioManager.stopMetronome?.();
      }
    }
    await this.updatePreferences({ metronome: this.metronome });
  }
  previewMetronome(): void {
    this.audioManager.unlockAudio();
    this.audioManager.setMetronomeConfig?.(this.metronome);
    this.audioManager.previewMetronomeBurst?.(6);
  }
  getOfflineVoicePackStatus(lang?: 'id' | 'en') {
    return (
      this.audioManager.getOfflineVoicePackStatus?.(lang) ??
      Promise.resolve({
        lang: lang ?? ('en' as const),
        cachedCount: 0,
        totalCount: 0,
        ready: false,
        supported: false,
      })
    );
  }
  downloadOfflineVoicePack(
    lang?: 'id' | 'en',
    onProgress?: (done: number, total: number) => void
  ) {
    return (
      this.audioManager.downloadOfflineVoicePack?.(lang, onProgress) ??
      Promise.resolve({
        lang: lang ?? ('en' as const),
        cachedCount: 0,
        totalCount: 0,
        ready: false,
        supported: false,
      })
    );
  }
  async restoreActivitiesFromBackup(records: ReadonlyArray<SavedActivityRecord>): Promise<number> {
    const count = (await this.storageManager.importCompletedActivities?.(records)) ?? 0;
    if (count > 0) {
      this.savedActivities = await this.storageManager.listCompletedActivities({
        includeSegments: false,
      });
      this.historyVersion += 1;
      this.emit();
    }
    return count;
  }

  async updatePreferences(partial: PreferencesPatch): Promise<void> {
    this.userMutatedBeforeInit = true;
    this.audioManager.unlockAudio();
    this.audioManager.setPreferences(partial);
    if (partial.twsMode !== undefined) {
      this.#syncMediaSession();
    }
    this.uiPreferences = {
      countdownEnabled: partial.countdownEnabled ?? this.uiPreferences.countdownEnabled,
      daylightMode: partial.daylightMode ?? this.uiPreferences.daylightMode,
      focusMetricsMode: partial.focusMetricsMode ?? this.uiPreferences.focusMetricsMode,
      talkTestEnabled: partial.talkTestEnabled ?? this.uiPreferences.talkTestEnabled,
      autoLockEnabled: partial.autoLockEnabled ?? this.uiPreferences.autoLockEnabled,
      autoPauseEnabled: partial.autoPauseEnabled ?? this.uiPreferences.autoPauseEnabled,
      experienceLevel:
        partial.experienceLevel === 'beginner' ||
        partial.experienceLevel === 'standard' ||
        partial.experienceLevel === 'pro'
          ? partial.experienceLevel
          : this.uiPreferences.experienceLevel ?? 'standard',
    };
    this.emit();
    await this.storageManager.savePreferences({
      ...this.audioManager.getPreferences(),
      ...this.uiPreferences,
      activityMode: this.activityMode,
      runWalkConfig: this.runWalkConfig,
      intervalConfig: this.intervalConfig,
      tempoConfig: this.tempoConfig,
      virtualPacer: this.virtualPacer,
      hydrationAlert: this.hydrationAlert,
      paceGuardrail: this.paceGuardrail,
      workoutGoal: this.workoutGoal,
      metronome: this.metronome,
    });
  }

  async updateFeedbackPreferences(partial: PreferencesPatch): Promise<void> { return this.updatePreferences(partial); }
  getSnapshot(): WorkoutSnapshot { return buildWorkoutSnapshot(this as unknown as SessionOpsHost); }

  exportRawGpsTelemetryJson(): string {
    return JSON.stringify(
      {
        engineVersion: '3.0',
        exportedAt: new Date().toISOString(),
        sessionId: this.sessionId,
        activityMode: this.activityMode,
        config: this.config,
        stats: this.trackProcessor.getDebugStats(),
        movingDistanceMeters: this.movingDistanceMeters,
        entries: this.trackProcessor.getRawTelemetry(),
      },
      null,
      2
    );
  }

  destroy(): void {
    this.stopTimers();
    this.stopGpsWatchdog();
    if (this.bannerTimerId !== null) {
      clearTimeout(this.bannerTimerId);
      this.bannerTimerId = null;
    }
    if (this.notesFlushTimerId !== null) {
      clearTimeout(this.notesFlushTimerId);
      this.notesFlushTimerId = null;
    }
    this.gpsWatcher.stop();
    if (this.audioManager.destroy) {
      this.audioManager.destroy();
    } else {
      this.audioManager.stopAll?.({ includeMetronome: true });
      this.audioManager.stopMetronome?.();
    }
    this.stepCounter.destroy?.();
    this.mediaSession.destroy();
    void this.wakeLock.release();
    if (this.unbindPlatformListeners) {
      this.unbindPlatformListeners();
      this.unbindPlatformListeners = null;
      this.platformListenersBound = false;
    }
    this.listeners.clear();
  }
}
