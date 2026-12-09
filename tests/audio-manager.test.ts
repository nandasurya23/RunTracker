import { describe, expect, it } from 'vitest';
import {
  AudioHapticManager,
  WORKOUT_EVENTS,
  buildSpeechText,
  selectBestEnglishVoice,
} from '@/engines/audio-manager';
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
});
