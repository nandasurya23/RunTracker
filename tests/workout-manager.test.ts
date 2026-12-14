import { describe, expect, it } from 'vitest';
import {
  WORKOUT_STATES,
  WorkoutManager,
  type AudioManagerLike,
  type GpsWatcherLike,
  type RawGpsPosition,
  type StepCounterLike,
  type StorageManagerLike,
} from '@/engines/workout-manager';

function createMocks() {
  let onPos: ((pos: RawGpsPosition) => void) | null = null;

  const gpsWatcher: GpsWatcherLike = {
    isSupported: () => true,
    checkPermissionState: async () => 'granted',
    start: (cb) => {
      onPos = cb;
      return true;
    },
    stop: () => {},
    nudge: () => false,
    restart: () => true,
  };

  let feedbackPrefs = { audioEnabled: true, voiceEnabled: true, hapticEnabled: true };
  const audioManager: AudioManagerLike = {
    getPreferences: () => ({ ...feedbackPrefs }),
    setPreferences: (next) => {
      feedbackPrefs = {
        audioEnabled: next.audioEnabled ?? feedbackPrefs.audioEnabled,
        voiceEnabled: next.voiceEnabled ?? feedbackPrefs.voiceEnabled,
        hapticEnabled: next.hapticEnabled ?? feedbackPrefs.hapticEnabled,
      };
    },
    getCapabilities: () => ({
      audioSupported: false,
      speechSupported: false,
      vibrationSupported: false,
      audioUnlocked: false,
    }),
    unlockAudio: () => false,
    triggerHapticPulse: () => false,
    dispatch: () => ({ audioPlayed: false, voiceSpoken: false, vibrated: false, visualNotice: null }),
    testFeedback: () => ({
      audioPlayed: false,
      voiceSpoken: false,
      vibrated: false,
      visualNotice: { eventType: 'TEST_FEEDBACK', tone: 'warning', title: 'Test', detail: 'Off' },
    }),
    playCountdownTick: () => {},
    announceLiveStatus: () => ({
      audioPlayed: false,
      voiceSpoken: false,
      vibrated: false,
      visualNotice: { eventType: 'LIVE_STATUS', tone: 'good', title: 'Live', detail: '0.00 km' },
    }),
  };

  const storageManager: StorageManagerLike = {
    init: async () => ({ available: false, status: 'unavailable', lastSavedAtMs: null, lastError: null }),
    getStatus: () => ({ available: false, status: 'unavailable', lastSavedAtMs: null, lastError: null }),
    loadPreferences: async () => ({}),
    savePreferences: async () => false,
    listCompletedActivities: async () => [],
    loadPendingSession: async () => null,
    saveActiveSnapshot: async () => ({ ok: false }),
    saveCompletedActivity: async () => ({ ok: false }),
    discardActiveSession: async () => true,
    deleteCompletedActivity: async () => true,
  };

  const stepCounter: StepCounterLike = {
    steps: 0,
    sensorConfirmed: false,
    status: 'unsupported',
    initPassiveProbe: () => {},
    requestPermission: async () => false,
    startCounting: () => {},
    pauseCounting: () => {},
    resumeCounting: () => {},
    stopAndReset: () => {},
    getSnapshot: () => ({
      supported: false,
      insecureContext: false,
      requiresPermission: false,
      status: 'unsupported',
      sensorConfirmed: false,
      steps: null,
    }),
  };

  return {
    gpsWatcher,
    audioManager,
    storageManager,
    stepCounter,
    emitPosition: (pos: RawGpsPosition) => onPos?.(pos),
  };
}

describe('workout-manager', () => {
  it('enforces valid state transitions IDLE -> READY -> RECORDING <-> PAUSED -> FINISHED', async () => {
    const mocks = createMocks();
    const wm = new WorkoutManager({
      gpsWatcher: mocks.gpsWatcher,
      audioManager: mocks.audioManager,
      storageManager: mocks.storageManager,
      stepCounter: mocks.stepCounter,
    });
    await wm.init();

    expect(wm.getSnapshot().state).toBe(WORKOUT_STATES.IDLE);
    // Cannot start from IDLE before GPS lock
    expect(wm.startWorkout()).toBe(false);

    // Good GPS fix moves IDLE -> READY
    mocks.emitPosition({ lat: -6.2, lng: 106.8, accuracy: 8, timestampMs: Date.now() });
    expect(wm.getSnapshot().state).toBe(WORKOUT_STATES.READY);

    expect(wm.startWorkout()).toBe(true);
    expect(wm.getSnapshot().state).toBe(WORKOUT_STATES.RECORDING);
    expect(wm.startWorkout()).toBe(false);

    expect(wm.pauseWorkout()).toBe(true);
    expect(wm.getSnapshot().state).toBe(WORKOUT_STATES.PAUSED);

    expect(wm.resumeWorkout()).toBe(true);
    expect(wm.getSnapshot().state).toBe(WORKOUT_STATES.RECORDING);

    expect(wm.finishWorkout()).toBe(true);
    expect(wm.getSnapshot().state).toBe(WORKOUT_STATES.FINISHED);
    expect(wm.pauseWorkout()).toBe(false);
  });

  it('guards setEffortRating to FINISHED state and toggles selection cleanly', async () => {
    const mocks = createMocks();
    const wm = new WorkoutManager({
      gpsWatcher: mocks.gpsWatcher,
      audioManager: mocks.audioManager,
      storageManager: mocks.storageManager,
      stepCounter: mocks.stepCounter,
    });
    await wm.init();
    expect(wm.getSnapshot().uiPreferences.talkTestEnabled).toBe(true);

    // Ignored outside FINISHED
    wm.setEffortRating('moderate');
    expect(wm.getSnapshot().effortRating).toBeNull();

    mocks.emitPosition({ lat: -6.2, lng: 106.8, accuracy: 8, timestampMs: Date.now() });
    wm.startWorkout();
    wm.finishWorkout();

    wm.setEffortRating('moderate');
    expect(wm.getSnapshot().effortRating).toBe('moderate');
    wm.setEffortRating('moderate');
    expect(wm.getSnapshot().effortRating).toBeNull();
    wm.setEffortRating('easy');
    expect(wm.getSnapshot().effortRating).toBe('easy');

    await wm.updatePreferences({ talkTestEnabled: false });
    expect(wm.getSnapshot().uiPreferences.talkTestEnabled).toBe(false);
  });

  it('prevents double-tap recoverSession from discarding the recovered session', async () => {
    let discardCalls = 0;
    const mocks = createMocks();
    mocks.storageManager.loadPendingSession = async () => ({
      session: {
        sessionId: 'sess_recover_1',
        status: WORKOUT_STATES.RECORDING,
        startedAtMs: 1000,
        updatedAtMs: 5000,
        accumulatedMovingTimeMs: 4000,
        movingDistanceMeters: 850,
        segmentIndex: 0,
        pointCount: 0,
        laps: [],
      },
      points: [],
      integrityRepaired: false,
    });
    mocks.storageManager.discardActiveSession = async () => {
      discardCalls += 1;
      return true;
    };

    const wm = new WorkoutManager({
      gpsWatcher: mocks.gpsWatcher,
      audioManager: mocks.audioManager,
      storageManager: mocks.storageManager,
      stepCounter: mocks.stepCounter,
    });
    await wm.init();
    expect(wm.getSnapshot().pendingRecovery?.session?.sessionId).toBe('sess_recover_1');

    // Simulate rapid double-tap on Resume Workout
    await Promise.all([wm.recoverSession('resume'), wm.recoverSession('resume')]);

    expect(discardCalls).toBe(0);
    expect(wm.getSnapshot().state).toBe(WORKOUT_STATES.PAUSED);
    expect(wm.getSnapshot().sessionId).toBe('sess_recover_1');
    expect(wm.getSnapshot().movingDistanceMeters).toBe(850);
  });

  it('prevents discardActivity from racing with an in-flight saveActivity', async () => {
    let resolveSave!: (val: { ok: boolean }) => void;
    let discardCalls = 0;
    const mocks = createMocks();
    mocks.storageManager.saveCompletedActivity = () =>
      new Promise<{ ok: boolean }>((resolve) => {
        resolveSave = resolve;
      });
    mocks.storageManager.discardActiveSession = async () => {
      discardCalls += 1;
      return true;
    };

    const wm = new WorkoutManager({
      gpsWatcher: mocks.gpsWatcher,
      audioManager: mocks.audioManager,
      storageManager: mocks.storageManager,
      stepCounter: mocks.stepCounter,
    });
    await wm.init();
    mocks.emitPosition({ lat: -6.2, lng: 106.8, accuracy: 8, timestampMs: Date.now() });
    wm.startWorkout();
    wm.finishWorkout();

    const savePromise = wm.saveActivity();
    // Concurrent discard while save is still pending must be ignored
    await wm.discardActivity();
    expect(discardCalls).toBe(0);

    resolveSave({ ok: true });
    const res = await savePromise;
    expect(res.ok).toBe(true);
    expect(wm.getSnapshot().state).toBe(WORKOUT_STATES.READY);
  });

  it('applies user preference updates optimistically and prevents late init() overwrite', async () => {
    let resolvePrefs!: (val: Record<string, unknown>) => void;
    const mocks = createMocks();
    mocks.storageManager.loadPreferences = () =>
      new Promise<Record<string, unknown>>((resolve) => {
        resolvePrefs = resolve;
      });

    const wm = new WorkoutManager({
      gpsWatcher: mocks.gpsWatcher,
      audioManager: mocks.audioManager,
      storageManager: mocks.storageManager,
      stepCounter: mocks.stepCounter,
    });

    const initPromise = wm.init();
    // User toggles daylightMode before IndexedDB loadPreferences finishes
    const prefPromise = wm.updatePreferences({ daylightMode: true });
    // Optimistic emit updates snapshot immediately before awaiting storage
    expect(wm.getSnapshot().uiPreferences.daylightMode).toBe(true);

    // Flush microtask so init() reaches loadPreferences()
    await Promise.resolve();
    resolvePrefs({ daylightMode: false });
    await Promise.all([initPromise, prefPromise]);
    expect(wm.getSnapshot().uiPreferences.daylightMode).toBe(true);
  });

  it('supports Timer-Only Co-Pilot mode from IDLE without GPS and blocks distance intervals', async () => {
    const mocks = createMocks();
    const wm = new WorkoutManager({
      gpsWatcher: mocks.gpsWatcher,
      audioManager: mocks.audioManager,
      storageManager: mocks.storageManager,
      stepCounter: mocks.stepCounter,
    });
    await wm.init();
    expect(wm.getSnapshot().state).toBe(WORKOUT_STATES.IDLE);

    // Distance-based interval must be blocked in timerOnly mode
    await wm.setActivityMode('interval');
    await wm.updateIntervalConfig({ unit: 'distance', workDistanceMeters: 400 });
    expect(wm.startWorkout({ timerOnly: true })).toBe(false);
    expect(wm.getSnapshot().state).toBe(WORKOUT_STATES.IDLE);

    // Run-Walk starts cleanly in Timer-Only Co-Pilot mode without waiting for GPS
    await wm.setActivityMode('run_walk');
    expect(wm.startWorkout({ timerOnly: true })).toBe(true);
    expect(wm.getSnapshot().state).toBe(WORKOUT_STATES.RECORDING);
    expect(wm.getSnapshot().isTimerOnly).toBe(true);

    // Stray GPS positions must be ignored during Timer-Only recording
    mocks.emitPosition({ lat: -6.2, lng: 106.8, accuracy: 8, timestampMs: Date.now() });
    mocks.emitPosition({ lat: -6.201, lng: 106.8, accuracy: 8, timestampMs: Date.now() + 2000 });
    expect(wm.getSnapshot().movingDistanceMeters).toBe(0);
    expect(wm.getSnapshot().pointCount).toBe(0);

    wm.finishWorkout();
    expect(wm.getSnapshot().state).toBe(WORKOUT_STATES.FINISHED);
    wm.destroy();
  });

  it('skips flushActiveSnapshot while saveActivity is in-flight so saved sessions are never resurrected (P0-1)', async () => {
    const mocks = createMocks();
    let flushCount = 0;
    let resolveSave!: (val: { ok: boolean }) => void;

    mocks.storageManager.saveActiveSnapshot = async () => {
      flushCount += 1;
      return { ok: true };
    };
    mocks.storageManager.saveCompletedActivity = () =>
      new Promise((resolve) => {
        resolveSave = resolve;
      });

    const wm = new WorkoutManager({
      gpsWatcher: mocks.gpsWatcher,
      audioManager: mocks.audioManager,
      storageManager: mocks.storageManager,
      stepCounter: mocks.stepCounter,
    });
    await wm.init();
    expect(wm.startWorkout({ timerOnly: true })).toBe(true);
    wm.finishWorkout();

    const beforeSaveFlushes = flushCount;
    const savePromise = wm.saveActivity();
    // Simulate visibilitychange / pagehide firing while saveCompletedActivity is awaiting IDB
    await wm.flushActiveSnapshot('visibility_hidden');
    expect(flushCount).toBe(beforeSaveFlushes);

    resolveSave({ ok: true });
    const res = await savePromise;
    expect(res.ok).toBe(true);
    wm.destroy();
  });
});
