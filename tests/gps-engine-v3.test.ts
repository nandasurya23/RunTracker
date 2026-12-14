import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GPS_CONFIG,
  GPS_SIGNAL_STATES,
  GpsKalmanFilter,
  GpsTrackProcessor,
  MOTION_STATES,
  computeInterpolatedLaps,
  getGpsConfigForMode,
  isValidRawPosition,
  type LapSplit,
} from '@/engines/gps-engine';
import { AutoPauseDetector } from '@/engines/workout-goals';
import { buildSegmentsFromPoints } from '@/engines/workout-helpers';
import { buildGpxXml, normalizeStoredPreferences, replayDistanceAndSegments } from '@/engines/storage-manager';
import { findBestLap, DEFAULT_INTERVAL_CONFIG, StructuredWorkoutEngine } from '@/engines/structured-guide';
import { IntervalGuideEngine } from '@/engines/interval-guide';
import { parseGpxRouteXml } from '@/engines/gpx-importer';
import { parseAndValidateBackupJson } from '@/lib/backup-manager';
import { buildSpeechText, WORKOUT_EVENTS } from '@/engines/audio-manager';
import { computeTrainingStats } from '@/lib/activity-analytics';
import {
  WORKOUT_STATES,
  WorkoutManager,
  type AudioManagerLike,
  type GpsWatcherLike,
  type RawGpsPosition,
  type StepCounterLike,
  type StorageManagerLike,
} from '@/engines/workout-manager';

const BASE_LAT = -6.2;
const BASE_LNG = 106.8;
const M_PER_DEG = 111320;
const COS_LAT = Math.cos((BASE_LAT * Math.PI) / 180);
const TS0 = 1_700_000_000_000;

describe('GPS Engine 3.0 — Accuracy, Outliers, State Machines & Data Integrity', () => {
  it('truly down-weights coarse 45m fixes in 2D ENU Kalman filter (gain < 0.2, no 0.42 floor)', () => {
    const kf = new GpsKalmanFilter(1.4, 3.5);
    kf.seed(BASE_LAT, BASE_LNG, 6, TS0);

    // Build confident velocity moving North at 3.0 m/s with tight 6m fixes
    for (let s = 1; s <= 5; s += 1) {
      const next = kf.preview(BASE_LAT + (s * 3.0) / M_PER_DEG, BASE_LNG, 6, TS0 + s * 1000);
      kf.commit(next);
    }

    // Sudden coarse ±45m multipath fix displaced 25m East
    const coarse = kf.preview(
      BASE_LAT + (6 * 3.0) / M_PER_DEG,
      BASE_LNG + 25 / (M_PER_DEG * COS_LAT),
      45,
      TS0 + 6000
    );

    expect(coarse.gain).toBeDefined();
    expect(coarse.gain as number).toBeLessThan(0.15);
    const lateralPullMeters = Math.abs((coarse.lng - BASE_LNG) * M_PER_DEG * COS_LAT);
    expect(lateralPullMeters).toBeLessThan(3.5);
  });

  it('breaks 3-outlier cluster deadlock via new segment anchor with ZERO teleport distance', () => {
    const proc = new GpsTrackProcessor(getGpsConfigForMode('run'));
    proc.processPosition(
      { lat: BASE_LAT, lng: BASE_LNG, accuracy: 8, timestampMs: TS0 },
      { isRecording: true, segmentIndex: 0, movingTimeMs: 0, receivedAtMs: TS0 }
    );
    // Run 30m normally
    for (let s = 1; s <= 10; s += 1) {
      proc.processPosition(
        { lat: BASE_LAT + (s * 3.0) / M_PER_DEG, lng: BASE_LNG, accuracy: 8, timestampMs: TS0 + s * 1000 },
        { isRecording: true, segmentIndex: 0, movingTimeMs: s * 1000, receivedAtMs: TS0 + s * 1000 }
      );
    }
    const distBeforeJump = proc.totalDistanceMeters;
    expect(distBeforeJump).toBeGreaterThan(25);

    // 3 consecutive fixes teleported 500m away (mutually consistent at ~0 m/s)
    const jumpLat = BASE_LAT + 500 / M_PER_DEG;
    let reanchorResult = null;
    for (let i = 1; i <= 3; i += 1) {
      const ts = TS0 + (10 + i) * 1000;
      const res = proc.processPosition(
        { lat: jumpLat + (i * 0.5) / M_PER_DEG, lng: BASE_LNG, accuracy: 12, timestampMs: ts },
        { isRecording: true, segmentIndex: 0, movingTimeMs: (10 + i) * 1000, receivedAtMs: ts }
      );
      if (i < 3) {
        expect(res.accepted).toBe(false);
        expect(res.reason).toBe('outlier');
      } else {
        reanchorResult = res;
      }
    }

    expect(reanchorResult?.accepted).toBe(true);
    expect(reanchorResult?.isAnchor).toBe(true);
    expect(reanchorResult?.segmentBreak).toBe(true);
    expect(reanchorResult?.deltaMeters).toBe(0);
    // Total distance must NOT jump by +500m
    expect(proc.totalDistanceMeters).toBeCloseTo(distBeforeJump, 4);
    expect(proc.signalState).toBe(GPS_SIGNAL_STATES.RECOVERING);
  });

  it('creates a clean segment break after a 30s blind tunnel/background gap without chord distance', () => {
    const proc = new GpsTrackProcessor(getGpsConfigForMode('run'));
    for (let s = 0; s <= 5; s += 1) {
      proc.processPosition(
        { lat: BASE_LAT + (s * 3.0) / M_PER_DEG, lng: BASE_LNG, accuracy: 8, timestampMs: TS0 + s * 1000 },
        { isRecording: true, segmentIndex: 0, movingTimeMs: s * 1000, receivedAtMs: TS0 + s * 1000 }
      );
    }
    const distBeforeGap = proc.totalDistanceMeters;

    // 30s blind gap, runner emerged 90m further north
    const afterGap = proc.processPosition(
      { lat: BASE_LAT + 105 / M_PER_DEG, lng: BASE_LNG, accuracy: 10, timestampMs: TS0 + 35000 },
      { isRecording: true, segmentIndex: 0, movingTimeMs: 35000, receivedAtMs: TS0 + 35000 }
    );

    expect(afterGap.accepted).toBe(true);
    expect(afterGap.isAnchor).toBe(true);
    expect(afterGap.segmentBreak).toBe(true);
    expect(afterGap.deltaMeters).toBe(0);
    expect(proc.totalDistanceMeters).toBeCloseTo(distBeforeGap, 4);
  });

  it('blocks stationary urban jitter and prevents phantom Current Pace from Doppler speed on rejected drift', () => {
    const proc = new GpsTrackProcessor(getGpsConfigForMode('run'));
    for (let s = 0; s <= 30; s += 1) {
      const ts = TS0 + s * 1000;
      const offsetM = s === 0 ? 0 : (s % 2 === 0 ? 3.5 : -3.5);
      proc.processPosition(
        {
          lat: BASE_LAT + offsetM / M_PER_DEG,
          lng: BASE_LNG,
          accuracy: 30,
          timestampMs: ts,
          speedMps: 0.7, // noisy Doppler reading while standing still
        },
        { isRecording: true, segmentIndex: 0, movingTimeMs: s * 1000, receivedAtMs: ts }
      );
    }

    expect(proc.totalDistanceMeters).toBe(0);
    expect(proc.motionState).toBe(MOTION_STATES.STATIONARY);
    expect(proc.getCurrentPaceSecPerKm(TS0 + 30000, true)).toBeNull();
  });

  it('rejects Null Island (0,0) and accuracy <= 0, and flags iOS Precise Location OFF', () => {
    expect(isValidRawPosition({ lat: 0, lng: 0, accuracy: 10, timestampMs: TS0 })).toBe(false);
    expect(isValidRawPosition({ lat: BASE_LAT, lng: BASE_LNG, accuracy: 0, timestampMs: TS0 })).toBe(false);

    const proc = new GpsTrackProcessor(DEFAULT_GPS_CONFIG);
    for (let i = 0; i < 3; i += 1) {
      proc.processPosition(
        { lat: BASE_LAT, lng: BASE_LNG, accuracy: 1200, timestampMs: TS0 + i * 1000 },
        { isRecording: false, segmentIndex: 0, movingTimeMs: 0, receivedAtMs: TS0 + i * 1000 }
      );
    }
    expect(proc.preciseLocationSuspectedOff).toBe(true);
    expect(proc.getRawTelemetry().length).toBe(3);
  });

  it('keeps 1 KM Auto Laps and Best 1K PR isolated from Manual Laps', () => {
    const manualLap: LapSplit = {
      lapNumber: 1,
      targetDistanceMeters: 400,
      lapDistanceMeters: 400,
      splitDurationMs: 120000,
      splitPaceSecPerKm: 300,
      cumulativeMovingTimeMs: 120000,
      completedAtMs: TS0 + 120000,
      isManual: true,
    };

    // Crossing 1000m at 300s (5:00/km) AFTER a manual lap at 400m
    const res = computeInterpolatedLaps({
      prevDistMeters: 990,
      newDistMeters: 1010,
      prevMovingMs: 297000,
      newMovingMs: 303000,
      prevTimestampMs: TS0 + 297000,
      newTimestampMs: TS0 + 303000,
      existingLaps: [manualLap],
      lastLapBoundaryMovingMs: 0, // Auto-lap boundary untouched by manual lap!
    });

    expect(res.newLaps).toHaveLength(1);
    expect(res.newLaps[0].lapNumber).toBe(1);
    expect(res.newLaps[0].targetDistanceMeters).toBe(1000);
    expect(res.newLaps[0].splitDurationMs).toBeCloseTo(300000, 3);
    expect(res.newLaps[0].splitPaceSecPerKm).toBeCloseTo(300, 3);

    // Best lap & Best 1K PR must exclude short manual sprint laps
    const fastShortManual: LapSplit = {
      lapNumber: 2,
      targetDistanceMeters: 420,
      lapDistanceMeters: 20,
      splitDurationMs: 3000,
      splitPaceSecPerKm: 150, // 2:30/km 20m sprint
      cumulativeMovingTimeMs: 123000,
      completedAtMs: TS0 + 123000,
      isManual: true,
    };
    const combinedLaps = [manualLap, fastShortManual, res.newLaps[0]];
    expect(findBestLap(combinedLaps)?.lapNumber).toBe(1);
    expect(findBestLap(combinedLaps)?.isManual).toBeUndefined();

    const stats = computeTrainingStats([
      {
        id: 'act-mix',
        schemaVersion: 2,
        activityMode: 'run',
        startedAtMs: TS0,
        finishedAtMs: TS0 + 303000,
        savedAtMs: TS0 + 303000,
        movingTimeMs: 303000,
        elapsedTimeMs: 303000,
        distanceMeters: 1010,
        averagePaceSecPerKm: 300,
        steps: null,
        stepSource: 'unavailable',
        laps: combinedLaps,
        effortRating: null,
        runWalkConfig: null,
        intervalSplits: [],
        phaseSummary: null,
        segments: [],
      },
    ]);
    expect(stats.prs.fastest1k?.valueLabel).toBe('05:00 /km');
  });

  it('preserves altitudeMeters in buildSegmentsFromPoints -> GPX <ele> and replays missed 1 KM auto laps', () => {
    const points = [
      {
        sessionId: 's1',
        seq: 0,
        segmentIndex: 0,
        lat: BASE_LAT,
        lng: BASE_LNG,
        accuracy: 8,
        timestampMs: TS0,
        cumulativeDistanceMeters: 0,
        movingTimeMs: 0,
        phaseType: 'run',
        altitudeMeters: 42.5,
      },
      {
        sessionId: 's1',
        seq: 1,
        segmentIndex: 0,
        lat: BASE_LAT + 1020 / M_PER_DEG,
        lng: BASE_LNG,
        accuracy: 8,
        timestampMs: TS0 + 306000,
        cumulativeDistanceMeters: 1020,
        movingTimeMs: 306000,
        phaseType: 'run',
        altitudeMeters: 55.2,
      },
    ];

    const segs = buildSegmentsFromPoints(points);
    expect(segs[0].points[0].altitudeMeters).toBe(42.5);
    expect(segs[0].points[1].altitudeMeters).toBe(55.2);

    const gpx = buildGpxXml({ id: 's1', startedAtMs: TS0, distanceMeters: 1020, segments: segs });
    expect(gpx).toContain('<ele>42.5</ele>');
    expect(gpx).toContain('<ele>55.2</ele>');

    const replayed = replayDistanceAndSegments(points);
    expect(replayed.replayedAutoLaps).toHaveLength(1);
    expect(replayed.replayedAutoLaps[0].lapNumber).toBe(1);
    expect(replayed.replayedAutoLaps[0].splitPaceSecPerKm).toBeGreaterThan(290);
    expect(replayed.replayedAutoLaps[0].splitPaceSecPerKm).toBeLessThan(310);
  });

  it('supports timer-driven AutoPause on GPS silence, walk calibration, and 2-fix resume confirmation', () => {
    const detector = new AutoPauseDetector();

    // Slow walker at 0.45 m/s in walk mode must NOT auto-pause
    for (let s = 15; s <= 30; s += 1) {
      const action = detector.evaluatePosition({
        enabled: true,
        isRecording: true,
        isPaused: false,
        movingTimeMs: s * 1000,
        nowMs: TS0 + s * 1000,
        lat: BASE_LAT,
        lng: BASE_LNG,
        accuracy: 10,
        speedMps: 0.45,
        activityMode: 'walk',
      });
      expect(action).toBeNull();
    }

    // Timer tick triggers auto_pause after 7s of GPS silence
    const tickAction = detector.evaluateTick({
      enabled: true,
      isRecording: true,
      movingTimeMs: 25000,
      nowMs: TS0 + 25000,
      lastConfirmedMoveMs: TS0 + 17000,
      lastKnownLat: BASE_LAT,
      lastKnownLng: BASE_LNG,
    });
    expect(tickAction).toBe('auto_pause');
    expect(detector.isAutoPaused).toBe(true);

    // Single multipath jump 15m away with motionState provided must NOT resume on 1st fix
    const jump1 = detector.evaluatePosition({
      enabled: true,
      isRecording: false,
      isPaused: true,
      movingTimeMs: 25000,
      nowMs: TS0 + 28000,
      lat: BASE_LAT + 15 / M_PER_DEG,
      lng: BASE_LNG,
      accuracy: 12,
      speedMps: 0.2,
      motionState: MOTION_STATES.STATIONARY,
    });
    expect(jump1).toBeNull();
  });

  it('stops GPS watcher on FINISHED, restores elevation on recovery, and exports valid telemetry JSON', async () => {
    let onPos: ((pos: RawGpsPosition) => void) | null = null;
    let stopCalls = 0;
    let startCalls = 0;

    const gpsWatcher: GpsWatcherLike = {
      isSupported: () => true,
      checkPermissionState: async () => 'granted',
      start: (cb) => {
        startCalls += 1;
        onPos = cb;
        return true;
      },
      stop: () => {
        stopCalls += 1;
      },
      nudge: () => false,
      restart: () => true,
    };

    const audioManager: AudioManagerLike = {
      getPreferences: () => ({ audioEnabled: false, voiceEnabled: false, hapticEnabled: false }),
      setPreferences: () => {},
      getCapabilities: () => ({
        audioSupported: false,
        speechSupported: false,
        vibrationSupported: false,
        audioUnlocked: false,
      }),
      unlockAudio: () => false,
      triggerHapticPulse: () => false,
      dispatch: () => ({ visualNotice: null }),
      testFeedback: () => ({ visualNotice: null }),
      playCountdownTick: () => {},
      announceLiveStatus: () => ({ visualNotice: null }),
    };

    const storageManager: StorageManagerLike = {
      init: async () => ({ available: true, status: 'idle', lastSavedAtMs: null, lastError: null }),
      getStatus: () => ({ available: true, status: 'idle', lastSavedAtMs: null, lastError: null }),
      loadPreferences: async () => ({}),
      savePreferences: async () => true,
      listCompletedActivities: async () => [],
      loadPendingSession: async () => ({
        session: {
          sessionId: 'rec-elev-1',
          status: WORKOUT_STATES.PAUSED,
          startedAtMs: TS0,
          updatedAtMs: TS0 + 60000,
          accumulatedMovingTimeMs: 60000,
          movingDistanceMeters: 250,
          elevationGainMeters: 42,
          segmentIndex: 0,
          pointCount: 0,
          laps: [],
        },
        points: [],
        integrityRepaired: false,
      }),
      saveActiveSnapshot: async () => ({ ok: true }),
      saveCompletedActivity: async () => ({ ok: true }),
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

    const emitPosition = (pos: RawGpsPosition) => {
      onPos?.(pos);
    };
    const wm = new WorkoutManager({ gpsWatcher, audioManager, storageManager, stepCounter });
    await wm.init();
    await wm.recoverSession('resume');
    expect(wm.getSnapshot().elevationGainMeters).toBe(42);

    // Finish stops GPS watcher to save battery
    const stopsBeforeFinish = stopCalls;
    wm.finishWorkout();
    expect(stopCalls).toBeGreaterThan(stopsBeforeFinish);

    // Saving returns to READY and restarts GPS watcher
    const startsBeforeSave = startCalls;
    await wm.saveActivity();
    expect(wm.getSnapshot().state).toBe(WORKOUT_STATES.READY);
    expect(startCalls).toBeGreaterThan(startsBeforeSave);

    // Telemetry export is valid JSON containing engineVersion 3.0
    emitPosition({ lat: BASE_LAT, lng: BASE_LNG, accuracy: 8, timestampMs: Date.now() });
    const parsed = JSON.parse(wm.exportRawGpsTelemetryJson()) as {
      engineVersion: string;
      entries: unknown[];
    };
    expect(parsed.engineVersion).toBe('3.0');
    expect(parsed.entries.length).toBeGreaterThanOrEqual(1);

    wm.destroy();
  });

  it('fires 3-2-1 countdown ticks reliably at 1000ms intervals in IntervalGuideEngine', () => {
    const guide = new IntervalGuideEngine({
      runDurationSec: 30,
      walkDurationSec: 30,
      cooldownDurationSec: 0,
      targetRounds: 1,
      startWith: 'run',
    });
    guide.start(0, 0);
    const heardSteps: number[] = [];
    // Simulate 1000ms ticks with slight +80ms jitter
    for (let s = 1; s <= 31; s += 1) {
      const res = guide.update(s * 1000 + 80, s * 3);
      for (const cue of res.cues) {
        if (cue.type === 'COUNTDOWN_TICK') heardSteps.push(cue.step);
      }
    }
    expect(heardSteps).toEqual([3, 2, 1]);
  });

  it('supports multi-step catch-up, drift-free boundaries, and serialize/restore in StructuredWorkoutEngine', () => {
    const engine = new StructuredWorkoutEngine();
    engine.configureInterval({
      ...DEFAULT_INTERVAL_CONFIG,
      warmupDurationSec: 30,
      workDurationSec: 30,
      recoveryDurationSec: 30,
      targetRounds: 2,
      cooldownDurationSec: 0,
    });
    engine.start(0, 0);

    // Jump straight from 0s to 95s (passes Warmup 30s + Work1 60s + Recovery1 90s)
    const caughtUp = engine.update(95000, 380, 260);
    expect(caughtUp.phaseChanged).toBe(true);
    expect(engine.splits.length).toBe(3);
    expect(engine.stepStartMovingMs).toBe(90000); // exact boundary, no 5s drift

    const saved = engine.serialize();
    const restored = new StructuredWorkoutEngine();
    restored.restore(saved);
    expect(restored.active).toBe(true);
    expect(restored.stepIndex).toBe(engine.stepIndex);
    expect(restored.splits.length).toBe(3);
    expect(restored.stepStartMovingMs).toBe(90000);
  });

  it('computes GPX route distance per-<trkseg>, rejects corrupt backup segments, and rejects stale OS cached initial fix', () => {
    // 2 segments separated by ~11.1km jump; each segment is ~111m
    const multiSegGpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1">
  <trk><name>Multi Seg</name>
    <trkseg>
      <trkpt lat="-6.2000" lon="106.8000"></trkpt>
      <trkpt lat="-6.2010" lon="106.8000"></trkpt>
    </trkseg>
    <trkseg>
      <trkpt lat="-6.3000" lon="106.8000"></trkpt>
      <trkpt lat="-6.3010" lon="106.8000"></trkpt>
    </trkseg>
  </trk>
</gpx>`;
    const gpxRes = parseGpxRouteXml(multiSegGpx);
    expect(gpxRes.ok).toBe(true);
    // Must be ~222m (NOT ~11,300m!)
    expect(gpxRes.route!.distanceMeters).toBeGreaterThan(200);
    expect(gpxRes.route!.distanceMeters).toBeLessThan(260);

    // Deep backup validator drops corrupt segments
    const backupRes = parseAndValidateBackupJson(
      JSON.stringify({
        app: 'PACELINE',
        schemaVersion: 2,
        activities: [
          { id: 'bad-seg', distanceMeters: 500, movingTimeMs: 120000, segments: [null] },
          { id: 'bad-coord', distanceMeters: 500, movingTimeMs: 120000, segments: [{ points: [{ lat: 999, lng: 0 }] }] },
          { id: 'good-1', distanceMeters: 500, movingTimeMs: 120000, segments: [{ points: [{ lat: -6.2, lng: 106.8 }] }] },
        ],
      })
    );
    expect(backupRes.ok).toBe(true);
    expect(backupRes.activities?.map((a) => a.id)).toEqual(['good-1']);

    // Stale OS-cached initial fix (> 15s older than receivedAtMs) rejected cleanly
    const proc = new GpsTrackProcessor(DEFAULT_GPS_CONFIG);
    const stale = proc.processPosition(
      { lat: BASE_LAT, lng: BASE_LNG, accuracy: 8, timestampMs: TS0 - 45000 },
      { isRecording: true, segmentIndex: 0, movingTimeMs: 0, receivedAtMs: TS0 }
    );
    expect(stale.accepted).toBe(false);
    expect(stale.reason).toBe('stale_cache');

    // Voice start announcement for Tempo mode includes initial phase
    const tempoSpeech = buildSpeechText(WORKOUT_EVENTS.WORKOUT_STARTED, {
      activityMode: 'tempo',
      initialPhase: 'warmup',
      durationSec: 180,
    });
    expect(tempoSpeech).toContain('Warm up');
  });

  it('V1 regression: preserves V4 preferences, rawLat/rawLng/speedMps in segments, Auto-Pause wake grace, and pace decay without Doppler', () => {
    // 1. Preferences round-trip preserves all V4 settings
    const prefs = normalizeStoredPreferences({
      voiceLanguage: 'id',
      coachStyle: 'race',
      splitCueMeters: 500,
      paceGuardrail: { enabled: true, minPaceSecPerKm: 270, maxPaceSecPerKm: 315 },
      workoutGoal: { type: 'distance', targetDistanceKm: 10, targetDurationMin: 50, halfwayAlert: true },
      metronome: { enabled: true, spm: 180, mode: 'km_check', checkDurationSec: 12 },
    });
    expect(prefs.voiceLanguage).toBe('id');
    expect(prefs.coachStyle).toBe('race');
    expect(prefs.splitCueMeters).toBe(500);
    expect(prefs.paceGuardrail.enabled).toBe(true);
    expect(prefs.paceGuardrail.minPaceSecPerKm).toBe(270);
    expect(prefs.workoutGoal.type).toBe('distance');
    expect(prefs.workoutGoal.targetDistanceKm).toBe(10);
    expect(prefs.metronome.enabled).toBe(true);
    expect(prefs.metronome.spm).toBe(180);

    // 2. Raw GPS coordinates & speedMps preserved in buildSegmentsFromPoints
    const segs = buildSegmentsFromPoints([
      {
        sessionId: 's-raw',
        seq: 0,
        segmentIndex: 0,
        lat: BASE_LAT,
        lng: BASE_LNG,
        rawLat: BASE_LAT + 0.00001,
        rawLng: BASE_LNG - 0.00001,
        accuracy: 6,
        timestampMs: TS0,
        cumulativeDistanceMeters: 0,
        movingTimeMs: 0,
        speedMps: 3.2,
        phaseType: 'run',
        altitudeMeters: 12,
      },
    ]);
    expect(segs[0].points[0].rawLat).toBeCloseTo(BASE_LAT + 0.00001, 7);
    expect(segs[0].points[0].rawLng).toBeCloseTo(BASE_LNG - 0.00001, 7);
    expect(segs[0].points[0].speedMps).toBe(3.2);

    // 3. Auto-Pause wake-up grace prevents false auto-pause right after returning from background
    const detector = new AutoPauseDetector();
    detector.onForegroundResume(TS0 + 30000, 8000);
    const duringGrace = detector.evaluateTick({
      enabled: true,
      isRecording: true,
      movingTimeMs: 30000,
      nowMs: TS0 + 32000,
      lastConfirmedMoveMs: TS0 + 15000, // 17s silent while screen locked
      lastKnownLat: BASE_LAT,
      lastKnownLng: BASE_LNG,
    });
    expect(duringGrace).toBeNull();
    const afterGrace = detector.evaluateTick({
      enabled: true,
      isRecording: true,
      movingTimeMs: 39000,
      nowMs: TS0 + 39000,
      lastConfirmedMoveMs: TS0 + 15000,
      lastKnownLat: BASE_LAT,
      lastKnownLng: BASE_LNG,
    });
    expect(afterGrace).toBe('auto_pause');

    // 4. Current Pace decays to null promptly on stop even when coords.speed is null
    const proc = new GpsTrackProcessor(getGpsConfigForMode('run'));
    for (let s = 0; s <= 8; s += 1) {
      const ts = TS0 + s * 1000;
      proc.processPosition(
        { lat: BASE_LAT + (s * 3.2) / M_PER_DEG, lng: BASE_LNG, accuracy: 6, timestampMs: ts, speedMps: null },
        { isRecording: true, segmentIndex: 0, movingTimeMs: s * 1000, receivedAtMs: ts }
      );
    }
    const paceMoving = proc.getCurrentPaceSecPerKm(TS0 + 8000, true);
    expect(paceMoving).not.toBeNull();

    // Stop completely for 4 seconds (no Doppler speedMps)
    const stoppedLat = BASE_LAT + (8 * 3.2) / M_PER_DEG;
    for (let s = 9; s <= 12; s += 1) {
      const ts = TS0 + s * 1000;
      proc.processPosition(
        { lat: stoppedLat, lng: BASE_LNG, accuracy: 6, timestampMs: ts, speedMps: null },
        { isRecording: true, segmentIndex: 0, movingTimeMs: s * 1000, receivedAtMs: ts }
      );
    }
    expect(proc.motionState).toBe(MOTION_STATES.STATIONARY);
    // Must clear to null by 4s (instead of staying frozen for 8s stale timeout!)
    expect(proc.getCurrentPaceSecPerKm(TS0 + 12000, true)).toBeNull();
  });

  it('triggers segmentBreak after tunnel dropout even if poor-accuracy fixes arrived during the gap (P1-2)', () => {
    const proc = new GpsTrackProcessor(getGpsConfigForMode('run'));
    for (let s = 0; s <= 5; s += 1) {
      const ts = TS0 + s * 1000;
      proc.processPosition(
        { lat: BASE_LAT + (s * 3.0) / M_PER_DEG, lng: BASE_LNG, accuracy: 6, timestampMs: ts },
        { isRecording: true, segmentIndex: 0, movingTimeMs: s * 1000, receivedAtMs: ts }
      );
    }
    const distBeforeTunnel = proc.totalDistanceMeters;

    // 25s inside tunnel: OS emits poor-accuracy cell/Wi-Fi fixes (80m) every 5s
    for (let s = 10; s <= 30; s += 5) {
      const ts = TS0 + s * 1000;
      const rej = proc.processPosition(
        { lat: BASE_LAT + (s * 3.0) / M_PER_DEG, lng: BASE_LNG, accuracy: 80, timestampMs: ts },
        { isRecording: true, segmentIndex: 0, movingTimeMs: s * 1000, receivedAtMs: ts }
      );
      expect(rej.accepted).toBe(false);
      expect(rej.reason).toBe('accuracy');
    }

    // Exit tunnel at s=35 (100m further): must re-anchor as a NEW segment with 0 teleport distance
    const exitTs = TS0 + 35000;
    const exitRes = proc.processPosition(
      { lat: BASE_LAT + (35 * 3.0) / M_PER_DEG, lng: BASE_LNG, accuracy: 7, timestampMs: exitTs },
      { isRecording: true, segmentIndex: 0, movingTimeMs: 35000, receivedAtMs: exitTs }
    );
    expect(exitRes.accepted).toBe(true);
    expect(exitRes.segmentBreak).toBe(true);
    expect(exitRes.deltaMeters).toBe(0);
    expect(proc.totalDistanceMeters).toBeCloseTo(distBeforeTunnel, 2);
  });
});
