import {
  AUDIO_PATTERNS,
  HAPTIC_PATTERNS,
  WORKOUT_EVENTS,
  type AudioNote,
  type DispatchResult,
  type FeedbackCapabilities,
  type FeedbackPreferences,
  type InternalCapabilities,
  type LiveStatusInput,
  type LiveStatusResult,
  type SpeechPayload,
  type SpeechQueueItem,
  type VisualNotice,
  type WindowWithWebkitAudio,
  type WorkoutEvent,
} from './audio-patterns';
import {
  buildLiveStatusSpeech,
  buildSpeechText,
  buildVisualNotice,
  getAudioCueDurationMs,
  playOscillatorNotes,
  selectBestEnglishVoice,
} from './audio-cues';
import {
  VoicePackPlayer,
  buildEventClipIds,
  buildLiveStatusClipIds,
  type VoicePackLang,
} from './audio-voice-pack';
import {
  CadenceMetronome,
  type CadenceMetronomeConfig,
} from './cadence-metronome';

export * from './audio-patterns';
export * from './cadence-metronome';
export { buildEventClipIds, buildNumberClipIds, buildDurationClipIds, buildPaceClipIds } from './audio-voice-pack';
export { buildSpeechText, buildVisualNotice, getAudioCueDurationMs, selectBestEnglishVoice } from './audio-cues';

export class AudioHapticManager {
  private audioCtx: AudioContext | null = null;
  private audioUnlocked = false;
  private speechPrimed = false;
  private voices: SpeechSynthesisVoice[] = [];
  private pendingSpeakTimerId: ReturnType<typeof setTimeout> | null = null;
  private activeUtterance: SpeechSynthesisUtterance | null = null;
  private speechQueue: SpeechQueueItem[] = [];
  private speechSpeaking = false;
  private speechWatchdogId: ReturnType<typeof setTimeout> | null = null;
  private voicePack = new VoicePackPlayer();
  private metronome = new CadenceMetronome();
  private preferences: FeedbackPreferences = {
    audioEnabled: true,
    voiceEnabled: true,
    hapticEnabled: true,
    voiceLanguage: 'auto',
    coachStyle: 'standard',
    splitCueMeters: 1000,
  };
  private capabilities: InternalCapabilities;

  constructor() {
    this.capabilities = this.#detectCapabilities();
    this.#bindVoicesListener();
    this.#bindLifecycleRecovery();
  }

  /**
   * Re-activates Web Audio / speech after the PWA returns from background or screen lock.
   * Never throws and never blocks: iOS may refuse resume() outside a user gesture,
   * in which case the next Start/Resume/Announce tap (unlockAudio) restores it.
   */
  #bindLifecycleRecovery(): void {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const recover = () => {
      if (document.visibilityState === 'hidden') return;
      const ctx = this.audioCtx;
      if (ctx && ctx.state !== 'running') {
        void Promise.race([
          ctx.resume(),
          new Promise<void>((resolve) => setTimeout(resolve, 1500)),
        ]).catch(() => {});
      }
      if (this.capabilities.speechSupported) {
        try {
          const synth = window.speechSynthesis;
          if (synth.paused) synth.resume();
          if (this.speechSpeaking && !synth.speaking && !synth.pending && this.pendingSpeakTimerId === null) {
            this.speechSpeaking = false;
            this.activeUtterance = null;
            this.#clearSpeechWatchdog();
            this.#pumpSpeechQueue();
          }
        } catch {
          // Ignore
        }
      }
    };
    document.addEventListener('visibilitychange', recover);
    window.addEventListener('pageshow', recover);
  }

  #detectCapabilities(): InternalCapabilities {
    const hasWindow = typeof window !== 'undefined';
    const hasNavigator = typeof navigator !== 'undefined';

    const win = hasWindow ? (window as WindowWithWebkitAudio) : null;
    const AudioCtx = win ? win.AudioContext || win.webkitAudioContext || null : null;

    const speechSupported =
      hasWindow &&
      'speechSynthesis' in window &&
      typeof window.SpeechSynthesisUtterance === 'function';

    const vibrationSupported =
      hasNavigator && typeof navigator.vibrate === 'function';

    return {
      audioSupported: Boolean(AudioCtx),
      speechSupported,
      vibrationSupported,
      AudioCtx,
    };
  }

  #bindVoicesListener(): void {
    if (!this.capabilities.speechSupported) return;
    const refreshVoices = () => {
      try {
        this.voices = window.speechSynthesis.getVoices() || [];
      } catch {
        this.voices = [];
      }
    };
    refreshVoices();
    if (typeof window.speechSynthesis.addEventListener === 'function') {
      window.speechSynthesis.addEventListener('voiceschanged', refreshVoices);
    } else if ('onvoiceschanged' in window.speechSynthesis) {
      window.speechSynthesis.onvoiceschanged = refreshVoices;
    }
  }

  getCapabilities(): FeedbackCapabilities {
    if (
      this.capabilities.speechSupported &&
      (!this.voices || this.voices.length === 0)
    ) {
      try {
        this.voices = window.speechSynthesis.getVoices() || [];
      } catch {
        this.voices = [];
      }
    }
    return {
      audioSupported: this.capabilities.audioSupported,
      speechSupported: this.capabilities.speechSupported,
      vibrationSupported: this.capabilities.vibrationSupported,
      audioUnlocked: this.audioUnlocked,
    };
  }

  getPreferences(): FeedbackPreferences {
    return { ...this.preferences };
  }

  setPreferences(nextPrefs: Partial<FeedbackPreferences>): void {
    const splitVal = nextPrefs.splitCueMeters;
    this.preferences = {
      audioEnabled:
        typeof nextPrefs.audioEnabled === 'boolean'
          ? nextPrefs.audioEnabled
          : this.preferences.audioEnabled,
      voiceEnabled:
        typeof nextPrefs.voiceEnabled === 'boolean'
          ? nextPrefs.voiceEnabled
          : this.preferences.voiceEnabled,
      hapticEnabled:
        typeof nextPrefs.hapticEnabled === 'boolean'
          ? nextPrefs.hapticEnabled
          : this.preferences.hapticEnabled,
      voiceLanguage:
        nextPrefs.voiceLanguage === 'auto' ||
        nextPrefs.voiceLanguage === 'id' ||
        nextPrefs.voiceLanguage === 'en'
          ? nextPrefs.voiceLanguage
          : this.preferences.voiceLanguage ?? 'auto',
      coachStyle:
        nextPrefs.coachStyle === 'chime_only' ||
        nextPrefs.coachStyle === 'standard' ||
        nextPrefs.coachStyle === 'race'
          ? nextPrefs.coachStyle
          : this.preferences.coachStyle ?? 'standard',
      splitCueMeters:
        splitVal === 500 || splitVal === 1000 || splitVal === 2000
          ? splitVal
          : this.preferences.splitCueMeters ?? 1000,
    };
  }

  resolveVoicePackLang(): VoicePackLang {
    const pref = this.preferences.voiceLanguage ?? 'auto';
    if (pref === 'id' || pref === 'en') return pref;
    if (typeof document !== 'undefined') {
      const docLang = (document.documentElement.lang || '').toLowerCase();
      if (docLang.startsWith('id')) return 'id';
    }
    return 'en';
  }

  getMetronomeConfig(): CadenceMetronomeConfig {
    return this.metronome.getConfig();
  }

  setMetronomeConfig(next: Partial<CadenceMetronomeConfig>): CadenceMetronomeConfig {
    return this.metronome.setConfig(next);
  }

  #ensureAudioContext(): AudioContext | null {
    if (!this.capabilities.audioSupported || !this.capabilities.AudioCtx) return null;
    try {
      if (!this.audioCtx) {
        const Ctx = this.capabilities.AudioCtx;
        this.audioCtx = new Ctx();
      }
      if (this.audioCtx.state !== 'running') {
        this.audioCtx.resume().catch(() => {});
      }
      return this.audioCtx;
    } catch {
      return null;
    }
  }

  startMetronomeContinuous(): void {
    const cfg = this.metronome.getConfig();
    if (!cfg.enabled || cfg.mode !== 'continuous') {
      this.metronome.stop();
      return;
    }
    this.metronome.startContinuous(() => this.#ensureAudioContext());
  }

  triggerMetronomeKmCheck(): void {
    const cfg = this.metronome.getConfig();
    if (!cfg.enabled || cfg.mode !== 'km_check') return;
    this.metronome.triggerBurst(() => this.#ensureAudioContext(), cfg.checkDurationSec);
  }

  stopMetronome(): void {
    this.metronome.stop();
  }

  /**
   * Must be invoked directly inside a user gesture handler (click/pointerdown)
   * to unlock mobile Web Audio & prime SpeechSynthesis autoplay policies.
   */
  unlockAudio(): boolean {
    let audioOk = false;
    if (this.capabilities.audioSupported && this.capabilities.AudioCtx) {
      try {
        if (!this.audioCtx) {
          const Ctx = this.capabilities.AudioCtx;
          this.audioCtx = new Ctx();
        }
        if (this.audioCtx.state !== 'running') {
          this.audioCtx.resume().catch(() => {});
        }
        // Play silent 1-sample buffer to ensure iOS Safari unlocks audio channel
        const buffer = this.audioCtx.createBuffer(1, 1, 22050);
        const source = this.audioCtx.createBufferSource();
        source.buffer = buffer;
        source.connect(this.audioCtx.destination);
        source.start(0);
        this.audioUnlocked = true;
        audioOk = true;
        void this.voicePack.preloadEssentials(this.audioCtx, this.resolveVoicePackLang());
      } catch {
        this.audioUnlocked = false;
      }
    }

    if (this.capabilities.speechSupported && !this.speechPrimed) {
      try {
        const synth = window.speechSynthesis;
        if (synth.paused) {
          synth.resume();
        }
        const preferredVoice = this.#selectPreferredVoice();
        const primer = new window.SpeechSynthesisUtterance(' ');
        primer.lang = preferredVoice?.lang || 'en-US';
        primer.volume = 0;
        primer.rate = 10;
        if (preferredVoice) primer.voice = preferredVoice;
        synth.speak(primer);
        this.speechPrimed = true;
      } catch {
        // Ignore gracefully
      }
    }

    return audioOk;
  }

  #playAudioCue(eventType: WorkoutEvent | string): boolean {
    if (
      !this.preferences.audioEnabled ||
      !this.capabilities.audioSupported ||
      !this.capabilities.AudioCtx
    ) {
      return false;
    }
    const notes = (AUDIO_PATTERNS as Record<string, readonly AudioNote[] | undefined>)[eventType];
    if (!notes) return false;

    try {
      if (!this.audioCtx) {
        const Ctx = this.capabilities.AudioCtx;
        this.audioCtx = new Ctx();
      }
      if (this.audioCtx.state !== 'running') {
        this.audioCtx.resume().catch(() => {});
      }
      playOscillatorNotes(this.audioCtx, notes);
      return true;
    } catch {
      return false;
    }
  }

  #selectPreferredVoice(): SpeechSynthesisVoice | null {
    if (!this.capabilities.speechSupported) return null;
    if (!this.voices || this.voices.length === 0) {
      try {
        this.voices = window.speechSynthesis.getVoices() || [];
      } catch {
        this.voices = [];
      }
    }
    return selectBestEnglishVoice(this.voices);
  }

  #clearSpeechWatchdog(): void {
    if (this.speechWatchdogId !== null) {
      clearTimeout(this.speechWatchdogId);
      this.speechWatchdogId = null;
    }
  }

  #speakNow(text: string): void {
    if (!this.capabilities.speechSupported) return;
    try {
      const preferredVoice = this.#selectPreferredVoice();
      const synth = window.speechSynthesis;
      if (synth.paused) {
        synth.resume();
      }

      const utterance = new window.SpeechSynthesisUtterance(text);
      utterance.lang = preferredVoice?.lang || 'en-US';
      utterance.rate = 0.95;
      utterance.pitch = 1.0;
      utterance.volume = 1.0;

      if (preferredVoice) {
        utterance.voice = preferredVoice;
      }

      this.speechSpeaking = true;
      this.activeUtterance = utterance;

      const finishUtterance = () => {
        if (this.activeUtterance !== utterance) return;
        this.activeUtterance = null;
        this.speechSpeaking = false;
        this.#clearSpeechWatchdog();
        this.#pumpSpeechQueue();
      };

      utterance.onend = finishUtterance;
      utterance.onerror = finishUtterance;

      this.#clearSpeechWatchdog();
      this.speechWatchdogId = setTimeout(() => {
        try {
          if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
            window.speechSynthesis.cancel();
          }
        } catch {
          // Ignore cancel error on stalled iOS Safari speech engine
        }
        finishUtterance();
      }, 9000);
      synth.speak(utterance);
    } catch {
      this.activeUtterance = null;
      this.speechSpeaking = false;
      this.#clearSpeechWatchdog();
    }
  }

  #pumpSpeechQueue(): void {
    if (this.speechSpeaking || this.speechQueue.length === 0) return;
    const nextItem = this.speechQueue.shift();
    if (!nextItem || !nextItem.text) {
      this.#pumpSpeechQueue();
      return;
    }
    if (nextItem.delayMs > 0) {
      this.speechSpeaking = true;
      this.pendingSpeakTimerId = setTimeout(() => {
        this.pendingSpeakTimerId = null;
        this.#speakNow(nextItem.text);
      }, nextItem.delayMs);
    } else {
      this.#speakNow(nextItem.text);
    }
  }

  #speakTextDirect(
    text: string,
    delayMs = 0,
    options: { interrupt?: boolean } = {}
  ): boolean {
    const { interrupt = true } = options;
    if (!this.preferences.voiceEnabled || !this.capabilities.speechSupported || !text) {
      return false;
    }

    if (interrupt) {
      this.speechQueue = [];
      this.speechSpeaking = false;
      this.#clearSpeechWatchdog();
      this.activeUtterance = null;
      if (this.pendingSpeakTimerId !== null) {
        clearTimeout(this.pendingSpeakTimerId);
        this.pendingSpeakTimerId = null;
      }
      try {
        const synth = window.speechSynthesis;
        if (synth.speaking || synth.pending) {
          synth.cancel();
        }
      } catch {
        // Ignore cancel failure
      }

      if (delayMs > 0) {
        this.speechSpeaking = true;
        this.pendingSpeakTimerId = setTimeout(() => {
          this.pendingSpeakTimerId = null;
          this.#speakNow(text);
        }, delayMs);
      } else {
        this.#speakNow(text);
      }
      return true;
    }

    // Queued non-interrupting speech so 1 KM Auto Lap and Phase Switch never collide
    if (this.speechQueue.length < 4) {
      this.speechQueue.push({ text, delayMs });
      this.#pumpSpeechQueue();
    }
    return true;
  }

  #speakAnnouncement(
    eventType: WorkoutEvent | string,
    payload: SpeechPayload,
    delayMs = 0,
    options: { interrupt?: boolean } = {}
  ): boolean {
    if (!this.preferences.voiceEnabled || this.preferences.coachStyle === 'chime_only') {
      return false;
    }
    const text = buildSpeechText(eventType, payload);
    const clips = buildEventClipIds(eventType, payload);
    const ctx = this.#ensureAudioContext();
    if (ctx && clips.length > 0) {
      const lang = this.resolveVoicePackLang();
      void this.voicePack
        .playSequence(ctx, lang, clips, delayMs, options.interrupt ?? true)
        .then((ok) => {
          if (!ok && text) {
            // Safe fallback to English Web Speech API if offline clip failed to fetch
            this.#speakTextDirect(text, 0, options);
          }
        });
      return true;
    }
    return this.#speakTextDirect(text, delayMs, options);
  }

  testFeedback(): DispatchResult & { visualNotice: VisualNotice } {
    this.unlockAudio();
    const audioPlayed = this.#playAudioCue(WORKOUT_EVENTS.KILOMETER_COMPLETED);
    const voiceDelayMs = audioPlayed
      ? getAudioCueDurationMs(WORKOUT_EVENTS.KILOMETER_COMPLETED) + 140
      : 0;
    const voiceSpoken =
      this.preferences.voiceEnabled && this.preferences.coachStyle !== 'chime_only'
        ? this.#speakAnnouncement(WORKOUT_EVENTS.PACE_GUARDRAIL_ON, {}, voiceDelayMs, {
            interrupt: true,
          })
        : false;
    const vibrated = this.#triggerVibration(WORKOUT_EVENTS.WORKOUT_STARTED);

    const activeChannels: string[] = [];
    if (audioPlayed) activeChannels.push('Audio');
    if (voiceSpoken) activeChannels.push('Voice');
    if (vibrated) activeChannels.push('Haptic');

    return {
      audioPlayed,
      voiceSpoken,
      vibrated,
      visualNotice: {
        eventType: 'TEST_FEEDBACK',
        tone: activeChannels.length > 0 ? 'good' : 'warning',
        title: 'Notification Test',
        detail:
          activeChannels.length > 0
            ? `Active: ${activeChannels.join(', ')}.`
            : 'All channels are off or unsupported on this device.',
      },
    };
  }

  playCountdownTick(step: number | string): void {
    let audioPlayed = false;
    if (
      this.preferences.audioEnabled &&
      this.capabilities.audioSupported &&
      this.capabilities.AudioCtx
    ) {
      try {
        const ctx = this.#ensureAudioContext();
        if (ctx) {
          playOscillatorNotes(ctx, [
            { freq: 523.25, durationSec: 0.09, delaySec: 0, gain: 0.18 },
          ]);
          audioPlayed = true;
        }
      } catch {
        // Ignore gracefully
      }
    }

    if (this.preferences.voiceEnabled && this.preferences.coachStyle !== 'chime_only') {
      const num = Number(step);
      const ctx = this.#ensureAudioContext();
      if (ctx && Number.isInteger(num) && num >= 1 && num <= 3) {
        void this.voicePack
          .playSequence(ctx, this.resolveVoicePackLang(), [`num_${num}`], audioPlayed ? 100 : 0, true)
          .then((ok) => {
            if (!ok) this.#speakTextDirect(String(step), 0);
          });
      } else if (this.capabilities.speechSupported) {
        this.#speakTextDirect(String(step), audioPlayed ? 120 : 0);
      }
    }
    this.triggerHapticPulse(35);
  }

  announceLiveStatus(input: LiveStatusInput = {}): LiveStatusResult {
    this.unlockAudio();
    const { speech, detail } = buildLiveStatusSpeech(input);
    const audioPlayed = this.#playAudioCue(WORKOUT_EVENTS.WORKOUT_RESUMED);
    const voiceDelayMs = audioPlayed ? getAudioCueDurationMs(WORKOUT_EVENTS.WORKOUT_RESUMED) + 120 : 0;
    let voiceSpoken = false;
    if (this.preferences.voiceEnabled && this.preferences.coachStyle !== 'chime_only') {
      const clips = buildLiveStatusClipIds(input);
      const ctx = this.#ensureAudioContext();
      if (ctx && clips.length > 0) {
        const lang = this.resolveVoicePackLang();
        void this.voicePack
          .playSequence(ctx, lang, clips, voiceDelayMs, true)
          .then((ok) => {
            if (!ok && speech) {
              this.#speakTextDirect(speech, 0);
            }
          });
        voiceSpoken = true;
      } else {
        voiceSpoken = this.#speakTextDirect(speech, voiceDelayMs);
      }
    }
    this.triggerHapticPulse(30);
    return {
      audioPlayed,
      voiceSpoken,
      visualNotice: {
        eventType: 'LIVE_STATUS',
        tone: input.isPaused ? 'warning' : 'good',
        title: 'Live Status',
        detail,
      },
    };
  }

  /**
   * Triggers a brief tactile vibration when haptic feedback is enabled & supported.
   */
  triggerHapticPulse(durationMs = 30): boolean {
    if (!this.preferences.hapticEnabled || !this.capabilities.vibrationSupported) {
      return false;
    }
    try {
      return Boolean(navigator.vibrate(durationMs));
    } catch {
      return false;
    }
  }

  #triggerVibration(eventType: WorkoutEvent | string): boolean {
    if (!this.preferences.hapticEnabled || !this.capabilities.vibrationSupported) {
      return false;
    }
    const pattern = (HAPTIC_PATTERNS as Record<string, number[] | undefined>)[eventType];
    if (!pattern) return false;
    try {
      return Boolean(navigator.vibrate(pattern));
    } catch {
      return false;
    }
  }

  /**
   * Dispatches Audio, Voice, and Haptic feedback according to user toggles & device support.
   * Always returns a visual fallback payload so the UI can display event confirmation honestly.
   */
  dispatch(eventType: WorkoutEvent | string, payload: SpeechPayload = {}): DispatchResult {
    const audioPlayed = this.#playAudioCue(eventType);
    // Wait until chime finishes (+140ms buffer) so beep and voice never overlap
    const voiceDelayMs = audioPlayed ? getAudioCueDurationMs(eventType) + 140 : 0;
    const queuedEvents = new Set<string>([
      WORKOUT_EVENTS.KILOMETER_COMPLETED,
      WORKOUT_EVENTS.PHASE_RUN,
      WORKOUT_EVENTS.PHASE_WALK,
      WORKOUT_EVENTS.PHASE_COOLDOWN,
      WORKOUT_EVENTS.COOLDOWN_HALFWAY,
      WORKOUT_EVENTS.BREATH_CHECK,
      WORKOUT_EVENTS.HALFWAY_TURNAROUND,
      WORKOUT_EVENTS.FINAL_KICK,
      WORKOUT_EVENTS.GOAL_COMPLETED,
      WORKOUT_EVENTS.HYDRATION_REMINDER,
      WORKOUT_EVENTS.PACE_GUARDRAIL_FAST,
      WORKOUT_EVENTS.PACE_GUARDRAIL_SLOW,
    ]);
    const interrupt = !queuedEvents.has(eventType);
    const voiceSpoken = this.#speakAnnouncement(eventType, payload, voiceDelayMs, {
      interrupt,
    });
    const vibrated = this.#triggerVibration(eventType);
    const visualNotice = buildVisualNotice(eventType, payload);

    return {
      audioPlayed,
      voiceSpoken,
      vibrated,
      visualNotice,
    };
  }
}
