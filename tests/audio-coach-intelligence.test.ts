import { describe, expect, it } from 'vitest';
import {
  AudioCoachSessionTracker,
  applyContextToGuardrail,
  computeRaceSplitPlan,
  evaluateLiveSplitTrend,
  getRaceStrategyClipForKm,
} from '@/engines/audio-coach-intelligence';
import { WORKOUT_EVENTS } from '@/engines/audio-patterns';
import { buildEventClipIds } from '@/engines/audio-clip-builder';
import { getVoiceClipUrl } from '@/engines/audio-voice-pack';
import { buildSpeechText } from '@/engines/audio-cues';

describe('audio-coach-intelligence', () => {
  it('fires Co-Pilot time check-in at configured interval with rotating form cues', () => {
    const tracker = new AudioCoachSessionTracker();
    expect(
      tracker.evaluateTick({
        movingTimeMs: 4 * 60_000,
        isTimerOnly: true,
        checkInIntervalMinutes: 5,
        formCuesEnabled: true,
      })
    ).toBeNull();

    const first = tracker.evaluateTick({
      movingTimeMs: 5 * 60_000 + 2000,
      isTimerOnly: true,
      checkInIntervalMinutes: 5,
      formCuesEnabled: true,
    });
    expect(first?.type).toBe('TIME_CHECKIN');
    expect(first?.formCueId).toBe('coach_relax_shoulders');

    // Same bucket must not re-fire
    expect(
      tracker.evaluateTick({
        movingTimeMs: 6 * 60_000,
        isTimerOnly: true,
        checkInIntervalMinutes: 5,
        formCuesEnabled: true,
      })
    ).toBeNull();

    const second = tracker.evaluateTick({
      movingTimeMs: 10 * 60_000 + 1000,
      isTimerOnly: true,
      checkInIntervalMinutes: 5,
      formCuesEnabled: true,
    });
    expect(second?.type).toBe('TIME_CHECKIN');
    expect(second?.formCueId).toBe('coach_talk_test');
  });

  it('fires periodic form cue every 12 minutes in full tracking mode when enabled', () => {
    const tracker = new AudioCoachSessionTracker();
    const res = tracker.evaluateTick({
      movingTimeMs: 12 * 60_000 + 500,
      isTimerOnly: false,
      checkInIntervalMinutes: 10,
      formCuesEnabled: true,
    });
    expect(res?.type).toBe('COACH_FORM_CUE');
    expect(res?.formCueId).toBe('coach_relax_shoulders');
  });

  it('detects live split trends (negative, steady, drift)', () => {
    const mkLap = (lapNumber: number, splitPaceSecPerKm: number) => ({
      lapNumber,
      targetDistanceMeters: lapNumber * 1000,
      lapDistanceMeters: 1000,
      splitDurationMs: splitPaceSecPerKm * 1000,
      splitPaceSecPerKm,
      cumulativeMovingTimeMs: lapNumber * splitPaceSecPerKm * 1000,
      completedAtMs: 1_700_000_000_000 + lapNumber * splitPaceSecPerKm * 1000,
    });

    expect(evaluateLiveSplitTrend([mkLap(1, 360)])).toBeNull();
    expect(evaluateLiveSplitTrend([mkLap(1, 360), mkLap(2, 353)])).toBe('negative');
    expect(evaluateLiveSplitTrend([mkLap(1, 360), mkLap(2, 362)])).toBe('steady');
    expect(evaluateLiveSplitTrend([mkLap(1, 360), mkLap(2, 376)])).toBe('drift');
  });

  it('relaxes pace guardrail slow bound for hot, tired, and uphill contexts', () => {
    const base = { enabled: true, minPaceSecPerKm: 360, maxPaceSecPerKm: 400 };
    expect(applyContextToGuardrail(base, { runContext: 'normal' }).maxPaceSecPerKm).toBe(400);
    expect(applyContextToGuardrail(base, { runContext: 'hot' }).maxPaceSecPerKm).toBe(412);
    expect(applyContextToGuardrail(base, { runContext: 'tired', isUphillActive: true }).maxPaceSecPerKm).toBe(435);
  });

  it('computes balanced negative split race strategy plan & coaching clips', () => {
    const cfg = {
      enabled: true,
      distanceKm: 10,
      targetTimeSec: 3300, // 55:00 = 5:30/km
      strategy: 'negative_split' as const,
    };
    const plan = computeRaceSplitPlan(cfg);
    expect(plan).toHaveLength(10);
    expect(plan[0].targetPaceSecPerKm).toBeGreaterThan(plan[9].targetPaceSecPerKm);
    const totalPlanned = plan.reduce((s, p) => s + p.targetPaceSecPerKm, 0);
    expect(Math.abs(totalPlanned - 3300)).toBeLessThanOrEqual(10);

    expect(getRaceStrategyClipForKm(cfg, 1)).toBe('coach_start_easy');
    expect(getRaceStrategyClipForKm(cfg, 7)).toBe('coach_push_phase');
    expect(getRaceStrategyClipForKm(cfg, 9)).toBe('coach_strong_finish');
  });

  it('resolves unified .mp3 URLs and builds Guided Session Arc + coaching clip sequences', () => {
    expect(getVoiceClipUrl('id', 'coach_relax_shoulders')).toBe('/audio/id/coach_relax_shoulders.mp3');
    expect(getVoiceClipUrl('en', 'arc_milestone_75')).toBe('/audio/en/arc_milestone_75.mp3');
    expect(getVoiceClipUrl('id', 'ev_start')).toBe('/audio/id/ev_start.mp3');

    const startClips = buildEventClipIds(WORKOUT_EVENTS.WORKOUT_STARTED, { activityMode: 'run' });
    expect(startClips).toContain('arc_start_easy');

    const finishClips = buildEventClipIds(WORKOUT_EVENTS.WORKOUT_FINISHED, { distanceMeters: 5000 });
    expect(finishClips).toContain('arc_finish_cooldown');

    expect(buildEventClipIds(WORKOUT_EVENTS.MILESTONE_75)).toEqual(['arc_milestone_75']);

    const checkInClips = buildEventClipIds(WORKOUT_EVENTS.TIME_CHECKIN, {
      elapsedSec: 600,
      formCueId: 'coach_talk_test',
    });
    expect(checkInClips).toEqual(['ev_time_elapsed', 'num_10', 'u_min_pl', 'coach_talk_test']);

    const kmClips = buildEventClipIds(WORKOUT_EVENTS.KILOMETER_COMPLETED, {
      lapNumber: 2,
      splitPaceSecPerKm: 350,
      splitTrend: 'negative',
    });
    expect(kmClips).toContain('coach_split_negative');

    const idSpeech = buildSpeechText(
      WORKOUT_EVENTS.TIME_CHECKIN,
      { elapsedSec: 600, formCueId: 'coach_relax_shoulders' },
      'id'
    );
    expect(idSpeech).toContain('Waktu berjalan');
    expect(idSpeech).toContain('Rilekskan bahu');
  });
});
