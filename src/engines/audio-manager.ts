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
  selectBestIndonesianVoice,
} from './audio-cues';
import {
  VoicePackPlayer,
  buildEventClipIds,
  buildLiveStatusClipIds,
  type OfflineVoicePackStatus,
  type VoicePackLang,
} from './audio-voice-pack';
import {
  CadenceMetronome,
  type CadenceMetronomeConfig,
} from './cadence-metronome';

export * from './audio-patterns';
export * from './cadence-metronome';
export { buildEventClipIds, buildNumberClipIds, buildDurationClipIds, buildPaceClipIds, type OfflineVoicePackStatus } from './audio-voice-pack';
export { buildSpeechText, buildVisualNotice, getAudioCueDurationMs, selectBestEnglishVoice } from './audio-cues';

const SYSTEM_INTERRUPT_EVENTS = new Set<string>([
  WORKOUT_EVENTS.WORKOUT_STARTED,
  WORKOUT_EVENTS.WORKOUT_PAUSED,
  WORKOUT_EVENTS.AUTO_PAUSED,
  WORKOUT_EVENTS.WORKOUT_RESUMED,
  WORKOUT_EVENTS.AUTO_RESUMED,
  WORKOUT_EVENTS.WORKOUT_FINISHED,
]);

const HIGH_PRIORITY_QUEUED_EVENTS = new Set<string>([
  WORKOUT_EVENTS.KILOMETER_COMPLETED,
  WORKOUT_EVENTS.MANUAL_LAP,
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

const MEDIUM_PRIORITY_QUEUED_EVENTS = new Set<string>([
  WORKOUT_EVENTS.HALFWAY_TURNAROUND,
  WORKOUT_EVENTS.FINAL_KICK,
  WORKOUT_EVENTS.COOLDOWN_HALFWAY,
  'LIVE_STATUS',
]);

function getCuePriority(eventType: string): number {
  if (SYSTEM_INTERRUPT_EVENTS.has(eventType) || eventType === 'TEST_FEEDBACK') return 4;
  if (HIGH_PRIORITY_QUEUED_EVENTS.has(eventType)) return 3;
  if (MEDIUM_PRIORITY_QUEUED_EVENTS.has(eventType)) return 2;
  return 1;
}

interface UnifiedAudioCue {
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

const MAX_CUE_QUEUE = 5;
const INTER_CUE_GAP_MS = 160;

export class AudioHapticManager {
  private audioCtx: AudioContext | null = null;
  private audioUnlocked = false;
  private speechPrimed = false;
  private voices: SpeechSynthesisVoice[] = [];
  private pendingSpeakTimerId: ReturnType<typeof setTimeout> | null = null;
  private activeUtterance: SpeechSynthesisUtterance | null = null;
  private speechSpeaking = false;
  private speechWatchdogId: ReturnType<typeof setTimeout> | null = null;
  private cueQueue: UnifiedAudioCue[] = [];
  private activeCue: UnifiedAudioCue | null = null;
  private cueGeneration = 0;
  private cueSeq = 0;
  private cueTimerId: ReturnType<typeof setTimeout> | null = null;
  private pendingMetronomeBurstSec: number | null = null;
  private metronomeDelayTimerId: ReturnType<typeof setTimeout> | null = null;
  private unbindListeners: Array<() => void> = [];
  private voicePack = new VoicePackPlayer();
  private metronome = new CadenceMetronome();
  private preferences: FeedbackPreferences = {
    audioEnabled: true,
    voiceEnabled: true,
    hapticEnabled: true,
    voiceLanguage: 'auto',
    coachStyle: 'standard',
    splitCueMeters: 1000,
    twsMode: 'with_music',
    coachVolume: 'normal',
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
            this.#finishActiveCue(this.cueGeneration);
          }
        } catch {
          // Ignore
        }
      }
    };
    document.addEventListener('visibilitychange', recover);
    window.addEventListener('pageshow', recover);
    this.unbindListeners.push(() => {
      document.removeEventListener('visibilitychange', recover);
      window.removeEventListener('pageshow', recover);
    });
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
      this.unbindListeners.push(() => {
        try {
          window.speechSynthesis.removeEventListener('voiceschanged', refreshVoices);
        } catch {
          // Ignore
        }
      });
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
        nextPrefs.coachStyle === 'effort_only' ||
        nextPrefs.coachStyle === 'standard' ||
        nextPrefs.coachStyle === 'race'
          ? nextPrefs.coachStyle
          : this.preferences.coachStyle ?? 'standard',
      splitCueMeters:
        splitVal === 500 || splitVal === 1000 || splitVal === 2000
          ? splitVal
          : this.preferences.splitCueMeters ?? 1000,
      twsMode:
        nextPrefs.twsMode === 'hands_free' || nextPrefs.twsMode === 'with_music'
          ? nextPrefs.twsMode
          : this.preferences.twsMode ?? 'with_music',
      coachVolume:
        nextPrefs.coachVolume === 'boost' || nextPrefs.coachVolume === 'normal'
          ? nextPrefs.coachVolume
          : this.preferences.coachVolume ?? 'normal',
    };
    this.voicePack.setVolumeMultiplier(this.preferences.coachVolume === 'boost' ? 1.5 : 1.05);
    // Immediately silence active voice if user disables voice or switches to chime_only mid-run
    if (!this.preferences.voiceEnabled || this.preferences.coachStyle === 'chime_only') {
      this.stopAll({ includeMetronome: false });
    }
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

  getOfflineVoicePackStatus(lang?: VoicePackLang): Promise<OfflineVoicePackStatus> {
    return this.voicePack.getOfflinePackStatus(lang ?? this.resolveVoicePackLang());
  }

  downloadOfflineVoicePack(
    lang?: VoicePackLang,
    onProgress?: (done: number, total: number) => void
  ): Promise<OfflineVoicePackStatus> {
    return this.voicePack.downloadOfflinePack(lang ?? this.resolveVoicePackLang(), onProgress);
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
      if (this.audioCtx && (this.audioCtx.state as string) === 'closed') {
        this.audioCtx = null;
      }
      if (!this.audioCtx) {
        const Ctx = this.capabilities.AudioCtx;
        this.audioCtx = new Ctx();
        const boundCtx = this.audioCtx;
        if (typeof boundCtx.addEventListener === 'function') {
          const onStateChange = () => {
            if (
              boundCtx === this.audioCtx &&
              (boundCtx.state === 'interrupted' || boundCtx.state === 'suspended') &&
              typeof document !== 'undefined' &&
              document.visibilityState === 'visible'
            ) {
              boundCtx.resume().catch(() => {});
            }
          };
          boundCtx.addEventListener('statechange', onStateChange);
          this.unbindListeners.push(() => {
            try {
              boundCtx.removeEventListener('statechange', onStateChange);
            } catch {
              // Ignore
            }
          });
        }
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
    if (this.metronomeDelayTimerId !== null) {
      clearTimeout(this.metronomeDelayTimerId);
      this.metronomeDelayTimerId = null;
    }
    // Defer 20s cadence check until 1 KM voice announcement finishes so ticks never collide with speech
    if (this.activeCue || this.cueQueue.length > 0) {
      this.pendingMetronomeBurstSec = cfg.checkDurationSec;
      return;
    }
    this.pendingMetronomeBurstSec = null;
    this.metronome.triggerBurst(() => this.#ensureAudioContext(), cfg.checkDurationSec);
  }

  previewMetronomeBurst(durationSec = 6): void {
    this.metronome.previewBurst(() => this.#ensureAudioContext(), durationSec);
  }

  stopMetronome(): void {
    this.pendingMetronomeBurstSec = null;
    if (this.metronomeDelayTimerId !== null) {
      clearTimeout(this.metronomeDelayTimerId);
      this.metronomeDelayTimerId = null;
    }
    this.metronome.stop();
  }

  stopAll(options: { includeMetronome?: boolean } = {}): void {
    this.cueGeneration += 1;
    this.cueQueue = [];
    this.activeCue = null;
    if (this.cueTimerId !== null) {
      clearTimeout(this.cueTimerId);
      this.cueTimerId = null;
    }
    if (this.pendingSpeakTimerId !== null) {
      clearTimeout(this.pendingSpeakTimerId);
      this.pendingSpeakTimerId = null;
    }
    this.#clearSpeechWatchdog();
    this.speechSpeaking = false;
    this.activeUtterance = null;
    this.voicePack.stop();
    if (this.capabilities.speechSupported) {
      try {
        const synth = window.speechSynthesis;
        if (synth.speaking || synth.pending) {
          synth.cancel();
        }
      } catch {
        // Ignore cancel failure
      }
    }
    if (options.includeMetronome) {
      this.stopMetronome();
    }
  }

  destroy(): void {
    this.stopAll({ includeMetronome: true });
    for (const unbind of this.unbindListeners) {
      unbind();
    }
    this.unbindListeners = [];
    if (this.audioCtx) {
      const ctx = this.audioCtx;
      this.audioCtx = null;
      try {
        void ctx.close?.().catch?.(() => {});
      } catch {
        // Ignore close failure
      }
    }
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
      const ctx = this.#ensureAudioContext();
      if (!ctx) return false;
      if (ctx.state !== 'running') {
        // Avoid piling oscillators onto frozen currentTime (which would burst loudly on later resume)
        return false;
      }
      const gainMult = this.preferences.coachVolume === 'boost' ? 1.4 : 1;
      playOscillatorNotes(ctx, notes, gainMult);
      return true;
    } catch {
      return false;
    }
  }

  #selectPreferredVoice(lang?: VoicePackLang): SpeechSynthesisVoice | null {
    if (!this.capabilities.speechSupported) return null;
    if (!this.voices || this.voices.length === 0) {
      try {
        this.voices = window.speechSynthesis.getVoices() || [];
      } catch {
        this.voices = [];
      }
    }
    const targetLang = lang ?? this.resolveVoicePackLang();
    if (targetLang === 'id') {
      return selectBestIndonesianVoice(this.voices) ?? selectBestEnglishVoice(this.voices);
    }
    return selectBestEnglishVoice(this.voices);
  }

  #clearSpeechWatchdog(): void {
    if (this.speechWatchdogId !== null) {
      clearTimeout(this.speechWatchdogId);
      this.speechWatchdogId = null;
    }
  }

  #speakNow(text: string, onDone?: () => void): void {
    if (!this.capabilities.speechSupported) {
      onDone?.();
      return;
    }
    try {
      const targetLang = this.resolveVoicePackLang();
      const preferredVoice = this.#selectPreferredVoice(targetLang);
      const synth = window.speechSynthesis;
      if (synth.paused) {
        synth.resume();
      }

      const utterance = new window.SpeechSynthesisUtterance(text);
      utterance.lang = preferredVoice?.lang || (targetLang === 'id' ? 'id-ID' : 'en-US');
      utterance.rate = 0.95;
      utterance.pitch = 1.0;
      utterance.volume = 1.0;

      if (preferredVoice) {
        utterance.voice = preferredVoice;
      }

      this.speechSpeaking = true;
      this.activeUtterance = utterance;

      let settled = false;
      const finishUtterance = () => {
        if (settled || this.activeUtterance !== utterance) return;
        settled = true;
        this.activeUtterance = null;
        this.speechSpeaking = false;
        this.#clearSpeechWatchdog();
        onDone?.();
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
      onDone?.();
    }
  }

  #canPlayChime(eventType: WorkoutEvent | string): boolean {
    if (
      !this.preferences.audioEnabled ||
      !this.capabilities.audioSupported ||
      !this.capabilities.AudioCtx
    ) {
      return false;
    }
    return Boolean((AUDIO_PATTERNS as Record<string, readonly AudioNote[] | undefined>)[eventType]);
  }

  #canSpeakCue(clips: readonly string[], text: string): boolean {
    if (!this.preferences.voiceEnabled || this.preferences.coachStyle === 'chime_only') {
      return false;
    }
    if (this.capabilities.audioSupported && this.capabilities.AudioCtx && clips.length > 0) {
      return true;
    }
    return Boolean(this.capabilities.speechSupported && text);
  }

  #canVibrateCue(hapticEvent: WorkoutEvent | string | null, hapticPulseMs?: number): boolean {
    if (!this.preferences.hapticEnabled || !this.capabilities.vibrationSupported) {
      return false;
    }
    if (typeof hapticPulseMs === 'number' && hapticPulseMs > 0) return true;
    if (!hapticEvent) return false;
    return Boolean((HAPTIC_PATTERNS as Record<string, number[] | undefined>)[hapticEvent]);
  }

  #finishActiveCue(gen: number): void {
    if (gen !== this.cueGeneration) return;
    this.activeCue = null;
    if (this.cueTimerId !== null) {
      clearTimeout(this.cueTimerId);
      this.cueTimerId = null;
    }
    if (this.cueQueue.length > 0) {
      this.cueTimerId = setTimeout(() => {
        this.cueTimerId = null;
        if (gen !== this.cueGeneration) return;
        this.#pumpCueQueue();
      }, INTER_CUE_GAP_MS);
    } else {
      this.#onCueQueueIdle();
    }
  }

  #onCueQueueIdle(): void {
    if (this.pendingMetronomeBurstSec === null) return;
    const durationSec = this.pendingMetronomeBurstSec;
    this.pendingMetronomeBurstSec = null;
    const cfg = this.metronome.getConfig();
    if (!cfg.enabled || cfg.mode !== 'km_check') return;
    if (this.metronomeDelayTimerId !== null) {
      clearTimeout(this.metronomeDelayTimerId);
    }
    this.metronomeDelayTimerId = setTimeout(() => {
      this.metronomeDelayTimerId = null;
      const latest = this.metronome.getConfig();
      if (!latest.enabled || latest.mode !== 'km_check') return;
      if (this.activeCue || this.cueQueue.length > 0) {
        this.pendingMetronomeBurstSec = durationSec;
        return;
      }
      this.metronome.triggerBurst(() => this.#ensureAudioContext(), durationSec);
    }, 250);
  }

  #runCue(cue: UnifiedAudioCue): void {
    const gen = this.cueGeneration;
    this.activeCue = cue;

    const chimePlayed = this.#playAudioCue(cue.chimeEvent);
    if (typeof cue.hapticPulseMs === 'number' && cue.hapticPulseMs > 0) {
      this.triggerHapticPulse(cue.hapticPulseMs);
    } else if (cue.hapticEvent) {
      this.#triggerVibration(cue.hapticEvent);
    }

    const voiceDelayMs = chimePlayed
      ? getAudioCueDurationMs(cue.chimeEvent) + cue.voiceGapBufferMs
      : 0;
    const shouldSpeak = this.#canSpeakCue(cue.clips, cue.text);

    if (!shouldSpeak) {
      if (chimePlayed) {
        const waitMs = Math.max(100, getAudioCueDurationMs(cue.chimeEvent) + 60);
        this.cueTimerId = setTimeout(() => {
          this.cueTimerId = null;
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

    const ctx = this.#ensureAudioContext();
    if (ctx && cue.clips.length > 0) {
      const lang = this.resolveVoicePackLang();
      void this.voicePack
        .playSequence(ctx, lang, cue.clips, voiceDelayMs, true, onVoiceComplete)
        .then((ok) => {
          if (gen !== this.cueGeneration) return;
          if (!ok) {
            if (cue.text && this.capabilities.speechSupported) {
              this.#speakNow(cue.text, onVoiceComplete);
            } else {
              onVoiceComplete();
            }
          }
        });
      return;
    }

    if (cue.text && this.capabilities.speechSupported) {
      if (voiceDelayMs > 0) {
        this.speechSpeaking = true;
        this.pendingSpeakTimerId = setTimeout(() => {
          this.pendingSpeakTimerId = null;
          if (gen !== this.cueGeneration) return;
          this.#speakNow(cue.text, onVoiceComplete);
        }, voiceDelayMs);
      } else {
        this.#speakNow(cue.text, onVoiceComplete);
      }
      return;
    }

    onVoiceComplete();
  }

  #pumpCueQueue(): void {
    if (this.activeCue || this.cueQueue.length === 0) return;
    const next = this.cueQueue.shift();
    if (!next) return;
    this.#runCue(next);
  }

  #enqueueCue(
    spec: Omit<UnifiedAudioCue, 'seq' | 'priority'>,
    options: { interrupt: boolean; priority?: number }
  ): { audioPlayed: boolean; voiceSpoken: boolean; vibrated: boolean } {
    const audioPlayed = this.#canPlayChime(spec.chimeEvent);
    const voiceSpoken = this.#canSpeakCue(spec.clips, spec.text);
    const vibrated = this.#canVibrateCue(spec.hapticEvent, spec.hapticPulseMs);

    if (!audioPlayed && !voiceSpoken && !vibrated) {
      return { audioPlayed: false, voiceSpoken: false, vibrated: false };
    }

    const cue: UnifiedAudioCue = {
      ...spec,
      seq: (this.cueSeq += 1),
      priority: options.priority ?? getCuePriority(spec.eventType),
    };

    if (options.interrupt) {
      this.stopAll({ includeMetronome: false });
      this.#runCue(cue);
      return { audioPlayed, voiceSpoken, vibrated };
    }

    // Deduplicate identical waiting event types by replacing with the fresher payload
    const existingIdx = this.cueQueue.findIndex((item) => item.eventType === cue.eventType);
    if (existingIdx >= 0) {
      this.cueQueue[existingIdx] = cue;
    } else {
      this.cueQueue.push(cue);
    }

    // Higher priority first; FIFO within same priority
    this.cueQueue.sort((a, b) => (b.priority !== a.priority ? b.priority - a.priority : a.seq - b.seq));
    if (this.cueQueue.length > MAX_CUE_QUEUE) {
      this.cueQueue.length = MAX_CUE_QUEUE;
    }

    if (!this.activeCue && this.cueTimerId === null) {
      this.#pumpCueQueue();
    }
    return { audioPlayed, voiceSpoken, vibrated };
  }

  getQueueState(): { activeEvent: string | null; queuedEvents: string[] } {
    return {
      activeEvent: this.activeCue?.eventType ?? null,
      queuedEvents: this.cueQueue.map((c) => c.eventType),
    };
  }

  testFeedback(): DispatchResult & { visualNotice: VisualNotice } {
    this.unlockAudio();
    const { audioPlayed, voiceSpoken, vibrated } = this.#enqueueCue(
      {
        eventType: 'TEST_FEEDBACK',
        chimeEvent: WORKOUT_EVENTS.KILOMETER_COMPLETED,
        hapticEvent: WORKOUT_EVENTS.WORKOUT_STARTED,
        clips: buildEventClipIds(WORKOUT_EVENTS.PACE_GUARDRAIL_ON, {}),
        text: buildSpeechText(WORKOUT_EVENTS.PACE_GUARDRAIL_ON, {}),
        voiceGapBufferMs: 140,
      },
      { interrupt: true, priority: 4 }
    );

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
        if (ctx && ctx.state === 'running') {
          playOscillatorNotes(ctx, [
            { freq: 523.25, durationSec: 0.09, delaySec: 0, gain: 0.18 },
          ]);
          audioPlayed = true;
        }
      } catch {
        // Ignore gracefully
      }
    }

    // Never cut off an in-progress 1 KM split or phase voice cue with "3 / 2 / 1" speech
    if (
      !this.activeCue &&
      this.preferences.voiceEnabled &&
      this.preferences.coachStyle !== 'chime_only'
    ) {
      const num = Number(step);
      const gen = this.cueGeneration;
      const ctx = this.#ensureAudioContext();
      if (ctx && Number.isInteger(num) && num >= 1 && num <= 3) {
        void this.voicePack
          .playSequence(ctx, this.resolveVoicePackLang(), [`num_${num}`], audioPlayed ? 100 : 0, true)
          .then((ok) => {
            if (!ok && gen === this.cueGeneration && !this.activeCue) {
              this.#speakNow(String(step));
            }
          });
      } else if (this.capabilities.speechSupported) {
        if (audioPlayed) {
          if (this.pendingSpeakTimerId !== null) clearTimeout(this.pendingSpeakTimerId);
          this.pendingSpeakTimerId = setTimeout(() => {
            this.pendingSpeakTimerId = null;
            if (gen === this.cueGeneration && !this.activeCue) this.#speakNow(String(step));
          }, 120);
        } else {
          this.#speakNow(String(step));
        }
      }
    }
    this.triggerHapticPulse(35);
  }

  announceLiveStatus(
    input: LiveStatusInput = {},
    options: { interrupt?: boolean } = {}
  ): LiveStatusResult {
    const interrupt = options.interrupt ?? true;
    if (interrupt) {
      this.unlockAudio();
    }
    const isEffortOnly = this.preferences.coachStyle === 'effort_only';
    const effectiveInput: LiveStatusInput = isEffortOnly
      ? { ...input, currentPaceSecPerKm: null, averagePaceSecPerKm: null }
      : input;
    const { speech, detail } = buildLiveStatusSpeech(effectiveInput);
    const clips = buildLiveStatusClipIds(effectiveInput);
    const { audioPlayed, voiceSpoken } = this.#enqueueCue(
      {
        eventType: 'LIVE_STATUS',
        chimeEvent: WORKOUT_EVENTS.WORKOUT_RESUMED,
        hapticEvent: null,
        hapticPulseMs: 30,
        clips,
        text: speech,
        voiceGapBufferMs: 120,
      },
      { interrupt, priority: interrupt ? 4 : 2 }
    );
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
    const interrupt = SYSTEM_INTERRUPT_EVENTS.has(eventType);
    const isEffortOnly = this.preferences.coachStyle === 'effort_only';
    const spokenPayload: SpeechPayload = isEffortOnly
      ? {
          ...payload,
          splitPaceSecPerKm: null,
          splitPaceLabel: null,
          averagePaceSecPerKm: null,
          splitDeltaSec: null,
          etaFinishSec: null,
        }
      : payload;
    const clips = buildEventClipIds(eventType, spokenPayload);
    const text = buildSpeechText(eventType, spokenPayload);
    const { audioPlayed, voiceSpoken, vibrated } = this.#enqueueCue(
      {
        eventType,
        chimeEvent: eventType,
        hapticEvent: eventType,
        clips,
        text,
        voiceGapBufferMs: 140,
      },
      { interrupt }
    );
    const visualNotice = buildVisualNotice(eventType, payload, this.resolveVoicePackLang());

    return {
      audioPlayed,
      voiceSpoken,
      vibrated,
      visualNotice,
    };
  }
}
