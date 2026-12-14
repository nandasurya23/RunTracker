import {
  selectBestEnglishVoice,
  selectBestIndonesianVoice,
} from './audio-cues';
import type { VoicePackLang } from './audio-voice-pack';

/**
 * Manages browser Web Speech Synthesis (`window.speechSynthesis`) with:
 * - Lazy voice list loading & `voiceschanged` listener cleanup
 * - iOS/Safari silent priming
 * - 9s stalled-utterance watchdog
 * - Tracked `lastCancelMs` to prevent Chromium cancel->speak truncation bugs
 */
export class SpeechSynthesisController {
  private supported: boolean;
  private primed = false;
  private voices: SpeechSynthesisVoice[] = [];
  private activeUtterance: SpeechSynthesisUtterance | null = null;
  private speaking = false;
  private watchdogId: ReturnType<typeof setTimeout> | null = null;
  private pendingSpeakTimerId: ReturnType<typeof setTimeout> | null = null;
  private lastCancelMs = 0;
  private unbindVoices: (() => void) | null = null;

  constructor(supported: boolean) {
    this.supported = supported;
    this.#bindVoicesListener();
  }

  isSupported(): boolean {
    return this.supported;
  }

  isSpeaking(): boolean {
    return this.speaking;
  }

  refreshVoicesIfEmpty(): void {
    if (!this.supported || this.voices.length > 0 || typeof window === 'undefined') return;
    try {
      this.voices = window.speechSynthesis.getVoices() || [];
    } catch {
      this.voices = [];
    }
  }

  recoverIfStalled(onRecovered: () => void): void {
    if (!this.supported || typeof window === 'undefined') return;
    try {
      const synth = window.speechSynthesis;
      if (synth.paused) synth.resume();
      if (this.speaking && !synth.speaking && !synth.pending && this.pendingSpeakTimerId === null) {
        this.speaking = false;
        this.activeUtterance = null;
        this.#clearWatchdog();
        onRecovered();
      }
    } catch {
      // Ignore
    }
  }

  getLastCancelMs(): number {
    return this.lastCancelMs;
  }

  #bindVoicesListener(): void {
    if (!this.supported || typeof window === 'undefined') return;
    const loadVoices = () => {
      try {
        this.voices = window.speechSynthesis.getVoices() || [];
      } catch {
        this.voices = [];
      }
    };
    loadVoices();
    const synth = window.speechSynthesis;
    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', loadVoices);
      this.unbindVoices = () => synth.removeEventListener('voiceschanged', loadVoices);
    } else if ('onvoiceschanged' in synth) {
      synth.onvoiceschanged = loadVoices;
      this.unbindVoices = () => {
        if (synth.onvoiceschanged === loadVoices) synth.onvoiceschanged = null;
      };
    }
  }

  prime(lang: VoicePackLang): void {
    if (!this.supported || this.primed || typeof window === 'undefined') return;
    try {
      const synth = window.speechSynthesis;
      if (synth.paused) synth.resume();
      const preferredVoice = this.#selectPreferredVoice(lang);
      const primer = new window.SpeechSynthesisUtterance(' ');
      primer.lang = preferredVoice?.lang || (lang === 'id' ? 'id-ID' : 'en-US');
      primer.volume = 0;
      primer.rate = 10;
      if (preferredVoice) primer.voice = preferredVoice;
      synth.speak(primer);
      this.primed = true;
    } catch {
      // Ignore gracefully
    }
  }

  #selectPreferredVoice(lang: VoicePackLang): SpeechSynthesisVoice | null {
    if (!this.supported) return null;
    if (!this.voices || this.voices.length === 0) {
      try {
        this.voices = window.speechSynthesis.getVoices() || [];
      } catch {
        this.voices = [];
      }
    }
    if (lang === 'id') {
      return selectBestIndonesianVoice(this.voices) ?? selectBestEnglishVoice(this.voices);
    }
    return selectBestEnglishVoice(this.voices);
  }

  #clearWatchdog(): void {
    if (this.watchdogId !== null) {
      clearTimeout(this.watchdogId);
      this.watchdogId = null;
    }
  }

  clearPendingTimer(): void {
    if (this.pendingSpeakTimerId !== null) {
      clearTimeout(this.pendingSpeakTimerId);
      this.pendingSpeakTimerId = null;
    }
  }

  scheduleSpeak(delayMs: number, isStillValid: () => boolean, text: string, lang: VoicePackLang, onDone?: () => void): void {
    const cancelGapMs = Math.max(0, 60 - (Date.now() - this.lastCancelMs));
    const effectiveDelay = Math.max(delayMs, cancelGapMs);
    if (effectiveDelay > 0) {
      this.speaking = true;
      this.clearPendingTimer();
      this.pendingSpeakTimerId = setTimeout(() => {
        this.pendingSpeakTimerId = null;
        if (!isStillValid()) return;
        this.speakNow(text, lang, onDone);
      }, effectiveDelay);
    } else {
      this.speakNow(text, lang, onDone);
    }
  }

  speakNow(text: string, lang: VoicePackLang, onDone?: () => void): void {
    if (!this.supported) {
      onDone?.();
      return;
    }
    try {
      const preferredVoice = this.#selectPreferredVoice(lang);
      const synth = window.speechSynthesis;
      if (synth.paused) {
        synth.resume();
      }

      const utterance = new window.SpeechSynthesisUtterance(text);
      utterance.lang = preferredVoice?.lang || (lang === 'id' ? 'id-ID' : 'en-US');
      utterance.rate = 0.95;
      utterance.pitch = 1.0;
      utterance.volume = 1.0;

      if (preferredVoice) {
        utterance.voice = preferredVoice;
      }

      this.speaking = true;
      this.activeUtterance = utterance;

      let settled = false;
      const finishUtterance = () => {
        if (settled || this.activeUtterance !== utterance) return;
        settled = true;
        this.activeUtterance = null;
        this.speaking = false;
        this.#clearWatchdog();
        onDone?.();
      };

      utterance.onend = finishUtterance;
      utterance.onerror = finishUtterance;

      this.#clearWatchdog();
      this.watchdogId = setTimeout(() => {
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
      this.speaking = false;
      this.#clearWatchdog();
      onDone?.();
    }
  }

  cancel(): void {
    this.clearPendingTimer();
    this.#clearWatchdog();
    this.activeUtterance = null;
    this.speaking = false;
    if (this.supported && typeof window !== 'undefined') {
      try {
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
          window.speechSynthesis.cancel();
          this.lastCancelMs = Date.now();
        }
      } catch {
        // Ignore gracefully
      }
    }
  }

  destroy(): void {
    this.cancel();
    if (this.unbindVoices) {
      this.unbindVoices();
      this.unbindVoices = null;
    }
  }
}
