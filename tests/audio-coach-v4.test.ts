import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { WORKOUT_EVENTS } from '@/engines/audio-patterns';
import {
  buildDurationClipIds,
  buildEventClipIds,
  buildNumberClipIds,
  findAudioTrimBounds,
} from '@/engines/audio-voice-pack';
import { normalizeMetronomeConfig } from '@/engines/cadence-metronome';
import {
  GoalCoachTracker,
  PaceGuardrailTracker,
  computeEstimatedFinishSec,
  normalizePaceGuardrailConfig,
  normalizeWorkoutGoalConfig,
} from '@/engines/sportwatch-coach';
import {
  INTERVAL_WORKOUT_PRESETS,
  StructuredWorkoutEngine,
  normalizeIntervalConfig,
} from '@/engines/structured-guide';

describe('Audio Coach V4 Voice Pack', () => {
  it('concatenates numbers, durations, and smart KM splits into valid clip IDs', () => {
    expect(buildNumberClipIds(0)).toEqual(['num_0']);
    expect(buildNumberClipIds(15)).toEqual(['num_15']);
    expect(buildNumberClipIds(24)).toEqual(['num_20', 'num_4']);
    expect(buildNumberClipIds(400)).toEqual(['num_400']);
    expect(buildDurationClipIds(330)).toEqual(['num_5', 'u_min_pl', 'num_30', 'u_sec_pl']);

    const kmClips = buildEventClipIds(WORKOUT_EVENTS.KILOMETER_COMPLETED, {
      lapNumber: 3,
      splitPaceSecPerKm: 324,
      splitDeltaSec: -8,
      etaFinishSec: 1620,
    });
    expect(kmClips).toContain('u_km');
    expect(kmClips).toContain('num_3');
    expect(kmClips).toContain('ev_km_done');
    expect(kmClips).toContain('ev_faster');
    expect(kmClips).toContain('ev_eta');

    const distWorkClips = buildEventClipIds(WORKOUT_EVENTS.PHASE_WORK, {
      round: 2,
      distanceTargetMeters: 400,
    });
    expect(distWorkClips).toEqual(['ev_round', 'num_2', 'ev_work', 'num_400', 'u_m']);
  });

  it('verifies all generated ID and EN female neural MP3 clips exist on disk', () => {
    const manifestPath = path.resolve(process.cwd(), 'public/audio/manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as Record<
      string,
      { voice: string; clips: string[] }
    >;

    expect(manifest.id.voice).toBe('id-ID-GadisNeural');
    expect(manifest.en.voice).toBe('en-US-AvaNeural');

    const sampleEvents = [
      buildEventClipIds(WORKOUT_EVENTS.WORKOUT_STARTED, { activityMode: 'run' }),
      buildEventClipIds(WORKOUT_EVENTS.KILOMETER_COMPLETED, {
        lapNumber: 5,
        splitPaceSecPerKm: 335,
        splitDeltaSec: 6,
        etaFinishSec: 1680,
      }),
      buildEventClipIds(WORKOUT_EVENTS.PACE_GUARDRAIL_FAST),
      buildEventClipIds(WORKOUT_EVENTS.PACE_GUARDRAIL_SLOW),
      buildEventClipIds(WORKOUT_EVENTS.HALFWAY_TURNAROUND),
      buildEventClipIds(WORKOUT_EVENTS.FINAL_KICK),
      buildEventClipIds(WORKOUT_EVENTS.GOAL_COMPLETED),
      buildEventClipIds(WORKOUT_EVENTS.PHASE_WORK, { round: 4, distanceTargetMeters: 800 }),
      buildEventClipIds(WORKOUT_EVENTS.WORKOUT_FINISHED, {
        distanceMeters: 5200,
        averagePaceSecPerKm: 330,
      }),
    ].flat();

    for (const lang of ['id', 'en'] as const) {
      const clipSet = new Set(manifest[lang].clips);
      for (const id of sampleEvents) {
        expect(clipSet.has(id)).toBe(true);
        const mp3Path = path.resolve(process.cwd(), `public/audio/${lang}/${id}.mp3`);
        expect(fs.existsSync(mp3Path)).toBe(true);
      }
    }
  });

  it('trims leading and trailing silence cleanly from PCM samples', () => {
    const sampleRate = 1000;
    const samples = new Float32Array(1000); // 1.0s
    for (let i = 200; i <= 700; i += 1) samples[i] = 0.5;
    const trim = findAudioTrimBounds(samples, sampleRate, 0.02);
    expect(trim.startSec).toBeCloseTo(0.188, 2);
    expect(trim.durationSec).toBeCloseTo(0.524, 2);
  });
});

describe('Sportwatch Coach: Pace Guardrail, Metronome, Goal Halfway/ETA & Distance Intervals', () => {
  it('normalizes metronome & pace guardrail configs safely', () => {
    expect(normalizeMetronomeConfig({ enabled: true, spm: 250, mode: 'continuous' })).toEqual({
      enabled: true,
      spm: 210,
      mode: 'continuous',
      checkDurationSec: 20,
    });
    // Swaps inverted min/max cleanly
    expect(
      normalizePaceGuardrailConfig({ enabled: true, minPaceSecPerKm: 440, maxPaceSecPerKm: 360 })
    ).toEqual({
      enabled: true,
      minPaceSecPerKm: 360,
      maxPaceSecPerKm: 440,
    });
  });

  it('alerts only after warmup grace + sustained deviation and respects anti-spam cooldown', () => {
    const tracker = new PaceGuardrailTracker();
    const cfg = normalizePaceGuardrailConfig({
      enabled: true,
      minPaceSecPerKm: 360,
      maxPaceSecPerKm: 420,
    });

    // Warmup grace (< 30s): detects zone, no alert
    expect(tracker.evaluate(cfg, 20_000, 320)).toEqual({ zone: 'too_fast', alert: null });
    // Start deviation at 35s: no alert yet
    expect(tracker.evaluate(cfg, 35_000, 320)).toEqual({ zone: 'too_fast', alert: null });
    // Sustained 12s (47s): fires too_fast alert
    expect(tracker.evaluate(cfg, 47_000, 320)).toEqual({ zone: 'too_fast', alert: 'too_fast' });
    // Inside 45s cooldown (65s): suppressed
    expect(tracker.evaluate(cfg, 65_000, 320)).toEqual({ zone: 'too_fast', alert: null });
    // After 45s cooldown (95s): fires again
    expect(tracker.evaluate(cfg, 95_000, 320)).toEqual({ zone: 'too_fast', alert: 'too_fast' });
    // Back on pace: resets
    expect(tracker.evaluate(cfg, 100_000, 390)).toEqual({ zone: 'on_pace', alert: null });
  });

  it('tracks distance goal halfway turnaround, live finish ETA, final 200m kick, and completion', () => {
    const tracker = new GoalCoachTracker();
    const cfg = normalizeWorkoutGoalConfig({
      type: 'distance',
      targetDistanceKm: 5,
      halfwayAlert: true,
    });

    // 1 km in 5:00 -> ETA for 5K should be ~25:00 (1500s)
    const eta = computeEstimatedFinishSec(5000, 1000, 300_000, 300, 300);
    expect(eta).toBe(1500);

    // 2.5 km -> Halfway turnaround
    const half = tracker.evaluate(cfg, 750_000, 2500, 300, 300);
    expect(half.cues).toEqual(['HALFWAY_TURNAROUND']);
    expect(half.snapshot?.estimatedFinishSec).toBe(1500);

    // 4.82 km (180m remaining) -> Final 200m kick
    const kick = tracker.evaluate(cfg, 1_446_000, 4820, 300, 300);
    expect(kick.cues).toEqual(['FINAL_KICK']);

    // 5.01 km -> Goal completed
    const done = tracker.evaluate(cfg, 1_503_000, 5010, 300, 300);
    expect(done.cues).toEqual(['GOAL_COMPLETED']);
    expect(done.snapshot?.goalReached).toBe(true);
  });

  it('executes distance-based intervals (400m fast / 200m recovery) accurately', () => {
    const engine = new StructuredWorkoutEngine();
    const cfg = normalizeIntervalConfig({
      ...INTERVAL_WORKOUT_PRESETS['400m_200m_8'],
      warmupDurationSec: 0,
      cooldownDurationSec: 0,
      targetRounds: 2,
    });
    expect(cfg.unit).toBe('distance');
    expect(cfg.workDistanceMeters).toBe(400);

    engine.configureInterval(cfg);
    const first = engine.start(0, 0);
    expect(first?.distanceTargetMeters).toBe(400);

    // Mid-work (250m)
    const mid = engine.getSnapshot(50_000, 240, 250);
    expect(mid?.isDistanceBased).toBe(true);
    expect(mid?.remainingDistanceMeters).toBe(150);
    expect(mid?.progressPct).toBeCloseTo(62.5, 1);

    // Hit 400m -> switches to 200m recovery
    const sw = engine.update(96_000, 405, 240);
    expect(sw.phaseChanged).toBe(true);
    expect(sw.cues).toEqual([
      {
        type: 'PHASE_SWITCH',
        phase: 'recovery',
        round: 1,
        durationSec: 0,
        distanceTargetMeters: 200,
      },
    ]);
    expect(engine.splits).toHaveLength(1);
    expect(engine.splits[0].distanceMeters).toBe(400);
  });
});
