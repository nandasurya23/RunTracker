import { describe, expect, it, vi } from 'vitest';
import {
  GpsTrackProcessor,
  LOCOMOTION_STATES,
  LocomotionClassifier,
  MOTION_STATES,
} from '@/engines/gps-engine';
import { AutoPauseDetector } from '@/engines/workout-goals';
import { WORKOUT_EVENTS } from '@/engines/audio-patterns';
import { buildSpeechText, buildVisualNotice } from '@/engines/audio-cues';
import { buildLiveStatusClipIds } from '@/engines/audio-clip-builder';
import { INTERVAL_WORKOUT_PRESETS } from '@/engines/structured-presets';
import { computeNextRunRecommendation } from '@/lib/training-plan';
import {
  computeActivityCoachingTakeaway,
  computeRecoveryInsight,
} from '@/lib/activity-analytics';
import { PaceGuardrailTracker } from '@/engines/sportwatch-coach';
import { WorkoutManager } from '@/engines/workout-manager';
import { checkGpsWatchdog, handleGpsPosition } from '@/engines/workout-gps-handler';
import { runWorkoutTick } from '@/engines/workout-helpers';

describe('Audit Upgrades: GPS Engine & Auto-Pause', () => {
  it('classifies STATIONARY, RUNNING, and sustained WALKING breaks with hysteresis', () => {
    const clf = new LocomotionClassifier();
    expect(clf.state).toBe(LOCOMOTION_STATES.STATIONARY);

    // Start running (~3.0 m/s = 5:33/km) -> immediate classification from stationary
    expect(clf.update(1000, 3.0, MOTION_STATES.MOVING)).toBe(LOCOMOTION_STATES.RUNNING);

    // Brief 3s slow-down (e.g. corner/water sip at 1.5 m/s) -> stays RUNNING (< 8s hold)
    expect(clf.update(2000, 1.5, MOTION_STATES.MOVING)).toBe(LOCOMOTION_STATES.RUNNING);
    expect(clf.update(5000, 1.5, MOTION_STATES.MOVING)).toBe(LOCOMOTION_STATES.RUNNING);

    // Sustained 8s+ walk break (1.4 m/s) -> transitions to WALKING
    expect(clf.update(10500, 1.4, MOTION_STATES.MOVING)).toBe(LOCOMOTION_STATES.WALKING);

    // Deadband (1.95 m/s) preserves WALKING without oscillating
    expect(clf.update(12000, 1.95, MOTION_STATES.MOVING)).toBe(LOCOMOTION_STATES.WALKING);

    // Resuming running (2.8 m/s) for >= 4s -> transitions back to RUNNING
    expect(clf.update(13000, 2.8, MOTION_STATES.MOVING)).toBe(LOCOMOTION_STATES.WALKING);
    expect(clf.update(17500, 2.8, MOTION_STATES.MOVING)).toBe(LOCOMOTION_STATES.RUNNING);

    // Stopping -> immediate STATIONARY
    expect(clf.update(20000, 0.1, MOTION_STATES.STATIONARY)).toBe(LOCOMOTION_STATES.STATIONARY);
  });

  it('rejects stationary multipath jumps when device Doppler confirms dead stop', () => {
    const proc = new GpsTrackProcessor();
    const baseTs = 1_700_000_000_000;

    // Seed anchor at origin
    const anchor = proc.processPosition(
      { lat: -6.2, lng: 106.8, accuracy: 8, timestampMs: baseTs, speedMps: 0 },
      { isRecording: true, segmentIndex: 0, movingTimeMs: 0 }
    );
    expect(anchor.accepted).toBe(true);

    // 5m multipath bounce 2s later while Doppler speed is 0.05 m/s -> rejected as drift
    const bounce = proc.processPosition(
      { lat: -6.200045, lng: 106.8, accuracy: 8, timestampMs: baseTs + 2000, speedMps: 0.05 },
      { isRecording: true, segmentIndex: 0, movingTimeMs: 2000 }
    );
    expect(bounce.accepted).toBe(false);
    expect(bounce.reason).toBe('drift');
    expect(proc.totalDistanceMeters).toBe(0);
  });

  it('does not false auto-pause while GPS signal is RECOVERING', () => {
    const detector = new AutoPauseDetector();
    expect(
      detector.evaluateTick({
        enabled: true,
        isRecording: true,
        movingTimeMs: 60_000,
        nowMs: 100_000,
        lastConfirmedMoveMs: 85_000,
        lastRawGpsCallbackMs: 99_000,
        gpsSignalState: 'RECOVERING',
        motionState: 'STATIONARY',
      })
    ).toBeNull();
  });
});

describe('Audit Upgrades: Audio Coach, Bilingual Consistency & Live Status Clips', () => {
  it('produces localized Indonesian duration strings in visual notices (no English leakage)', () => {
    const runNotice = buildVisualNotice(
      WORKOUT_EVENTS.PHASE_RUN,
      { round: 2, durationSec: 120 },
      'id'
    );
    expect(runNotice?.detail).toContain('2 menit');
    expect(runNotice?.detail).not.toContain('minutes');

    const walkNotice = buildVisualNotice(
      WORKOUT_EVENTS.PHASE_WALK,
      { round: 2, durationSec: 90 },
      'id'
    );
    expect(walkNotice?.detail).toContain('1 menit 30 detik');
    expect(walkNotice?.detail).not.toContain('minute');

    const lostId = buildVisualNotice(WORKOUT_EVENTS.GPS_SIGNAL_LOST, {}, 'id');
    const lostEn = buildVisualNotice(WORKOUT_EVENTS.GPS_SIGNAL_LOST, {}, 'en');
    expect(lostId?.title).toBe('Sinyal GPS Lemah');
    expect(lostEn?.title).toBe('GPS Signal Weak');
    expect(buildSpeechText(WORKOUT_EVENTS.GPS_SIGNAL_LOST, {}, 'id')).toContain('GPS');
    expect(buildSpeechText(WORKOUT_EVENTS.GPS_SIGNAL_RECOVERED, {}, 'en')).toContain('reconnected');
  });

  it('includes Run-Walk phase and remaining time in Live Status MP3 clip IDs', () => {
    const clips = buildLiveStatusClipIds({
      activityMode: 'run_walk',
      intervalPhase: 'run',
      phaseRemainingSec: 45,
      distanceMeters: 1200,
      currentPaceSecPerKm: 360,
    });
    expect(clips.slice(0, 4)).toEqual(['ev_run', 'num_40', 'num_5', 'u_sec_pl']);
    expect(clips).toContain('ev_total_dist');
    expect(clips).toContain('ev_pace');
  });

  it('maps custom interval training plan preset to a valid INTERVAL_WORKOUT_PRESETS key', () => {
    const nowMs = Date.UTC(2026, 2, 16, 8, 0, 0);
    const rec = computeNextRunRecommendation(
      [
        {
          id: 'r1',
          schemaVersion: 2,
          activityMode: 'run',
          startedAtMs: nowMs - 3600_000,
          finishedAtMs: nowMs - 1800_000,
          savedAtMs: nowMs - 1800_000,
          movingTimeMs: 1800_000,
          elapsedTimeMs: 1800_000,
          distanceMeters: 5000,
          averagePaceSecPerKm: 360,
          steps: null,
          stepSource: 'unavailable',
          laps: [],
          effortRating: 'easy',
          runWalkConfig: null,
          intervalSplits: [],
          phaseSummary: null,
          segments: [],
        },
      ],
      {
        planId: 'custom',
        daysPerWeek: 4,
        startedAtMs: nowMs - 86400_000,
        customTargetKm: 10,
        customTotalWeeks: 8,
        customPeakLongKm: 10,
        customQualityMode: 'interval',
      },
      'pro',
      nowMs
    );
    const presetKey = rec.applyAction?.intervalPresetId;
    expect(presetKey).toBe('1k_400m_4');
    expect(presetKey && presetKey in INTERVAL_WORKOUT_PRESETS).toBe(true);
  });
});

describe('Audit Upgrades: Session Intent, GPS Signal Gating & Watchdog Audio', () => {
  function createMockManager() {
    const dispatched: Array<{ event: string; payload?: Record<string, unknown> }> = [];
    const mockAudio = {
      getPreferences: () => ({
        audioEnabled: true,
        voiceEnabled: true,
        hapticEnabled: true,
        voiceLanguage: 'en' as const,
        coachStyle: 'standard' as const,
        splitCueMeters: 1000 as const,
        twsMode: 'with_music' as const,
        coachVolume: 'normal' as const,
        coPilotCheckInMinutes: 10 as const,
        formCuesEnabled: false,
      }),
      setPreferences: vi.fn(),
      getCapabilities: () => ({
        audioSupported: true,
        speechSupported: true,
        vibrationSupported: true,
        audioUnlocked: true,
      }),
      unlockAudio: () => true,
      resolveVoicePackLang: () => 'en' as const,
      dispatch: vi.fn((event: string, payload?: Record<string, unknown>) => {
        dispatched.push({ event, payload });
        return { visualNotice: null };
      }),
      testFeedback: vi.fn(() => ({ visualNotice: null })),
      playCountdownTick: vi.fn(),
      triggerHapticPulse: vi.fn(() => true),
      announceLiveStatus: vi.fn(() => ({ visualNotice: null })),
      stopAll: vi.fn(),
      stopMetronome: vi.fn(),
    };
    const mockWatcher = {
      isSupported: () => true,
      checkPermissionState: async () => 'granted',
      start: vi.fn(() => true),
      stop: vi.fn(),
      nudge: vi.fn(() => true),
      restart: vi.fn(() => true),
    };
    const mockStorage = {
      init: async () => ({ available: true, status: 'idle', lastSavedAtMs: null, lastError: null }),
      getStatus: () => ({ available: true, status: 'idle', lastSavedAtMs: null, lastError: null }),
      loadPreferences: async () => ({}),
      savePreferences: async () => true,
      listCompletedActivities: async () => [],
      loadPendingSession: async () => null,
      saveActiveSnapshot: async () => ({ ok: true }),
      saveCompletedActivity: async () => ({ ok: true }),
      discardActiveSession: async () => true,
      deleteCompletedActivity: async () => true,
    };
    const mgr = new WorkoutManager({
      audioManager: mockAudio,
      gpsWatcher: mockWatcher,
      storageManager: mockStorage,
    });
    return { mgr, dispatched };
  }

  it('dispatches GPS_SIGNAL_LOST once when watchdog detects 12s silence during recording', () => {
    const { mgr, dispatched } = createMockManager();
    mgr.state = 'READY';
    mgr.gpsPermissionStatus = 'granted';
    mgr.startWorkout();
    dispatched.length = 0;

    // Receive 1 good fix so signalState = LOCKED
    const t0 = Date.now();
    handleGpsPosition(mgr as unknown as Parameters<typeof handleGpsPosition>[0], {
      lat: -6.2,
      lng: 106.8,
      accuracy: 8,
      timestampMs: t0,
    });
    mgr.lastRawGpsCallbackMs = t0;

    // 13s later -> watchdog marks LOST and dispatches GPS_SIGNAL_LOST once
    checkGpsWatchdog(mgr as unknown as Parameters<typeof checkGpsWatchdog>[0], t0 + 13_000);
    expect(mgr.trackProcessor.signalState).toBe('LOST');
    expect(dispatched.filter((d) => d.event === WORKOUT_EVENTS.GPS_SIGNAL_LOST)).toHaveLength(1);

    // 16s later -> still LOST, does NOT spam
    checkGpsWatchdog(mgr as unknown as Parameters<typeof checkGpsWatchdog>[0], t0 + 16_000);
    expect(dispatched.filter((d) => d.event === WORKOUT_EVENTS.GPS_SIGNAL_LOST)).toHaveLength(1);
    mgr.destroy();
  });

  it('suppresses FINAL_KICK and too_slow guardrail alerts during Easy Run intent', () => {
    const { mgr, dispatched } = createMockManager();
    mgr.state = 'READY';
    mgr.gpsPermissionStatus = 'granted';
    mgr.setRunIntent('easy');
    mgr.workoutGoal = {
      type: 'distance',
      targetDistanceKm: 5,
      targetDurationMin: 30,
      halfwayAlert: true,
      pacingStrategy: 'none',
      targetFinishMin: 30,
    };
    mgr.paceGuardrail = {
      enabled: true,
      minPaceSecPerKm: 390,
      maxPaceSecPerKm: 450,
    };
    mgr.startWorkout();
    dispatched.length = 0;

    // Simulate 4.85 km (150m left) on an Easy Run -> FINAL_KICK must be suppressed
    mgr.movingDistanceMeters = 4850;
    mgr.accumulatedMovingTimeMs = 1_800_000;
    mgr.lastActiveSegmentStartMs = Date.now();
    runWorkoutTick(mgr as unknown as Parameters<typeof runWorkoutTick>[0], Date.now());
    expect(dispatched.some((d) => d.event === WORKOUT_EVENTS.FINAL_KICK)).toBe(false);

    // Reach 5.0 km -> GOAL_COMPLETED still fires normally
    mgr.movingDistanceMeters = 5010;
    runWorkoutTick(mgr as unknown as Parameters<typeof runWorkoutTick>[0], Date.now());
    expect(dispatched.some((d) => d.event === WORKOUT_EVENTS.GOAL_COMPLETED)).toBe(true);
    mgr.destroy();
  });

  it('preserves pre-run Hot/Tired runContext across startWorkout (P0 bug fix)', () => {
    const { mgr } = createMockManager();
    mgr.state = 'READY';
    mgr.gpsPermissionStatus = 'granted';
    mgr.setRunContext('hot');
    mgr.setRunIntent('long');
    mgr.startWorkout();
    expect(mgr.runContext).toBe('hot');
    expect(mgr.runIntent).toBe('long');
    mgr.destroy();
  });

  it('applies 20s resume grace period on PaceGuardrailTracker after pausing and resuming', () => {
    const tracker = new PaceGuardrailTracker();
    const cfg = { enabled: true, minPaceSecPerKm: 330, maxPaceSecPerKm: 390 };
    tracker.onResume(120_000, 20_000);
    // 5s and 18s after resume -> inside 20s grace window, no alert
    expect(tracker.evaluate(cfg, 125_000, 290).alert).toBeNull();
    expect(tracker.evaluate(cfg, 138_000, 290).alert).toBeNull();
    // After 20s grace + 12s sustained deviation -> alert triggers normally
    expect(tracker.evaluate(cfg, 141_000, 290).alert).toBeNull();
    expect(tracker.evaluate(cfg, 154_000, 290).alert).toBe('too_fast');
  });

  it('flags recurring muscle soreness in Recovery Insight and respects Easy/Long intent in post-run takeaway', () => {
    const nowMs = Date.UTC(2026, 2, 20, 8, 0, 0);
    const soreRuns = [1, 2].map((d) => ({
      id: `sore_${d}`,
      schemaVersion: 2,
      activityMode: 'run' as const,
      startedAtMs: nowMs - d * 24 * 60 * 60 * 1000,
      finishedAtMs: nowMs - d * 24 * 60 * 60 * 1000 + 1800_000,
      savedAtMs: nowMs - d * 24 * 60 * 60 * 1000 + 1800_000,
      movingTimeMs: 1800_000,
      elapsedTimeMs: 1800_000,
      distanceMeters: 5000,
      averagePaceSecPerKm: 360,
      steps: null,
      stepSource: 'unavailable',
      laps: [],
      effortRating: 'easy' as const,
      bodyFeel: 'sore' as const,
      runWalkConfig: null,
      intervalSplits: [],
      phaseSummary: null,
      segments: [],
    }));
    const insight = computeRecoveryInsight(soreRuns, nowMs);
    expect(insight?.tone).toBe('caution');
    expect(insight?.titleEn).toContain('Soreness');

    // Easy/Long run with late walk break (slower second half) + easy effort -> supportive good takeaway
    const takeaway = computeActivityCoachingTakeaway({
      activityMode: 'run',
      runIntent: 'long',
      effortRating: 'easy',
      distanceMeters: 10_000,
      movingTimeMs: 4200_000,
      laps: [
        { splitPaceSecPerKm: 400 },
        { splitPaceSecPerKm: 405 },
        { splitPaceSecPerKm: 430 },
        { splitPaceSecPerKm: 445 },
      ],
    });
    expect(takeaway?.tone).toBe('good');
    expect(takeaway?.en).toContain('walk breaks');
  });
});
