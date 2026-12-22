import { WORKOUT_EVENTS, type WorkoutEvent } from './audio-patterns';
import { getAudioCueDurationMs } from './audio-cues';
import type { VoicePackLang } from './audio-voice-pack';

export const SYSTEM_INTERRUPT_EVENTS = new Set<string>([
  WORKOUT_EVENTS.WORKOUT_STARTED,
  WORKOUT_EVENTS.WORKOUT_PAUSED,
  WORKOUT_EVENTS.WORKOUT_RESUMED,
  WORKOUT_EVENTS.WORKOUT_FINISHED,
]);

export const HIGH_PRIORITY_QUEUED_EVENTS = new Set<string>([
  WORKOUT_EVENTS.KILOMETER_COMPLETED,
  WORKOUT_EVENTS.MANUAL_LAP,
  WORKOUT_EVENTS.AUTO_PAUSED,
  WORKOUT_EVENTS.AUTO_RESUMED,
  WORKOUT_EVENTS.PHASE_RUN,
  WORKOUT_EVENTS.PHASE_WALK,
  WORKOUT_EVENTS.PHASE_WARMUP,
  WORKOUT_EVENTS.PHASE_WORK,
  WORKOUT_EVENTS.PHASE_RECOVERY,
  WORKOUT_EVENTS.PHASE_TEMPO,
  WORKOUT_EVENTS.PHASE_COOLDOWN,
  WORKOUT_EVENTS.COOLDOWN_COMPLETE,
  WORKOUT_EVENTS.GUIDE_COMPLETE,
  WORKOUT_EVENTS.GOAL_COMPLETED,
]);

export const MEDIUM_PRIORITY_QUEUED_EVENTS = new Set<string>([
  WORKOUT_EVENTS.HALFWAY_TURNAROUND,
  WORKOUT_EVENTS.MILESTONE_75,
  WORKOUT_EVENTS.FINAL_KICK,
  WORKOUT_EVENTS.COOLDOWN_HALFWAY,
  WORKOUT_EVENTS.TIME_CHECKIN,
  WORKOUT_EVENTS.PHASE_PRE_SWITCH,
  WORKOUT_EVENTS.GPS_SIGNAL_LOST,
  WORKOUT_EVENTS.GPS_SIGNAL_RECOVERED,
  'LIVE_STATUS',
]);

export const PACE_COACHING_EVENTS = new Set<string>([
  WORKOUT_EVENTS.PACE_GUARDRAIL_ON,
  WORKOUT_EVENTS.PACE_GUARDRAIL_FAST,
  WORKOUT_EVENTS.PACE_GUARDRAIL_SLOW,
  WORKOUT_EVENTS.TEMPO_PACE_ON,
  WORKOUT_EVENTS.TEMPO_PACE_FAST,
  WORKOUT_EVENTS.TEMPO_PACE_SLOW,
  WORKOUT_EVENTS.PACER_UPDATE,
]);

export function getCuePriority(eventType: string): number {
  if (SYSTEM_INTERRUPT_EVENTS.has(eventType) || eventType === 'TEST_FEEDBACK') return 4;
  if (HIGH_PRIORITY_QUEUED_EVENTS.has(eventType)) return 3;
  if (MEDIUM_PRIORITY_QUEUED_EVENTS.has(eventType)) return 2;
  return 1;
}

export interface UnifiedAudioCue {
  seq: number;
  eventType: string;
  chimeEvent: WorkoutEvent | string;
  hapticEvent: WorkoutEvent | string | null;
  hapticPulseMs?: number;
  clips: string[];
  text: string;
  priority: number;
  voiceGapBufferMs: number;
}

export interface CueQueuePlaybackAdapter {
  canPlayChime(eventType: WorkoutEvent | string): boolean;
  canSpeakCue(clips: readonly string[], text: string): boolean;
  canVibrateCue(hapticEvent: WorkoutEvent | string | null, hapticPulseMs?: number): boolean;
  playChime(eventType: WorkoutEvent | string): boolean;
  triggerHapticPulse(durationMs: number): boolean;
  triggerVibration(eventType: WorkoutEvent | string): boolean;
  setMetronomeDucked(ducked: boolean): void;
  stopCurrentPlayback(): void;
  playVoicePack(
    lang: VoicePackLang,
    clips: string[],
    delayMs: number,
    onComplete: () => void
  ): Promise<boolean> | null;
  scheduleSpeechFallback(
    delayMs: number,
    isStillValid: () => boolean,
    text: string,
    lang: VoicePackLang,
    onComplete: () => void,
    onFailed?: () => void
  ): void;
  isSpeechSupported(): boolean;
  resolveLang(): VoicePackLang;
  onCueStart?(): void;
  onCueFailure?(eventType: string, priority: number): void;
  onIdle(): void;
}

const MAX_CUE_QUEUE = 5;
const INTER_CUE_GAP_MS = 180;
const SMART_SILENCE_WINDOW_MS = 20_000;

const AMBIENT_DEFERRABLE_EVENTS = new Set<string>([
  WORKOUT_EVENTS.COACH_FORM_CUE,
  WORKOUT_EVENTS.BREATH_CHECK,
  WORKOUT_EVENTS.HILL_EFFORT_CUE,
]);

/**
 * Priority-ordered, non-overlapping cue queue for Chime + Haptic + Voice Pack / TTS.
 * Includes Smart Silence protection so ambient coaching cues never crowd major splits/phases.
 */
export class AudioCueQueue {
  private queue: UnifiedAudioCue[] = [];
  private activeCue: UnifiedAudioCue | null = null;
  private generation = 0;
  private seq = 0;
  private timerId: ReturnType<typeof setTimeout> | null = null;
  private lastMajorCueEndedMs = -Infinity;
  private adapter: CueQueuePlaybackAdapter;

  constructor(adapter: CueQueuePlaybackAdapter) {
    this.adapter = adapter;
  }

  getGeneration(): number {
    return this.generation;
  }

  hasActiveCue(): boolean {
    return this.activeCue !== null;
  }

  hasPendingCues(): boolean {
    return this.queue.length > 0;
  }

  getQueueState(): { activeEvent: string | null; queuedEvents: string[] } {
    return {
      activeEvent: this.activeCue?.eventType ?? null,
      queuedEvents: this.queue.map((c) => c.eventType),
    };
  }

  clear(): void {
    this.generation += 1;
    this.queue = [];
    this.activeCue = null;
    if (this.timerId !== null) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
  }

  finishCurrentGeneration(gen: number): void {
    this.#finishActiveCue(gen);
  }

  enqueue(
    spec: Omit<UnifiedAudioCue, 'seq' | 'priority'>,
    options: { interrupt: boolean; priority?: number }
  ): { audioPlayed: boolean; voiceSpoken: boolean; vibrated: boolean } {
    const audioPlayed = this.adapter.canPlayChime(spec.chimeEvent);
    const voiceSpoken = this.adapter.canSpeakCue(spec.clips, spec.text);
    const vibrated = this.adapter.canVibrateCue(spec.hapticEvent, spec.hapticPulseMs);

    if (!audioPlayed && !voiceSpoken && !vibrated) {
      return { audioPlayed: false, voiceSpoken: false, vibrated: false };
    }

    if (
      !options.interrupt &&
      AMBIENT_DEFERRABLE_EVENTS.has(spec.eventType) &&
      Date.now() - this.lastMajorCueEndedMs < SMART_SILENCE_WINDOW_MS
    ) {
      return { audioPlayed: false, voiceSpoken: false, vibrated: false };
    }

    const cue: UnifiedAudioCue = {
      ...spec,
      seq: (this.seq += 1),
      priority: options.priority ?? getCuePriority(spec.eventType),
    };

    if (options.interrupt) {
      this.adapter.stopCurrentPlayback();
      this.#runCue(cue);
      return { audioPlayed, voiceSpoken, vibrated };
    }

    const existingIdx = this.queue.findIndex((item) => item.eventType === cue.eventType);
    if (existingIdx >= 0) {
      this.queue[existingIdx] = cue;
    } else {
      this.queue.push(cue);
    }

    this.queue.sort((a, b) => (b.priority !== a.priority ? b.priority - a.priority : a.seq - b.seq));
    if (this.queue.length > MAX_CUE_QUEUE) {
      this.queue.length = MAX_CUE_QUEUE;
    }

    if (!this.activeCue && this.timerId === null) {
      this.#pump();
    }
    return { audioPlayed, voiceSpoken, vibrated };
  }

  #finishActiveCue(gen: number): void {
    if (gen !== this.generation) return;
    if (this.activeCue && this.activeCue.priority >= 3) {
      this.lastMajorCueEndedMs = Date.now();
    }
    this.activeCue = null;
    this.adapter.setMetronomeDucked(false);
    if (this.timerId !== null) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
    if (this.queue.length > 0) {
      this.timerId = setTimeout(() => {
        this.timerId = null;
        if (gen !== this.generation) return;
        this.#pump();
      }, INTER_CUE_GAP_MS);
    } else {
      this.adapter.onIdle();
    }
  }

  #pump(): void {
    if (this.activeCue || this.queue.length === 0) return;
    const next = this.queue.shift();
    if (!next) return;
    this.#runCue(next);
  }

  #runCue(cue: UnifiedAudioCue): void {
    const gen = this.generation;
    this.activeCue = cue;
    this.adapter.onCueStart?.();
    this.adapter.setMetronomeDucked(true);

    const chimePlayed = this.adapter.playChime(cue.chimeEvent);
    if (typeof cue.hapticPulseMs === 'number' && cue.hapticPulseMs > 0) {
      this.adapter.triggerHapticPulse(cue.hapticPulseMs);
    } else if (cue.hapticEvent) {
      this.adapter.triggerVibration(cue.hapticEvent);
    }

    const voiceDelayMs = chimePlayed
      ? getAudioCueDurationMs(cue.chimeEvent) + cue.voiceGapBufferMs
      : 0;
    const shouldSpeak = this.adapter.canSpeakCue(cue.clips, cue.text);

    if (!shouldSpeak) {
      if (chimePlayed) {
        const waitMs = Math.max(100, getAudioCueDurationMs(cue.chimeEvent) + 60);
        this.timerId = setTimeout(() => {
          this.timerId = null;
          this.#finishActiveCue(gen);
        }, waitMs);
      } else {
        this.#finishActiveCue(gen);
      }
      return;
    }

    const onVoiceComplete = () => {
      this.#finishActiveCue(gen);
    };
    const isStillValid = () => gen === this.generation;
    const lang = this.adapter.resolveLang();

    const triggerSpeechOrFail = (delay: number) => {
      if (cue.text && this.adapter.isSpeechSupported()) {
        this.adapter.scheduleSpeechFallback(
          delay,
          isStillValid,
          cue.text,
          lang,
          onVoiceComplete,
          () => this.adapter.onCueFailure?.(cue.eventType, cue.priority)
        );
      } else {
        this.adapter.onCueFailure?.(cue.eventType, cue.priority);
        onVoiceComplete();
      }
    };

    if (cue.clips.length > 0) {
      const voiceEarliestAtMs = Date.now() + voiceDelayMs;
      const playPromise = this.adapter.playVoicePack(lang, cue.clips, voiceDelayMs, onVoiceComplete);
      if (playPromise) {
        void playPromise.then((ok) => {
          if (!isStillValid()) return;
          if (!ok) {
            if (cue.priority >= 3) {
              // Retry once after 350ms for critical cues (e.g. 1 KM split) in case AudioContext was mid-resume
              this.timerId = setTimeout(() => {
                this.timerId = null;
                if (!isStillValid()) return;
                const retryPromise = this.adapter.playVoicePack(lang, cue.clips, 0, onVoiceComplete);
                if (retryPromise) {
                  void retryPromise.then((retryOk) => {
                    if (!isStillValid()) return;
                    if (!retryOk) {
                      triggerSpeechOrFail(0);
                    }
                  });
                } else {
                  triggerSpeechOrFail(0);
                }
              }, 350);
              return;
            }
            triggerSpeechOrFail(Math.max(0, voiceEarliestAtMs - Date.now()));
          }
        });
        return;
      }
    }

    if (cue.text && this.adapter.isSpeechSupported()) {
      triggerSpeechOrFail(voiceDelayMs);
      return;
    }

    onVoiceComplete();
  }
}
