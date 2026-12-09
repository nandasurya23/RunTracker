import { describe, expect, it, vi } from 'vitest';
import { STEP_SENSOR_STATUS, StepCounterEngine } from '@/engines/step-counter';

function feedGravitySine(
  engine: StepCounterEngine,
  opts: { hz: number; amp: number; freqHz: number; durationSec: number }
): number {
  const dtMs = 1000 / opts.hz;
  const totalSamples = Math.floor(opts.durationSec * opts.hz);
  const ts0 = 100000;

  for (let i = 0; i <= totalSamples; i += 1) {
    const tSec = i / opts.hz;
    const az = 9.81 + opts.amp * Math.sin(2 * Math.PI * opts.freqHz * tSec);
    engine.processAcceleration(0, 0, az, Math.round(ts0 + i * dtMs));
  }

  return engine.steps;
}

function feedLinearSine(
  engine: StepCounterEngine,
  opts: { hz: number; amp: number; freqHz: number; durationSec: number }
): number {
  const dtMs = 1000 / opts.hz;
  const totalSamples = Math.floor(opts.durationSec * opts.hz);
  const ts0 = 100000;

  for (let i = 0; i <= totalSamples; i += 1) {
    const tSec = i / opts.hz;
    const az = opts.amp * Math.sin(2 * Math.PI * opts.freqHz * tSec);
    engine.processLinearAcceleration(0, 0, az, Math.round(ts0 + i * dtMs));
  }

  return engine.steps;
}

describe('StepCounterEngine', () => {
  it('60Hz gentle walk (0.8 m/s², 1.8Hz, 5s): 8–9 steps', () => {
    const onStep = vi.fn();
    const engine = new StepCounterEngine({ onStep });
    engine.startCounting();

    const steps = feedGravitySine(engine, {
      hz: 60,
      amp: 0.8,
      freqHz: 1.8,
      durationSec: 5,
    });

    expect(steps).toBeGreaterThanOrEqual(8);
    expect(steps).toBeLessThanOrEqual(9);
    expect(onStep).toHaveBeenCalledTimes(steps);
    expect(engine.getSnapshot().status).toBe(STEP_SENSOR_STATUS.ACTIVE);
    expect(engine.getSnapshot().steps).toBe(steps);
  });

  it('60Hz normal walk (1.2 m/s², 1.8Hz, 5s): 8–9 steps', () => {
    const engine = new StepCounterEngine();
    engine.startCounting();

    const steps = feedGravitySine(engine, {
      hz: 60,
      amp: 1.2,
      freqHz: 1.8,
      durationSec: 5,
    });

    expect(steps).toBeGreaterThanOrEqual(8);
    expect(steps).toBeLessThanOrEqual(9);
  });

  it('60Hz brisk walk (2.2 m/s², 2.2Hz, 5s): 10–11 steps', () => {
    const engine = new StepCounterEngine();
    engine.startCounting();

    const steps = feedGravitySine(engine, {
      hz: 60,
      amp: 2.2,
      freqHz: 2.2,
      durationSec: 5,
    });

    expect(steps).toBeGreaterThanOrEqual(10);
    expect(steps).toBeLessThanOrEqual(11);
  });

  it('60Hz desk tremor (0.25 m/s², 2.0Hz, 5s): 0 steps', () => {
    const engine = new StepCounterEngine();
    engine.startCounting();

    const steps = feedGravitySine(engine, {
      hz: 60,
      amp: 0.25,
      freqHz: 2.0,
      durationSec: 5,
    });

    expect(steps).toBe(0);
  });

  it('10Hz sparse walk (1.4 m/s², 1.8Hz, 5s): 8–9 steps', () => {
    const engine = new StepCounterEngine();
    engine.startCounting();

    const steps = feedGravitySine(engine, {
      hz: 10,
      amp: 1.4,
      freqHz: 1.8,
      durationSec: 5,
    });

    expect(steps).toBeGreaterThanOrEqual(8);
    expect(steps).toBeLessThanOrEqual(9);
  });

  it('processLinearAcceleration 60Hz (1.4 m/s², 1.8Hz, 5s): 7–11 steps; tremor: 0 steps', () => {
    const walkEngine = new StepCounterEngine();
    walkEngine.startCounting();

    const walkSteps = feedLinearSine(walkEngine, {
      hz: 60,
      amp: 1.4,
      freqHz: 1.8,
      durationSec: 5,
    });

    expect(walkSteps).toBeGreaterThanOrEqual(7);
    expect(walkSteps).toBeLessThanOrEqual(11);

    const tremorEngine = new StepCounterEngine();
    tremorEngine.startCounting();

    const tremorSteps = feedLinearSine(tremorEngine, {
      hz: 60,
      amp: 0.25,
      freqHz: 2.0,
      durationSec: 5,
    });

    expect(tremorSteps).toBe(0);
  });

  it('Paused (not started): 0 steps while confirming sensor availability', () => {
    const engine = new StepCounterEngine();
    // Not started
    const stepsNotStarted = feedGravitySine(engine, {
      hz: 60,
      amp: 1.4,
      freqHz: 1.8,
      durationSec: 5,
    });

    expect(stepsNotStarted).toBe(0);
    expect(engine.sensorConfirmed).toBe(true);
    expect(engine.getSnapshot().steps).toBe(0);

    // Start then pause immediately
    engine.startCounting();
    engine.pauseCounting();
    const stepsPaused = feedGravitySine(engine, {
      hz: 60,
      amp: 1.4,
      freqHz: 1.8,
      durationSec: 5,
    });
    expect(stepsPaused).toBe(0);
  });

  it('rejects toe-off double-bounce within 350ms so 1 stride counts as 1 step', () => {
    const engine = new StepCounterEngine();
    engine.startCounting();
    const ts0 = 200000;
    // Simulate 1 heel-strike (+2.0) + positive secondary rebound (+0.9) at 240ms + swing trough (-1.2)
    for (let i = 0; i <= 40; i += 1) {
      const tMs = i * 20; // 50Hz over 800ms
      let dyn = 0;
      if (tMs >= 40 && tMs <= 140) dyn = 2.0; // primary heel strike
      else if (tMs >= 160 && tMs <= 220) dyn = 0.05; // shallow dip (still positive)
      else if (tMs >= 240 && tMs <= 340) dyn = 0.9; // secondary rebound
      else if (tMs >= 420 && tMs <= 620) dyn = -1.2; // true negative swing trough
      engine.processAcceleration(0, 0, 9.81 + dyn, ts0 + tMs);
    }
    expect(engine.steps).toBe(1);
  });
});
