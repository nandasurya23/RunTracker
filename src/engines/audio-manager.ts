import {
  AUDIO_PATTERNS,
  HAPTIC_PATTERNS,
  WORKOUT_EVENTS,
  type AudioHealthState,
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
  playOscillatorNotes,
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
import { SpeechSynthesisController } from './audio-speech';
import {
  AudioCueQueue,
  PACE_COACHING_EVENTS,
  SYSTEM_INTERRUPT_EVENTS,
} from './audio-cue-queue';

export * from './audio-patterns';
export * from './cadence-metronome';
export { buildEventClipIds, buildNumberClipIds, buildDurationClipIds, buildPaceClipIds, type OfflineVoicePackStatus } from './audio-voice-pack';
export { buildSpeechText, buildVisualNotice, getAudioCueDurationMs, selectBestEnglishVoice } from './audio-cues';

export class AudioHapticManager {
  private audioCtx: AudioContext | null = null;
  private audioUnlocked = false;
  private pendingMetronomeBurstSec: number | null = null;
  private metronomeDelayTimerId: ReturnType<typeof setTimeout> | null = null;
  private audioSessionIdleTimerId: ReturnType<typeof setTimeout> | null = null;
  private onHealthChange: (() => void) | null = null;
  private unbindListeners: Array<() => void> = [];
  private voicePack = new VoicePackPlayer();
  private metronome = new CadenceMetronome();
  private speech: SpeechSynthesisController;
  private cueQueue: AudioCueQueue;
  private preferences: FeedbackPreferences = {
    audioEnabled: true,
    voiceEnabled: true,
    hapticEnabled: true,
    voiceLanguage: 'auto',
    coachStyle: 'standard',
    splitCueMeters: 1000,
    twsMode: 'with_music',
    coachVolume: 'normal',
    coPilotCheckInMinutes: 10,
    formCuesEnabled: true,
  };
  private capabilities: InternalCapabilities;

  constructor() {
    this.capabilities = this.#detectCapabilities();
    this.speech = new SpeechSynthesisController(this.capabilities.speechSupported);
    this.cueQueue = new AudioCueQueue({
      canPlayChime: (eventType) => this.#canPlayChime(eventType),
      canSpeakCue: (clips, text) => this.#canSpeakCue(clips, text),
      canVibrateCue: (hapticEvent, pulseMs) => this.#canVibrateCue(hapticEvent, pulseMs),
      playChime: (eventType) => this.#playAudioCue(eventType),
      triggerHapticPulse: (ms) => this.triggerHapticPulse(ms),
      triggerVibration: (eventType) => this.#triggerVibration(eventType),
      setMetronomeDucked: (ducked) => this.metronome.setDucked(ducked),
      stopCurrentPlayback: () => this.stopAll({ includeMetronome: false }),
      playVoicePack: (lang, clips, delayMs, onComplete) => {
        const ctx = this.#ensureAudioContext();
        if (!ctx) return null;
        return this.voicePack.playSequence(ctx, lang, clips, delayMs, true, onComplete);
      },
      scheduleSpeechFallback: (delayMs, isStillValid, text, lang, onComplete, onFailed) => {
        this.speech.scheduleSpeak(delayMs, isStillValid, text, lang, onComplete, onFailed);
      },
      isSpeechSupported: () => this.capabilities.speechSupported,
      resolveLang: () => this.resolveVoicePackLang(),
      onCueStart: () => this.#syncAudioSession(true),
      onCueFailure: (_eventType, priority) => {
        if (priority >= 3) {
          this.triggerHapticPulse(140);
        }
        this.onHealthChange?.();
      },
      onIdle: () => this.#onCueQueueIdle(),
    });
    this.#bindLifecycleRecovery();
  }

  setOnHealthChange(cb: (() => void) | null): void {
    this.onHealthChange = cb;
  }

  getAudioHealth(): AudioHealthState {
    if (!this.capabilities.audioSupported) return 'unsupported';
    if (!this.audioCtx) return this.audioUnlocked ? 'ready' : 'suspended';
    const st = this.audioCtx.state as string;
    if (st === 'running') return 'ready';
    if (st === 'interrupted') return 'interrupted';
    return 'suspended';
  }

  #bindLifecycleRecovery(): void {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const recover = () => {
      if (document.visibilityState === 'hidden') {
        this.speech.resetPrime();
        return;
      }
      const ctx = this.audioCtx;
      if (ctx && ctx.state !== 'running') {
        void Promise.race([
          ctx.resume(),
          new Promise<void>((resolve) => setTimeout(resolve, 1500)),
        ])
          .catch(() => {})
          .finally(() => {
            this.onHealthChange?.();
          });
      }
      this.speech.recoverIfStalled(() => {
        this.cueQueue.finishCurrentGeneration(this.cueQueue.getGeneration());
      });
    };
    const onUserGesture = () => {
      if (!this.preferences.audioEnabled && !this.preferences.voiceEnabled) return;
      if (this.audioCtx && this.audioCtx.state !== 'running') {
        this.unlockAudio();
      }
    };
    document.addEventListener('visibilitychange', recover);
    window.addEventListener('pageshow', recover);
    window.addEventListener('pointerdown', onUserGesture, { passive: true });
    window.addEventListener('touchstart', onUserGesture, { passive: true });
    this.unbindListeners.push(() => {
      document.removeEventListener('visibilitychange', recover);
      window.removeEventListener('pageshow', recover);
      window.removeEventListener('pointerdown', onUserGesture);
      window.removeEventListener('touchstart', onUserGesture);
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
    const vibrationSupported = hasNavigator && typeof navigator.vibrate === 'function';
    return {
      audioSupported: Boolean(AudioCtx),
      speechSupported,
      vibrationSupported,
      AudioCtx,
    };
  }

  getCapabilities(): FeedbackCapabilities {
    this.speech.refreshVoicesIfEmpty();
    return {
      audioSupported: this.capabilities.audioSupported,
      speechSupported: this.capabilities.speechSupported,
      vibrationSupported: this.capabilities.vibrationSupported,
      audioUnlocked: this.audioUnlocked,
      audioHealth: this.getAudioHealth(),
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
      coPilotCheckInMinutes:
        nextPrefs.coPilotCheckInMinutes === 0 ||
        nextPrefs.coPilotCheckInMinutes === 5 ||
        nextPrefs.coPilotCheckInMinutes === 10 ||
        nextPrefs.coPilotCheckInMinutes === 15
          ? nextPrefs.coPilotCheckInMinutes
          : this.preferences.coPilotCheckInMinutes ?? 10,
      formCuesEnabled:
        typeof nextPrefs.formCuesEnabled === 'boolean'
          ? nextPrefs.formCuesEnabled
          : this.preferences.formCuesEnabled ?? true,
    };
    const isBoost = this.preferences.coachVolume === 'boost';
    this.voicePack.setVolumeMultiplier(isBoost ? 1.5 : 1.05);
    this.metronome.setVolumeMultiplier(isBoost ? 1.45 : 1.0);
    this.#syncAudioSession();
    if (!this.preferences.voiceEnabled || this.preferences.coachStyle === 'chime_only') {
      this.stopAll({ includeMetronome: false });
    }
    if (!this.preferences.audioEnabled) {
      this.stopMetronome();
    }
  }

  #syncAudioSession(cueActive = false): void {
    try {
      const nav =
        typeof navigator !== 'undefined'
          ? (navigator as unknown as { audioSession?: { type?: string } })
          : null;
      if (!nav?.audioSession) return;
      if (this.audioSessionIdleTimerId !== null) {
        clearTimeout(this.audioSessionIdleTimerId);
        this.audioSessionIdleTimerId = null;
      }
      if (this.preferences.twsMode === 'hands_free') {
        nav.audioSession.type = 'playback';
        return;
      }
      // In with_music mode on iOS Safari 17+, use 'transient' during active cues so iOS
      // ignores the hardware Mute switch and ducks Spotify/Apple Music, then restore 'ambient' when idle.
      if (cueActive) {
        try {
          nav.audioSession.type = 'transient';
        } catch {
          nav.audioSession.type = 'auto';
        }
      } else {
        this.audioSessionIdleTimerId = setTimeout(() => {
          this.audioSessionIdleTimerId = null;
          if (this.cueQueue.hasActiveCue() || this.cueQueue.hasPendingCues()) return;
          try {
            if (nav.audioSession && this.preferences.twsMode !== 'hands_free') {
              nav.audioSession.type = 'ambient';
            }
          } catch {
            // Ignore
          }
        }, 250);
      }
    } catch {
      // Ignore unsupported audioSession environments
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
            if (boundCtx === this.audioCtx) {
              if (
                (boundCtx.state === 'interrupted' || boundCtx.state === 'suspended') &&
                typeof document !== 'undefined' &&
                document.visibilityState === 'visible'
              ) {
                boundCtx.resume().catch(() => {});
              }
              this.onHealthChange?.();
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
    if (!this.preferences.audioEnabled || !cfg.enabled || cfg.mode !== 'continuous') {
      this.metronome.stop();
      return;
    }
    this.metronome.startContinuous(() => this.#ensureAudioContext());
  }

  triggerMetronomeKmCheck(): void {
    const cfg = this.metronome.getConfig();
    if (!this.preferences.audioEnabled || !cfg.enabled || cfg.mode !== 'km_check') return;
    if (this.metronomeDelayTimerId !== null) {
      clearTimeout(this.metronomeDelayTimerId);
      this.metronomeDelayTimerId = null;
    }
    if (this.cueQueue.hasActiveCue() || this.cueQueue.hasPendingCues()) {
      this.pendingMetronomeBurstSec = cfg.checkDurationSec;
      return;
    }
    this.pendingMetronomeBurstSec = null;
    this.metronome.triggerBurst(() => this.#ensureAudioContext(), cfg.checkDurationSec);
  }

  previewMetronomeBurst(durationSec = 6): void {
    if (!this.preferences.audioEnabled) return;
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

  #onCueQueueIdle(): void {
    this.#syncAudioSession(false);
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
      if (this.cueQueue.hasActiveCue() || this.cueQueue.hasPendingCues()) {
        this.pendingMetronomeBurstSec = durationSec;
        return;
      }
      this.metronome.triggerBurst(() => this.#ensureAudioContext(), durationSec);
    }, 250);
  }

  stopAll(options: { includeMetronome?: boolean } = {}): void {
    this.cueQueue.clear();
    this.metronome.setDucked(false);
    this.voicePack.stop();
    this.speech.cancel();
    if (options.includeMetronome) {
      this.stopMetronome();
    }
  }

  destroy(): void {
    this.stopAll({ includeMetronome: true });
    if (this.audioSessionIdleTimerId !== null) {
      clearTimeout(this.audioSessionIdleTimerId);
      this.audioSessionIdleTimerId = null;
    }
    this.onHealthChange = null;
    for (const unbind of this.unbindListeners) {
      unbind();
    }
    this.unbindListeners = [];
    this.speech.destroy();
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

  unlockAudio(): boolean {
    let audioOk = false;
    this.#syncAudioSession();
    if (this.capabilities.audioSupported && this.capabilities.AudioCtx) {
      try {
        const ctx = this.#ensureAudioContext();
        if (!ctx) return false;
        const buffer = ctx.createBuffer(1, 1, 22050);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.onended = () => {
          try {
            source.disconnect();
          } catch {
            // Ignore
          }
        };
        source.start(0);
        this.audioUnlocked = true;
        audioOk = true;
        void this.voicePack.preloadEssentials(ctx, this.resolveVoicePackLang());
        this.onHealthChange?.();
      } catch {
        this.audioUnlocked = false;
      }
    }
    this.speech.prime(this.resolveVoicePackLang());
    return audioOk;
  }

  #playAudioCue(eventType: WorkoutEvent | string): boolean {
    if (!this.#canPlayChime(eventType)) return false;
    const notes = (AUDIO_PATTERNS as Record<string, readonly AudioNote[] | undefined>)[eventType];
    if (!notes) return false;
    try {
      const ctx = this.#ensureAudioContext();
      if (!ctx) return false;
      const gainMult = this.preferences.coachVolume === 'boost' ? 1.4 : 1;
      if (ctx.state !== 'running') {
        const requestedAt = Date.now();
        const voiceWillSpeak =
          this.preferences.voiceEnabled && this.preferences.coachStyle !== 'chime_only';
        void ctx
          .resume()
          .then(() => {
            if (
              !voiceWillSpeak &&
              (ctx.state as string) === 'running' &&
              Date.now() - requestedAt <= 250
            ) {
              playOscillatorNotes(ctx, notes, gainMult);
            }
          })
          .catch(() => {});
        return false;
      }
      playOscillatorNotes(ctx, notes, gainMult);
      return true;
    } catch {
      return false;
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

  getQueueState(): { activeEvent: string | null; queuedEvents: string[] } {
    return this.cueQueue.getQueueState();
  }

  testFeedback(): DispatchResult & { visualNotice: VisualNotice } {
    this.unlockAudio();
    const lang = this.resolveVoicePackLang();
    const { audioPlayed, voiceSpoken, vibrated } = this.cueQueue.enqueue(
      {
        eventType: 'TEST_FEEDBACK',
        chimeEvent: WORKOUT_EVENTS.KILOMETER_COMPLETED,
        hapticEvent: WORKOUT_EVENTS.WORKOUT_STARTED,
        clips: buildEventClipIds(WORKOUT_EVENTS.PACE_GUARDRAIL_ON, {}),
        text: buildSpeechText(WORKOUT_EVENTS.PACE_GUARDRAIL_ON, {}, lang),
        voiceGapBufferMs: 140,
      },
      { interrupt: true, priority: 4 }
    );

    const activeChannels: string[] = [];
    if (audioPlayed) activeChannels.push(lang === 'id' ? 'Bunyi' : 'Audio');
    if (voiceSpoken) activeChannels.push(lang === 'id' ? 'Suara' : 'Voice');
    if (vibrated) activeChannels.push(lang === 'id' ? 'Getar' : 'Haptic');

    return {
      audioPlayed,
      voiceSpoken,
      vibrated,
      visualNotice: {
        eventType: 'TEST_FEEDBACK',
        tone: activeChannels.length > 0 ? 'good' : 'warning',
        title: lang === 'id' ? 'Tes Notifikasi' : 'Notification Test',
        detail:
          activeChannels.length > 0
            ? lang === 'id'
              ? `Aktif: ${activeChannels.join(', ')}.`
              : `Active: ${activeChannels.join(', ')}.`
            : lang === 'id'
              ? 'Semua kanal nonaktif atau tidak didukung perangkat ini.'
              : 'All channels are off or unsupported on this device.',
      },
    };
  }

  playCountdownTick(step: number | string): void {
    let audioPlayed = false;
    if (this.preferences.audioEnabled || this.preferences.voiceEnabled) {
      this.#syncAudioSession(true);
    }
    if (
      this.preferences.audioEnabled &&
      this.capabilities.audioSupported &&
      this.capabilities.AudioCtx
    ) {
      try {
        const ctx = this.#ensureAudioContext();
        if (ctx && ctx.state === 'running') {
          const gainMult = this.preferences.coachVolume === 'boost' ? 1.4 : 1;
          playOscillatorNotes(
            ctx,
            [{ freq: 523.25, durationSec: 0.09, delaySec: 0, gain: 0.18 }],
            gainMult
          );
          audioPlayed = true;
        }
      } catch {
        // Ignore gracefully
      }
    }

    if (
      !this.cueQueue.hasActiveCue() &&
      this.preferences.voiceEnabled &&
      this.preferences.coachStyle !== 'chime_only'
    ) {
      const num = Number(step);
      const gen = this.cueQueue.getGeneration();
      const lang = this.resolveVoicePackLang();
      const ctx = this.#ensureAudioContext();
      const isValid = () => gen === this.cueQueue.getGeneration() && !this.cueQueue.hasActiveCue();
      const restoreSession = () => {
        if (!this.cueQueue.hasActiveCue() && !this.cueQueue.hasPendingCues()) {
          this.#syncAudioSession(false);
        }
      };
      if (ctx && Number.isInteger(num) && num >= 1 && num <= 3) {
        void this.voicePack
          .playSequence(ctx, lang, [`num_${num}`], audioPlayed ? 100 : 0, true, restoreSession)
          .then((ok) => {
            if (!ok) {
              if (isValid()) {
                this.speech.speakNow(String(step), lang, restoreSession, restoreSession);
              } else {
                restoreSession();
              }
            }
          });
      } else if (this.capabilities.speechSupported) {
        this.speech.scheduleSpeak(
          audioPlayed ? 120 : 0,
          isValid,
          String(step),
          lang,
          restoreSession,
          restoreSession
        );
      } else {
        restoreSession();
      }
    } else if (audioPlayed) {
      setTimeout(() => {
        if (!this.cueQueue.hasActiveCue() && !this.cueQueue.hasPendingCues()) {
          this.#syncAudioSession(false);
        }
      }, 220);
    }
    this.triggerHapticPulse(35);
  }

  announceLiveStatus(
    input: LiveStatusInput = {},
    options: { interrupt?: boolean } = {}
  ): LiveStatusResult {
    const interrupt = options.interrupt ?? true;
    if (interrupt) this.unlockAudio();
    const lang = this.resolveVoicePackLang();
    const isEffortOnly = this.preferences.coachStyle === 'effort_only';
    const effectiveInput: LiveStatusInput = isEffortOnly
      ? { ...input, currentPaceSecPerKm: null, averagePaceSecPerKm: null }
      : input;
    const { speech, detail } = buildLiveStatusSpeech(effectiveInput, lang);
    const clips = buildLiveStatusClipIds(effectiveInput);
    const { audioPlayed, voiceSpoken } = this.cueQueue.enqueue(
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
        title: lang === 'id' ? 'Status Sesi' : 'Live Status',
        detail,
      },
    };
  }

  triggerHapticPulse(durationMs = 30): boolean {
    if (!this.preferences.hapticEnabled || !this.capabilities.vibrationSupported) return false;
    try {
      return Boolean(navigator.vibrate(durationMs));
    } catch {
      return false;
    }
  }

  #triggerVibration(eventType: WorkoutEvent | string): boolean {
    if (!this.preferences.hapticEnabled || !this.capabilities.vibrationSupported) return false;
    const pattern = (HAPTIC_PATTERNS as Record<string, number[] | undefined>)[eventType];
    if (!pattern) return false;
    try {
      return Boolean(navigator.vibrate(pattern));
    } catch {
      return false;
    }
  }

  dispatch(eventType: WorkoutEvent | string, payload: SpeechPayload = {}): DispatchResult {
    const isEffortOnly = this.preferences.coachStyle === 'effort_only';
    if (isEffortOnly && PACE_COACHING_EVENTS.has(eventType)) {
      return { audioPlayed: false, voiceSpoken: false, vibrated: false, visualNotice: null };
    }
    const lang = this.resolveVoicePackLang();
    const interrupt = SYSTEM_INTERRUPT_EVENTS.has(eventType);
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
    const text = buildSpeechText(eventType, spokenPayload, lang);
    const { audioPlayed, voiceSpoken, vibrated } = this.cueQueue.enqueue(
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
    const visualNotice = buildVisualNotice(eventType, spokenPayload, lang);
    return { audioPlayed, voiceSpoken, vibrated, visualNotice };
  }
}
