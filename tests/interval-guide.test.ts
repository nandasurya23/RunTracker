import { describe, expect, it } from 'vitest';
import {
  BEGINNER_5K_LADDER,
  DEFAULT_RUN_WALK_CONFIG,
  INTERVAL_PHASES,
  IntervalGuideEngine,
  RUN_WALK_PRESETS,
  computePhaseSummaryFromSplits,
  computeRunWalkProgression,
  formatDurationCompact,
  formatDurationSpeech,
  normalizeRunWalkConfig,
} from '@/engines/interval-guide';

describe('interval-guide presets and formatting helpers', () => {
  it('exposes presets and normalizes configs with bounds clamping', () => {
    expect(RUN_WALK_PRESETS['1_1']).toEqual({
      id: '1_1',
      label: '1m / 1m',
      runDurationSec: 60,
      walkDurationSec: 60,
    });
    expect(RUN_WALK_PRESETS['3_1'].runDurationSec).toBe(180);

    const matched = normalizeRunWalkConfig({ runDurationSec: 120, walkDurationSec: 60 });
    expect(matched.presetId).toBe('2_1');

    const custom = normalizeRunWalkConfig({
      runDurationSec: 5, // clamped to 15
      walkDurationSec: 45,
      cooldownDurationSec: 2500, // clamped to 1800
      targetRounds: 99, // clamped to 50
      startWith: 'walk',
    });
    expect(custom).toEqual({
      presetId: 'custom',
      runDurationSec: 15,
      walkDurationSec: 45,
      cooldownDurationSec: 1800,
      targetRounds: 50,
      startWith: 'walk',
    });

    expect(formatDurationSpeech(1)).toBe('1 second');
    expect(formatDurationSpeech(65)).toBe('1 minute and 5 seconds');
    expect(formatDurationSpeech(120)).toBe('2 minutes');
    expect(formatDurationCompact(0)).toBe('Off');
    expect(formatDurationCompact(45)).toBe('45s');
    expect(formatDurationCompact(120)).toBe('2m');
    expect(formatDurationCompact(95)).toBe('1m 35s');
  });
});

describe('IntervalGuideEngine state machine', () => {
  it('progresses RUN -> WALK -> COOLDOWN -> COMPLETE driven strictly by movingTimeMs with countdown & halfway cues', () => {
    const engine = new IntervalGuideEngine({
      runDurationSec: 60,
      walkDurationSec: 30,
      cooldownDurationSec: 120,
      targetRounds: 1,
      startWith: 'run',
    });

    const startInfo = engine.start(0, 0);
    expect(startInfo).toEqual({ phase: INTERVAL_PHASES.RUN, round: 1, durationSec: 60 });

    // Countdown 3-2-1 near end of RUN phase (60,000ms)
    expect(engine.update(57000, 170).cues).toEqual([{ type: 'COUNTDOWN_TICK', step: 3 }]);
    expect(engine.update(58000, 173).cues).toEqual([{ type: 'COUNTDOWN_TICK', step: 2 }]);
    expect(engine.update(59200, 177).cues).toEqual([{ type: 'COUNTDOWN_TICK', step: 1 }]);
    // Duplicate tick in same window is suppressed
    expect(engine.update(59500, 178).cues).toEqual([]);

    // Transition RUN -> WALK at 60,000ms
    const toWalk = engine.update(60000, 180);
    expect(toWalk.phaseChanged).toBe(true);
    expect(toWalk.cues).toEqual([
      { type: 'PHASE_SWITCH', phase: INTERVAL_PHASES.WALK, round: 1, durationSec: 30 },
    ]);
    expect(engine.getSnapshot(60000).phase).toBe(INTERVAL_PHASES.WALK);

    // Transition WALK -> COOLDOWN at 90,000ms
    const toCooldown = engine.update(90000, 225);
    expect(toCooldown.phaseChanged).toBe(true);
    expect(toCooldown.cues).toEqual([
      { type: 'PHASE_SWITCH', phase: INTERVAL_PHASES.COOLDOWN, round: 1, durationSec: 120 },
    ]);
    expect(engine.getSnapshot(90000).phase).toBe(INTERVAL_PHASES.COOLDOWN);

    // Halfway cooldown cue at 90,000 + 60,000 = 150,000ms
    const halfway = engine.update(150000, 300);
    expect(halfway.cues).toEqual([{ type: 'COOLDOWN_HALFWAY', remainingSec: 60 }]);

    // Transition COOLDOWN -> COMPLETE at 210,000ms
    const toComplete = engine.update(210000, 375);
    expect(toComplete.phaseChanged).toBe(true);
    expect(toComplete.cues).toEqual([{ type: 'COOLDOWN_COMPLETE' }]);

    const snap = engine.getSnapshot(210000);
    expect(snap.active).toBe(false);
    expect(snap.phase).toBe(INTERVAL_PHASES.COMPLETE);
    expect(snap.intervalSplits).toHaveLength(3);
    expect(snap.phaseSummary.run.distanceMeters).toBeCloseTo(180, 5);
    expect(snap.phaseSummary.walk.distanceMeters).toBeCloseTo(45, 5);
    expect(snap.phaseSummary.cooldown.distanceMeters).toBeCloseTo(150, 5);
  });

  it('supports manual triggerCooldownNow in open rounds', () => {
    const engine = new IntervalGuideEngine({
      ...DEFAULT_RUN_WALK_CONFIG,
      runDurationSec: 60,
      walkDurationSec: 60,
      cooldownDurationSec: 90,
      targetRounds: 0,
    });

    engine.start(0, 0);
    engine.update(35000, 105);

    expect(engine.getSnapshot(35000).canTriggerCooldown).toBe(true);
    const triggered = engine.triggerCooldownNow(35000, 105);
    expect(triggered.ok).toBe(true);
    expect(triggered.cue).toEqual({
      type: 'PHASE_SWITCH',
      phase: INTERVAL_PHASES.COOLDOWN,
      round: 1,
      durationSec: 90,
    });
    expect(engine.getSnapshot(35000).phase).toBe(INTERVAL_PHASES.COOLDOWN);
    expect(engine.getSnapshot(35000).canTriggerCooldown).toBe(false);

    // Cannot trigger cooldown again while already in cooldown
    expect(engine.triggerCooldownNow(40000, 110)).toEqual({ ok: false, cue: null });
  });

  it('serializes and restores state deterministically', () => {
    const engine = new IntervalGuideEngine({
      runDurationSec: 60,
      walkDurationSec: 60,
      cooldownDurationSec: 120,
      targetRounds: 2,
    });

    engine.start(0, 0);
    engine.update(60000, 200); // closes RUN 1, enters WALK 1
    engine.update(90000, 250); // mid WALK 1

    const saved = engine.serialize();

    const restored = new IntervalGuideEngine();
    restored.restore(saved);

    expect(restored.serialize()).toEqual(saved);
    const snap = restored.getSnapshot(90000);
    expect(snap.active).toBe(true);
    expect(snap.phase).toBe(INTERVAL_PHASES.WALK);
    expect(snap.round).toBe(1);
    expect(snap.remainingMs).toBe(30000);
    expect(snap.intervalSplits).toHaveLength(1);
  });

  it('finalizes active phase split and computes accurate phaseSummary', () => {
    const engine = new IntervalGuideEngine({
      runDurationSec: 60,
      walkDurationSec: 60,
      cooldownDurationSec: 120,
      targetRounds: 0,
    });

    engine.start(0, 0);
    engine.update(60000, 200); // RUN 1: 60s, 200m => 300 s/km
    const result = engine.finalize(90000, 250); // WALK 1 partial: 30s, 50m => 600 s/km

    expect(engine.active).toBe(false);
    expect(result.intervalSplits).toHaveLength(2);
    expect(result.phaseSummary.run.durationMs).toBe(60000);
    expect(result.phaseSummary.run.distanceMeters).toBe(200);
    expect(result.phaseSummary.run.paceSecPerKm).toBeCloseTo(300, 5);
    expect(result.phaseSummary.run.count).toBe(1);

    expect(result.phaseSummary.walk.durationMs).toBe(30000);
    expect(result.phaseSummary.walk.distanceMeters).toBe(50);
    expect(result.phaseSummary.walk.paceSecPerKm).toBeCloseTo(600, 5);
    expect(result.phaseSummary.walk.count).toBe(1);

    expect(result.phaseSummary.cooldown.count).toBe(0);
    expect(result.phaseSummary.cooldown.paceSecPerKm).toBeNull();

    // Direct helper check
    const recomputed = computePhaseSummaryFromSplits(result.intervalSplits);
    expect(recomputed).toEqual(result.phaseSummary);
  });

  it('tracks beginner 0-to-5K Run-Walk progression ladder every 3 comfortable sessions', () => {
    expect(BEGINNER_5K_LADDER).toHaveLength(8);
    expect(computeRunWalkProgression([]).recommendedStage.stage).toBe(1);

    const sessions = [
      { activityMode: 'run_walk', movingTimeMs: 900_000, effortRating: 'easy' },
      { activityMode: 'run_walk', movingTimeMs: 900_000, effortRating: 'moderate' },
      { activityMode: 'run_walk', movingTimeMs: 900_000, effortRating: 'hard' }, // excluded
      { activityMode: 'run_walk', movingTimeMs: 300_000, effortRating: 'easy' }, // < 10 min, excluded
      { activityMode: 'run_walk', movingTimeMs: 900_000, effortRating: 'easy' },
    ];
    const prog = computeRunWalkProgression(sessions);
    expect(prog.completedSessions).toBe(3);
    expect(prog.recommendedStage.stage).toBe(2);
    expect(prog.recommendedStage.runDurationSec).toBe(120);

    // Detraining safety: sessions from 20 days ago (> 14d gap) ease back 1 stage safely
    const now = new Date('2026-12-14T10:00:00Z').getTime();
    const dayMs = 24 * 60 * 60 * 1000;
    const oldSessions = [
      { activityMode: 'run_walk', startedAtMs: now - 22 * dayMs, movingTimeMs: 1200_000, effortRating: 'easy' },
      { activityMode: 'run_walk', startedAtMs: now - 20 * dayMs, movingTimeMs: 1200_000, effortRating: 'easy' },
      { activityMode: 'run_walk', startedAtMs: now - 18 * dayMs, movingTimeMs: 1200_000, effortRating: 'easy' },
    ];
    expect(computeRunWalkProgression(oldSessions, now).recommendedStage.stage).toBe(1);

    // Pain safety: recent pain flag holds progression in current stage
    const painSessions = [
      { activityMode: 'run_walk', startedAtMs: now - 4 * dayMs, movingTimeMs: 1200_000, effortRating: 'easy' },
      { activityMode: 'run_walk', startedAtMs: now - 2 * dayMs, movingTimeMs: 1200_000, effortRating: 'easy', bodyFeel: 'pain' },
    ];
    const painProg = computeRunWalkProgression(painSessions, now);
    expect(painProg.recommendedStage.stage).toBe(1);
    expect(painProg.sessionsInCurrentStage).toBe(0);

    // 21 comfortable sessions at 3x/week over 49 days must reach Stage 8 (25min Continuous graduation)
    const sevenWeekSessions = Array.from({ length: 21 }, (_, i) => ({
      activityMode: 'run_walk',
      startedAtMs: now - (49 - Math.floor(i * 2.2)) * dayMs,
      movingTimeMs: 2100_000,
      effortRating: 'easy',
    }));
    expect(computeRunWalkProgression(sevenWeekSessions, now).recommendedStage.stage).toBe(8);
  });
});
