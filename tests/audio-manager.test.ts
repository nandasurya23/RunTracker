import { describe, expect, it } from 'vitest';
import {
  AudioHapticManager,
  WORKOUT_EVENTS,
  buildSpeechText,
  selectBestEnglishVoice,
} from '@/engines/audio-manager';
import { buildVisualNotice } from '@/engines/audio-cues';
import { ACTIVITY_MODES } from '@/engines/interval-guide';

describe('audio-manager', () => {
  it('builds concise English speech strings for all workout events', () => {
    expect(
      buildSpeechText(WORKOUT_EVENTS.WORKOUT_STARTED, {
        activityMode: ACTIVITY_MODES.RUN_WALK,
        initialPhase: 'run',
        durationSec: 60,
      })
    ).toBe('Workout started. Run, 1 minute.');

    expect(
      buildSpeechText(WORKOUT_EVENTS.WORKOUT_STARTED, {
        activityMode: ACTIVITY_MODES.RUN_WALK,
        initialPhase: 'walk',
        durationSec: 60,
      })
    ).toBe('Workout started. Walk, 1 minute.');

    expect(
      buildSpeechText(WORKOUT_EVENTS.WORKOUT_STARTED, { activityMode: ACTIVITY_MODES.WALK })
    ).toBe('Walk started.');

    expect(
      buildSpeechText(WORKOUT_EVENTS.WORKOUT_STARTED, { activityMode: ACTIVITY_MODES.RUN })
    ).toBe('Workout started.');

    expect(buildSpeechText(WORKOUT_EVENTS.PHASE_RUN, { round: 2, durationSec: 60 })).toBe(
      'Round 2. Run, 1 minute.'
    );
    expect(buildSpeechText(WORKOUT_EVENTS.PHASE_WALK, { round: 2, durationSec: 60 })).toBe(
      'Time to walk, 1 minute. Relax.'
    );
    expect(buildSpeechText(WORKOUT_EVENTS.PHASE_COOLDOWN, { durationSec: 120 })).toBe(
      'Cool down, 2 minutes. Walk slow and relax.'
    );
    expect(buildSpeechText(WORKOUT_EVENTS.COOLDOWN_HALFWAY, { remainingSec: 60 })).toBe(
      '1 minute left. Keep walking slow.'
    );
    expect(buildSpeechText(WORKOUT_EVENTS.COOLDOWN_COMPLETE)).toBe(
      'Cool down complete. Great work! Hold finish to save.'
    );
    expect(buildSpeechText(WORKOUT_EVENTS.GUIDE_COMPLETE)).toBe(
      'All rounds complete. Great work! Hold finish to save.'
    );
    expect(buildSpeechText(WORKOUT_EVENTS.BREATH_CHECK)).toBe(
      'Breath check. Can you talk easy? Slow down if it feels hard.'
    );
    expect(
      buildSpeechText(WORKOUT_EVENTS.KILOMETER_COMPLETED, {
        lapNumber: 3,
        splitPaceSecPerKm: 330,
      })
    ).toBe('Kilometer 3 completed. Pace, 5 minutes 30 seconds per kilometer.');
    expect(buildSpeechText(WORKOUT_EVENTS.WORKOUT_PAUSED)).toBe('Workout paused.');
    expect(buildSpeechText(WORKOUT_EVENTS.WORKOUT_RESUMED)).toBe('Workout resumed.');
    expect(
      buildSpeechText(WORKOUT_EVENTS.WORKOUT_FINISHED, {
        distanceMeters: 5200,
        averagePaceSecPerKm: 360,
      })
    ).toBe(
      'Workout finished. Total distance, 5.20 kilometers. Average pace, 6 minutes per kilometer.'
    );

    // V2/V3 structured workout, pacer, lap, and hydration speech cues
    expect(buildSpeechText(WORKOUT_EVENTS.PHASE_WARMUP, { durationSec: 180 })).toBe(
      'Warm up, 3 minutes. Easy pace.'
    );
    expect(buildSpeechText(WORKOUT_EVENTS.PHASE_WORK, { round: 4, durationSec: 60 })).toBe(
      'Interval 4. Controlled fast pace for 1 minute!'
    );
    expect(buildSpeechText(WORKOUT_EVENTS.PHASE_RECOVERY, { round: 4, durationSec: 60 })).toBe(
      'Recovery, 1 minute. Jog easy.'
    );
    expect(buildSpeechText(WORKOUT_EVENTS.PHASE_TEMPO, { durationSec: 1200 })).toBe(
      'Tempo block, 20 minutes. Hold your target pace.'
    );
    expect(buildSpeechText(WORKOUT_EVENTS.TEMPO_PACE_FAST)).toBe(
      'Slightly too fast. Ease back to target pace.'
    );
    expect(buildSpeechText(WORKOUT_EVENTS.TEMPO_PACE_SLOW)).toBe(
      'Slightly behind target pace. Pick it up gently.'
    );
    expect(
      buildSpeechText(WORKOUT_EVENTS.PACER_UPDATE, { pacerStatus: 'ahead', pacerDeltaMeters: 35 })
    ).toBe('Pacer update. 35 meters ahead of target.');
    expect(buildSpeechText(WORKOUT_EVENTS.HYDRATION_REMINDER)).toBe(
      'Hydration reminder. Take a sip of water.'
    );
  });

  it('filters out novelty voices and prefers natural local English voices', () => {
    const selected = selectBestEnglishVoice([
      { name: 'Albert', lang: 'en-US', localService: true },
      { name: 'Samantha', lang: 'en-US', localService: true },
    ]);
    expect(selected?.name).toBe('Samantha');
  });

  it('constructs safely in Node/SSR and exposes English-only capabilities', () => {
    const am = new AudioHapticManager();
    const caps = am.getCapabilities() as unknown as Record<string, unknown>;
    expect('indonesianVoiceAvailable' in caps).toBe(false);
    expect('voiceLanguage' in caps).toBe(false);

    const fb = am.testFeedback();
    expect(fb.visualNotice.title).toBe('Notification Test');
    expect(fb.visualNotice.tone).toBe('warning');
  });

  it('queues coach/pacer/phase/500m cues without interrupting 1 KM split and prioritizes higher tiers (P0-2)', () => {
    const spoken: string[] = [];
    let cancelled = 0;
    let activeUtterance: { onend?: () => void } | null = null;

    class MockUtterance {
      text: string;
      lang = 'en-US';
      rate = 1;
      pitch = 1;
      volume = 1;
      voice: unknown = null;
      onend?: () => void;
      onerror?: () => void;
      constructor(text: string) {
        this.text = text;
      }
    }

    const mockSynth = {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => [{ name: 'Samantha', lang: 'en-US', localService: true }],
      speak: (u: MockUtterance) => {
        mockSynth.speaking = true;
        activeUtterance = u;
        spoken.push(u.text);
      },
      cancel: () => {
        cancelled += 1;
        mockSynth.speaking = false;
        activeUtterance = null;
      },
      resume: () => {},
    };

    const origWindow = globalThis.window;
    (globalThis as unknown as Record<string, unknown>).window = {
      speechSynthesis: mockSynth,
      SpeechSynthesisUtterance: MockUtterance,
      addEventListener: () => {},
      removeEventListener: () => {},
    };

    try {
      const am = new AudioHapticManager();
      am.dispatch(WORKOUT_EVENTS.KILOMETER_COMPLETED, { lapNumber: 1, splitPaceSecPerKm: 330 });
      expect(am.getQueueState().activeEvent).toBe(WORKOUT_EVENTS.KILOMETER_COMPLETED);
      expect(spoken).toHaveLength(1);

      // Pacer, 500m live status (non-interrupt), and Phase Work must queue instead of cutting off KM 1
      am.dispatch(WORKOUT_EVENTS.PACER_UPDATE, { pacerStatus: 'ahead', pacerDeltaMeters: 25 });
      am.announceLiveStatus({ distanceMeters: 1500 }, { interrupt: false });
      am.dispatch(WORKOUT_EVENTS.PHASE_WORK, { round: 2, durationSec: 60 });
      // Duplicate PACER_UPDATE replaces waiting entry instead of stacking
      am.dispatch(WORKOUT_EVENTS.PACER_UPDATE, { pacerStatus: 'ahead', pacerDeltaMeters: 40 });

      expect(cancelled).toBe(0);
      expect(am.getQueueState().activeEvent).toBe(WORKOUT_EVENTS.KILOMETER_COMPLETED);
      // Priority order: PHASE_WORK (3) > LIVE_STATUS (2) > PACER_UPDATE (1)
      expect(am.getQueueState().queuedEvents).toEqual([
        WORKOUT_EVENTS.PHASE_WORK,
        'LIVE_STATUS',
        WORKOUT_EVENTS.PACER_UPDATE,
      ]);

      // WORKOUT_PAUSED interrupts immediately, cancelling speech and clearing queue
      am.dispatch(WORKOUT_EVENTS.WORKOUT_PAUSED);
      expect(cancelled).toBeGreaterThanOrEqual(1);
      expect(am.getQueueState().activeEvent).toBe(WORKOUT_EVENTS.WORKOUT_PAUSED);
      expect(am.getQueueState().queuedEvents).toEqual([]);

      // Turning voice off immediately silences active speech
      am.setPreferences({ voiceEnabled: false });
      expect(am.getQueueState().activeEvent).toBeNull();
      expect(activeUtterance).toBeNull();

      am.destroy();
    } finally {
      if (origWindow === undefined) {
        delete (globalThis as unknown as Record<string, unknown>).window;
      } else {
        (globalThis as unknown as Record<string, unknown>).window = origWindow;
      }
    }
  });

  it('localizes visual banners for Indonesian and English', () => {
    const idKm = buildVisualNotice(
      WORKOUT_EVENTS.KILOMETER_COMPLETED,
      { lapNumber: 1, splitPaceLabel: '05:30' },
      'id'
    );
    expect(idKm?.title).toBe('KM 1 Selesai');
    expect(idKm?.detail).toBe('Pace split 05:30 /km');

    const enKm = buildVisualNotice(
      WORKOUT_EVENTS.KILOMETER_COMPLETED,
      { lapNumber: 1, splitPaceLabel: '05:30' },
      'en'
    );
    expect(enKm?.title).toBe('KM 1 Completed');

    const idPaused = buildVisualNotice(WORKOUT_EVENTS.WORKOUT_PAUSED, {}, 'id');
    expect(idPaused?.title).toBe('Sesi Dijeda');
  });

  it('omits pace numbers when coachStyle is effort_only', () => {
    const spoken: string[] = [];
    class MockUtterance {
      text: string;
      lang = 'en-US';
      rate = 1;
      pitch = 1;
      volume = 1;
      voice: unknown = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(t: string) {
        this.text = t;
      }
    }
    const origWindow = globalThis.window;
    (globalThis as unknown as Record<string, unknown>).window = {
      speechSynthesis: {
        speaking: false,
        pending: false,
        paused: false,
        getVoices: () => [{ name: 'Samantha', lang: 'en-US', localService: true }],
        speak: (u: MockUtterance) => {
          spoken.push(u.text);
          u.onend?.();
        },
        cancel: () => {},
        resume: () => {},
      },
      SpeechSynthesisUtterance: MockUtterance,
      addEventListener: () => {},
      removeEventListener: () => {},
    };

    try {
      const am = new AudioHapticManager();
      am.setPreferences({ coachStyle: 'effort_only', audioEnabled: false, voiceEnabled: true });
      am.dispatch(WORKOUT_EVENTS.KILOMETER_COMPLETED, {
        lapNumber: 2,
        splitPaceSecPerKm: 360,
        splitPaceLabel: '06:00',
      });
      expect(spoken[0]).toContain('Kilometer 2');
      expect(spoken[0]).not.toContain('6 minutes');
      // Effort-Only must also suppress explicit pace alerts
      const guardRes = am.dispatch(WORKOUT_EVENTS.PACE_GUARDRAIL_FAST, {});
      expect(guardRes.audioPlayed).toBe(false);
      expect(guardRes.voiceSpoken).toBe(false);
      expect(guardRes.visualNotice).toBeNull();
      am.destroy();
    } finally {
      if (origWindow === undefined) {
        delete (globalThis as unknown as Record<string, unknown>).window;
      } else {
        (globalThis as unknown as Record<string, unknown>).window = origWindow;
      }
    }
  });

  it('builds Indonesian speech fallback strings when lang is id', () => {
    expect(
      buildSpeechText(
        WORKOUT_EVENTS.KILOMETER_COMPLETED,
        { lapNumber: 1, splitPaceSecPerKm: 330 },
        'id'
      )
    ).toBe('Kilometer 1 selesai. Pace, 5 menit 30 detik per kilometer.');
    expect(buildSpeechText(WORKOUT_EVENTS.WORKOUT_PAUSED, {}, 'id')).toBe('Sesi dijeda.');
  });
});
