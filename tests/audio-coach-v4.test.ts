import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { WORKOUT_EVENTS } from '@/engines/audio-patterns';
import {
  VoicePackPlayer,
  buildDistanceMetersClipIds,
  buildDurationClipIds,
  buildEventClipIds,
  buildNumberClipIds,
  findAudioTrimBounds,
} from '@/engines/audio-voice-pack';
import { normalizeMetronomeConfig, suggestCadenceSpmForPace } from '@/engines/cadence-metronome';
import {
  GoalCoachTracker,
  PaceGuardrailTracker,
  calibratePaceZonesFrom5k,
  computeEstimatedFinishSec,
  computeStrategyTargetPaceForKm,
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
    expect(buildNumberClipIds(75)).toEqual(['num_70', 'num_5']);
    expect(buildNumberClipIds(400)).toEqual(['num_400']);
    expect(buildDurationClipIds(330)).toEqual(['num_5', 'u_min_pl', 'num_30', 'u_sec_pl']);
    expect(buildDurationClipIds(6300)).toEqual(['num_1', 'u_hour', 'num_40', 'num_5', 'u_min_pl']);
    expect(buildDurationClipIds(7200)).toEqual(['num_2', 'u_hour_pl']);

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

    // P0 regression: distances 60..999m not in exact hundreds must not be capped at "59 meters"
    expect(buildDistanceMetersClipIds(300)).toEqual(['num_0', 'u_point', 'num_3', 'u_km_pl']);
    expect(buildDistanceMetersClipIds(750)).toEqual(['num_0', 'u_point', 'num_8', 'u_km_pl']);

    // P0 regression: Virtual Pacer 60..99m uses exact neural clips and >=100m never says "ev_on_pace"
    expect(
      buildEventClipIds(WORKOUT_EVENTS.PACER_UPDATE, {
        pacerStatus: 'ahead',
        pacerDeltaMeters: 75,
      })
    ).toEqual(['num_70', 'num_5', 'ev_ahead']);
    expect(
      buildEventClipIds(WORKOUT_EVENTS.PACER_UPDATE, {
        pacerStatus: 'ahead',
        pacerDeltaMeters: 120,
      })
    ).toEqual(['num_100', 'ev_ahead']);
    expect(
      buildEventClipIds(WORKOUT_EVENTS.PACER_UPDATE, {
        pacerStatus: 'behind',
        pacerDeltaMeters: 260,
      })
    ).toEqual(['num_200', 'ev_behind']);
    expect(
      buildEventClipIds(WORKOUT_EVENTS.PACER_UPDATE, {
        pacerStatus: 'behind',
        pacerDeltaMeters: 1200,
      })
    ).toEqual(['num_1', 'u_point', 'num_2', 'u_km_pl', 'ev_behind']);
    expect(
      buildEventClipIds(WORKOUT_EVENTS.COOLDOWN_HALFWAY, { remainingSec: 60 })
    ).toEqual(['ev_cooldown', 'num_1', 'u_min']);
  });

  it('verifies all generated ID and EN female neural MP3 clips exist on disk', () => {
    const manifestPath = path.resolve(process.cwd(), 'public/audio/manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as Record<
      string,
      { voice: string; clips: string[] }
    >;

    expect(manifest.id.voice).toBe('ElevenLabs - Muti (Auje46s0VmMxkOteNHET)');
    expect(manifest.en.voice).toBe('ElevenLabs - Sarah (EXAVITQu4vr4xnSDxMaL)');

    const sampleEvents = [
      buildEventClipIds(WORKOUT_EVENTS.WORKOUT_STARTED, { activityMode: 'run' }),
      buildEventClipIds(WORKOUT_EVENTS.KILOMETER_COMPLETED, {
        lapNumber: 5,
        splitPaceSecPerKm: 335,
        splitDeltaSec: 6,
        etaFinishSec: 6300, // 1h 45m HM ETA
      }),
      buildNumberClipIds(60),
      buildNumberClipIds(70),
      buildNumberClipIds(80),
      buildNumberClipIds(90),
      buildDurationClipIds(7200),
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

  it('reports honest offline voice pack cache status and downloads missing clips', async () => {
    const store = new Map<string, unknown>();
    const origFetch = globalThis.fetch;
    const origCaches = (globalThis as unknown as { caches?: unknown }).caches;

    (globalThis as unknown as { caches?: unknown }).caches = {
      match: async (url: string) => store.get(url) ?? undefined,
      open: async () => ({
        match: async (url: string) => store.get(url) ?? undefined,
        put: async (url: string, res: unknown) => {
          store.set(url, res);
        },
      }),
    };
    globalThis.fetch = (async (url: string) => {
      if (url === '/audio/manifest.json') {
        return {
          ok: true,
          json: async () => ({ id: { clips: ['ev_start', 'ev_paused', 'ev_resumed'] } }),
        };
      }
      return {
        ok: true,
        type: 'basic',
        clone: () => ({ ok: true }),
      };
    }) as unknown as typeof fetch;

    try {
      const player = new VoicePackPlayer();
      const before = await player.getOfflinePackStatus('id');
      expect(before).toEqual({
        lang: 'id',
        cachedCount: 0,
        totalCount: 3,
        ready: false,
        supported: true,
      });

      const progressCalls: Array<[number, number]> = [];
      const downloaded = await player.downloadOfflinePack('id', (done, total) => {
        progressCalls.push([done, total]);
      });
      expect(downloaded.ready).toBe(true);
      expect(downloaded.cachedCount).toBe(3);
      expect(progressCalls[progressCalls.length - 1]).toEqual([3, 3]);

      const after = await player.getOfflinePackStatus('id');
      expect(after.ready).toBe(true);
      expect(after.cachedCount).toBe(3);
    } finally {
      globalThis.fetch = origFetch;
      if (origCaches === undefined) {
        delete (globalThis as unknown as { caches?: unknown }).caches;
      } else {
        (globalThis as unknown as { caches?: unknown }).caches = origCaches;
      }
    }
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
    expect(suggestCadenceSpmForPace(480)).toBe(160);
    expect(suggestCadenceSpmForPace(360)).toBe(172);
    expect(suggestCadenceSpmForPace(300)).toBe(178);
    expect(suggestCadenceSpmForPace(240)).toBe(184);
    expect(suggestCadenceSpmForPace(120)).toBe(196);
    expect(suggestCadenceSpmForPace(700)).toBe(150);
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
    // Back on pace: resets, then after 8s sustained recovery emits positive 'on_pace' reinforcement once
    expect(tracker.evaluate(cfg, 100_000, 390)).toEqual({ zone: 'on_pace', alert: null });
    expect(tracker.evaluate(cfg, 108_000, 390)).toEqual({ zone: 'on_pace', alert: 'on_pace' });
    expect(tracker.evaluate(cfg, 116_000, 390)).toEqual({ zone: 'on_pace', alert: null });

    // Beginner suppressSlow option suppresses too_slow without polluting alert cooldown
    const beg = new PaceGuardrailTracker();
    expect(beg.evaluate(cfg, 35_000, 460, { suppressSlow: true })).toEqual({ zone: 'too_slow', alert: null });
    expect(beg.evaluate(cfg, 50_000, 460, { suppressSlow: true })).toEqual({ zone: 'too_slow', alert: null });

    // P1-2: Anti-nagging backoff — after 2 consecutive too_slow alerts, cooldown widens to 3 min (180s)
    expect(tracker.evaluate(cfg, 110_000, 460)).toEqual({ zone: 'too_slow', alert: null });
    expect(tracker.evaluate(cfg, 150_000, 460)).toEqual({ zone: 'too_slow', alert: 'too_slow' }); // #1
    expect(tracker.evaluate(cfg, 196_000, 460)).toEqual({ zone: 'too_slow', alert: 'too_slow' }); // #2 (46s later)
    // 50s after #2 -> still suppressed because fatigue cooldown is 180s
    expect(tracker.evaluate(cfg, 246_000, 460)).toEqual({ zone: 'too_slow', alert: null });
    // 185s after #2 -> fires again gently
    expect(tracker.evaluate(cfg, 381_000, 460)).toEqual({ zone: 'too_slow', alert: 'too_slow' });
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

    // 50m approaching cue fires once when <= 50m remain
    const approach = engine.update(84_000, 360, 240);
    expect(approach.phaseChanged).toBe(false);
    expect(approach.cues).toEqual([{ type: 'DISTANCE_APPROACHING', remainingMeters: 50 }]);
    const approachRepeat = engine.update(88_000, 380, 240);
    expect(approachRepeat.cues).toEqual([]);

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

  it('calibrates personal pace zones from 5K time and computes Negative Split KM targets', () => {
    // 30:00 5K (6:00/km) -> Easy ~7:10-8:00/km, Steady ~6:30-7:00/km, Tempo ~6:05-6:25/km
    const zones = calibratePaceZonesFrom5k(1800);
    expect(zones.fiveKPaceSecPerKm).toBe(360);
    expect(zones.easy.minPaceSecPerKm).toBe(430);
    expect(zones.easy.maxPaceSecPerKm).toBe(480);
    expect(zones.steady.minPaceSecPerKm).toBeLessThan(zones.easy.minPaceSecPerKm);
    expect(zones.tempo.minPaceSecPerKm).toBeLessThan(zones.steady.minPaceSecPerKm);

    // 5K in 25:00 (avg 300s/km): Negative Split starts +3% slower (309s) and finishes -3% faster (291s)
    const km1 = computeStrategyTargetPaceForKm(5, 25, 1, 'negative_split');
    const km3 = computeStrategyTargetPaceForKm(5, 25, 3, 'negative_split');
    const km5 = computeStrategyTargetPaceForKm(5, 25, 5, 'negative_split');
    expect(km1).toBe(309);
    expect(km3).toBe(300);
    expect(km5).toBe(291);
    expect(computeStrategyTargetPaceForKm(5, 25, 1, 'even')).toBe(300);
  });
});
