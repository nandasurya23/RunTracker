import { describe, expect, it } from 'vitest';
import { ElevationGainTracker } from '@/engines/gps-elevation';
import {
  CUSTOM_WORKOUT_TEMPLATES,
  DEFAULT_INTERVAL_CONFIG,
  DEFAULT_TEMPO_CONFIG,
  StructuredWorkoutEngine,
  decodeCustomWorkoutFromSearch,
  encodeCustomWorkoutToParam,
  evaluateTempoPaceZone,
  findBestLap,
} from '@/engines/structured-guide';
import { INTERVAL_PHASES } from '@/engines/interval-presets';

describe('ElevationGainTracker', () => {
  it('returns null when altitude is missing or accuracy is null / > 25m', () => {
    const tracker = new ElevationGainTracker();
    expect(tracker.getGainMeters()).toBeNull();
    tracker.update(100, 40);
    expect(tracker.getGainMeters()).toBeNull();
    tracker.update(100, null);
    expect(tracker.getGainMeters()).toBeNull();
    tracker.update(null, 10);
    expect(tracker.getGainMeters()).toBeNull();
  });

  it('suppresses flat-road altitude jitter (±2.5m) to 0m gain', () => {
    const tracker = new ElevationGainTracker();
    for (let i = 0; i < 30; i += 1) {
      const jitter = i % 2 === 0 ? 2.5 : -2.5;
      tracker.update(50 + jitter, 10);
    }
    expect(tracker.getGainMeters()).toBe(0);
  });

  it('tracks genuine uphill elevation gain and ignores downhill descent', () => {
    const tracker = new ElevationGainTracker();
    // Climb smoothly from 100m to 130m
    for (let a = 100; a <= 130; a += 1) {
      tracker.update(a, 8);
    }
    const afterClimb = tracker.getGainMeters() ?? 0;
    expect(afterClimb).toBeGreaterThanOrEqual(24);
    expect(afterClimb).toBeLessThanOrEqual(30);

    // Descend back down to 110m (gain must NOT decrease or increase)
    for (let a = 129; a >= 110; a -= 1) {
      tracker.update(a, 8);
    }
    expect(tracker.getGainMeters()).toBe(afterClimb);
  });
});

describe('StructuredWorkoutEngine (Interval & Tempo) and Best KM', () => {
  it('advances Interval mode through Warm-Up -> Work -> Recovery -> Cool-Down -> Complete', () => {
    const engine = new StructuredWorkoutEngine();
    engine.configureInterval({
      ...DEFAULT_INTERVAL_CONFIG,
      warmupDurationSec: 30,
      workDurationSec: 30,
      recoveryDurationSec: 30,
      targetRounds: 2,
      cooldownDurationSec: 30,
    });
    const first = engine.start(0, 0);
    expect(first?.phase).toBe(INTERVAL_PHASES.WARMUP);

    // Switch to Work 1 at 30s
    const r1 = engine.update(30000, 100, 300);
    expect(r1.phaseChanged).toBe(true);
    expect(engine.getCurrentPhase()).toBe(INTERVAL_PHASES.WORK);

    // Switch to Recovery 1 at 60s
    const r2 = engine.update(60000, 260, 240);
    expect(r2.phaseChanged).toBe(true);
    expect(engine.getCurrentPhase()).toBe(INTERVAL_PHASES.RECOVERY);

    // Switch to Work 2 at 90s
    engine.update(90000, 360, 360);
    expect(engine.getCurrentPhase()).toBe(INTERVAL_PHASES.WORK);

    // Switch to Cool-Down at 120s
    engine.update(120000, 520, 240);
    expect(engine.getCurrentPhase()).toBe(INTERVAL_PHASES.COOLDOWN);

    // Complete at 150s
    const fin = engine.update(150000, 620, 400);
    expect(fin.cues.some((c) => c.type === 'GUIDE_COMPLETE')).toBe(true);
    expect(engine.splits.length).toBe(5);
  });

  it('evaluates Tempo Pace zones and emits periodic pace check cues', () => {
    expect(evaluateTempoPaceZone(330, 330, 15)).toBe('on_pace');
    expect(evaluateTempoPaceZone(300, 330, 15)).toBe('too_fast');
    expect(evaluateTempoPaceZone(360, 330, 15)).toBe('too_slow');
    expect(evaluateTempoPaceZone(null, 330, 15)).toBeNull();

    const engine = new StructuredWorkoutEngine();
    engine.configureTempo({
      ...DEFAULT_TEMPO_CONFIG,
      warmupDurationSec: 0,
      tempoDurationSec: 600,
      cooldownDurationSec: 0,
      targetPaceSecPerKm: 330,
      toleranceSecPerKm: 15,
    });
    engine.start(0, 0);
    expect(engine.getCurrentPhase()).toBe(INTERVAL_PHASES.TEMPO);

    // At 125s with slow pace (370s/km), should emit TEMPO_PACE_CHECK too_slow
    const res = engine.update(125000, 350, 370);
    const cue = res.cues.find((c) => c.type === 'TEMPO_PACE_CHECK');
    expect(cue).toBeDefined();
    if (cue && cue.type === 'TEMPO_PACE_CHECK') {
      expect(cue.zone).toBe('too_slow');
    }
  });

  it('finds fastest 1 KM lap accurately', () => {
    expect(findBestLap([])).toBeNull();
    const best = findBestLap([
      {
        lapNumber: 1,
        targetDistanceMeters: 1000,
        lapDistanceMeters: 1000,
        splitDurationMs: 360000,
        splitPaceSecPerKm: 360,
        cumulativeMovingTimeMs: 360000,
        completedAtMs: 360000,
      },
      {
        lapNumber: 2,
        targetDistanceMeters: 2000,
        lapDistanceMeters: 1000,
        splitDurationMs: 315000,
        splitPaceSecPerKm: 315,
        cumulativeMovingTimeMs: 675000,
        completedAtMs: 675000,
      },
    ]);
    expect(best?.lapNumber).toBe(2);
    expect(best?.splitPaceSecPerKm).toBe(315);
  });

  it('encodes, decodes, and executes custom multi-step pyramid workouts', () => {
    const pyramid = CUSTOM_WORKOUT_TEMPLATES[0].steps;
    const encoded = encodeCustomWorkoutToParam(pyramid);
    expect(encoded).toContain('k:400m');
    expect(encoded).toContain('k:800m');

    const decoded = decodeCustomWorkoutFromSearch(`?workout=${encodeURIComponent(encoded)}`);
    expect(decoded).toEqual(pyramid);

    const engine = new StructuredWorkoutEngine();
    engine.configureInterval({
      ...DEFAULT_INTERVAL_CONFIG,
      customSteps: decoded!,
    });
    expect(engine.steps).toHaveLength(pyramid.length);
    expect(engine.targetRounds).toBe(3); // 400m, 800m, 400m
    const first = engine.start(0, 0);
    expect(first?.phase).toBe('warmup');
  });
});
