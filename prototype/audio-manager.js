/**
 * Audio & Haptic Manager (Web Audio API, SpeechSynthesis API, Vibration API)
 * Handles 5 events:
 *   1. WORKOUT_STARTED
 *   2. KILOMETER_COMPLETED
 *   3. WORKOUT_PAUSED
 *   4. WORKOUT_RESUMED
 *   5. WORKOUT_FINISHED
 * Supports independent toggles and graceful visual fallbacks when APIs are unsupported.
 */

import { ACTIVITY_MODES, formatDurationSpeech } from './interval-guide.js';

export const WORKOUT_EVENTS = Object.freeze({
  WORKOUT_STARTED: 'WORKOUT_STARTED',
  KILOMETER_COMPLETED: 'KILOMETER_COMPLETED',
  WORKOUT_PAUSED: 'WORKOUT_PAUSED',
  WORKOUT_RESUMED: 'WORKOUT_RESUMED',
  WORKOUT_FINISHED: 'WORKOUT_FINISHED',
  PHASE_RUN: 'PHASE_RUN',
  PHASE_WALK: 'PHASE_WALK',
  PHASE_COOLDOWN: 'PHASE_COOLDOWN',
  COOLDOWN_HALFWAY: 'COOLDOWN_HALFWAY',
  COOLDOWN_COMPLETE: 'COOLDOWN_COMPLETE',
  GUIDE_COMPLETE: 'GUIDE_COMPLETE',
  BREATH_CHECK: 'BREATH_CHECK',
});

const AUDIO_PATTERNS = Object.freeze({
  [WORKOUT_EVENTS.WORKOUT_STARTED]: [
    { freq: 587.33, durationSec: 0.09, delaySec: 0, gain: 0.22 },
    { freq: 880.0, durationSec: 0.14, delaySec: 0.11, gain: 0.25 },
  ],
  [WORKOUT_EVENTS.KILOMETER_COMPLETED]: [
    { freq: 783.99, durationSec: 0.1, delaySec: 0, gain: 0.24 },
    { freq: 1046.5, durationSec: 0.16, delaySec: 0.13, gain: 0.28 },
  ],
  [WORKOUT_EVENTS.WORKOUT_PAUSED]: [
    { freq: 659.25, durationSec: 0.11, delaySec: 0, gain: 0.2 },
    { freq: 440.0, durationSec: 0.16, delaySec: 0.13, gain: 0.2 },
  ],
  [WORKOUT_EVENTS.WORKOUT_RESUMED]: [
    { freq: 440.0, durationSec: 0.09, delaySec: 0, gain: 0.2 },
    { freq: 659.25, durationSec: 0.14, delaySec: 0.11, gain: 0.24 },
  ],
  [WORKOUT_EVENTS.WORKOUT_FINISHED]: [
    { freq: 523.25, durationSec: 0.1, delaySec: 0, gain: 0.22 },
    { freq: 659.25, durationSec: 0.1, delaySec: 0.12, gain: 0.22 },
    { freq: 783.99, durationSec: 0.12, delaySec: 0.24, gain: 0.25 },
    { freq: 1046.5, durationSec: 0.24, delaySec: 0.38, gain: 0.28 },
  ],
  [WORKOUT_EVENTS.PHASE_RUN]: [
    { freq: 587.33, durationSec: 0.08, delaySec: 0, gain: 0.22 },
    { freq: 880.0, durationSec: 0.14, delaySec: 0.1, gain: 0.25 },
  ],
  [WORKOUT_EVENTS.PHASE_WALK]: [
    { freq: 659.25, durationSec: 0.1, delaySec: 0, gain: 0.2 },
    { freq: 523.25, durationSec: 0.16, delaySec: 0.12, gain: 0.22 },
  ],
  [WORKOUT_EVENTS.PHASE_COOLDOWN]: [
    { freq: 523.25, durationSec: 0.11, delaySec: 0, gain: 0.18 },
    { freq: 659.25, durationSec: 0.12, delaySec: 0.13, gain: 0.18 },
    { freq: 783.99, durationSec: 0.2, delaySec: 0.27, gain: 0.2 },
  ],
  [WORKOUT_EVENTS.COOLDOWN_HALFWAY]: [
    { freq: 659.25, durationSec: 0.14, delaySec: 0, gain: 0.18 },
  ],
  [WORKOUT_EVENTS.COOLDOWN_COMPLETE]: [
    { freq: 523.25, durationSec: 0.09, delaySec: 0, gain: 0.22 },
    { freq: 659.25, durationSec: 0.09, delaySec: 0.11, gain: 0.22 },
    { freq: 783.99, durationSec: 0.2, delaySec: 0.22, gain: 0.25 },
  ],
  [WORKOUT_EVENTS.GUIDE_COMPLETE]: [
    { freq: 523.25, durationSec: 0.09, delaySec: 0, gain: 0.22 },
    { freq: 659.25, durationSec: 0.09, delaySec: 0.11, gain: 0.22 },
    { freq: 783.99, durationSec: 0.2, delaySec: 0.22, gain: 0.25 },
  ],
  [WORKOUT_EVENTS.BREATH_CHECK]: [
    { freq: 523.25, durationSec: 0.09, delaySec: 0, gain: 0.17 },
    { freq: 659.25, durationSec: 0.13, delaySec: 0.12, gain: 0.17 },
  ],
});

const HAPTIC_PATTERNS = Object.freeze({
  [WORKOUT_EVENTS.WORKOUT_STARTED]: [80],
  [WORKOUT_EVENTS.KILOMETER_COMPLETED]: [90, 70, 90],
  [WORKOUT_EVENTS.WORKOUT_PAUSED]: [140],
  [WORKOUT_EVENTS.WORKOUT_RESUMED]: [70],
  [WORKOUT_EVENTS.WORKOUT_FINISHED]: [120, 80, 220],
  [WORKOUT_EVENTS.PHASE_RUN]: [70, 50, 70],
  [WORKOUT_EVENTS.PHASE_WALK]: [180],
  [WORKOUT_EVENTS.PHASE_COOLDOWN]: [120, 80, 120],
  [WORKOUT_EVENTS.COOLDOWN_HALFWAY]: [60],
  [WORKOUT_EVENTS.COOLDOWN_COMPLETE]: [100, 70, 180],
  [WORKOUT_EVENTS.GUIDE_COMPLETE]: [100, 70, 180],
  [WORKOUT_EVENTS.BREATH_CHECK]: [50],
});

const NOVELTY_VOICE_NAMES = new Set([
  'albert',
  'bad news',
  'bahh',
  'bells',
  'boing',
  'bubbles',
  'cellos',
  'eddy',
  'flo',
  'fred',
  'good news',
  'grandma',
  'grandpa',
  'jester',
  'junior',
  'kathy',
  'organ',
  'princess',
  'ralph',
  'reed',
  'rocko',
  'sandy',
  'shelley',
  'superstar',
  'trinoids',
  'whisper',
  'wobble',
  'zarvox',
]);

const PREFERRED_ENGLISH_VOICE_PATTERNS = [
  'siri',
  'enhanced',
  'premium',
  'natural',
  'samantha',
  'ava',
  'allison',
  'alex',
  'daniel',
  'karen',
  'moira',
  'tessa',
  'google us english',
  'google uk english',
  'aria',
  'guy',
  'jenny',
];

function isNoveltyVoice(name = '') {
  const lower = String(name).toLowerCase();
  for (const novelty of NOVELTY_VOICE_NAMES) {
    if (lower === novelty || lower.startsWith(`${novelty} (`) || lower.includes(novelty)) {
      return true;
    }
  }
  return false;
}

/**
 * Selects the clearest English voice available, filtering out novelty/robotic OS voices.
 */
export function selectBestEnglishVoice(voices = []) {
  if (!Array.isArray(voices) || voices.length === 0) return null;

  const englishVoices = voices.filter(
    (v) => v && typeof v.lang === 'string' && /^en([-_]|$)/i.test(v.lang)
  );
  if (englishVoices.length === 0) return null;

  const clearVoices = englishVoices.filter((v) => !isNoveltyVoice(v.name));
  const candidates = clearVoices.length > 0 ? clearVoices : englishVoices;

  let bestVoice = null;
  let bestScore = -Infinity;

  for (const voice of candidates) {
    let score = 0;
    const nameLower = String(voice.name || '').toLowerCase();
    const langLower = String(voice.lang || '').toLowerCase();

    if (langLower === 'en-us' || langLower === 'en_us') score += 20;
    else if (langLower === 'en-gb' || langLower === 'en_gb') score += 12;

    if (voice.localService) score += 15;
    if (voice.default) score += 5;

    for (let i = 0; i < PREFERRED_ENGLISH_VOICE_PATTERNS.length; i += 1) {
      if (nameLower.includes(PREFERRED_ENGLISH_VOICE_PATTERNS[i])) {
        score += 40 - i;
        break;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestVoice = voice;
    }
  }

  return bestVoice;
}

export function getAudioCueDurationMs(eventType) {
  const notes = AUDIO_PATTERNS[eventType];
  if (!Array.isArray(notes) || notes.length === 0) return 0;
  let maxEndSec = 0;
  for (const note of notes) {
    const endSec = (note.delaySec || 0) + (note.durationSec || 0);
    if (endSec > maxEndSec) maxEndSec = endSec;
  }
  return Math.ceil(maxEndSec * 1000);
}

function formatPaceSpeech(secPerKm) {
  if (!Number.isFinite(secPerKm) || secPerKm <= 0) {
    return '';
  }
  const totalSec = Math.round(secPerKm);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const minLabel = mins === 1 ? 'minute' : 'minutes';
  if (secs === 0) {
    return `${mins} ${minLabel} per kilometer`;
  }
  const secLabel = secs === 1 ? 'second' : 'seconds';
  return `${mins} ${minLabel} ${secs} ${secLabel} per kilometer`;
}

export function buildSpeechText(eventType, payload = {}) {
  switch (eventType) {
    case WORKOUT_EVENTS.WORKOUT_STARTED: {
      if (payload.activityMode === ACTIVITY_MODES.RUN_WALK && payload.initialPhase) {
        const durText = formatDurationSpeech(payload.durationSec || 60);
        return payload.initialPhase === 'walk'
          ? `Workout started. Walk, ${durText}.`
          : `Workout started. Run, ${durText}.`;
      }
      if (payload.activityMode === ACTIVITY_MODES.WALK) {
        return 'Walk started.';
      }
      return 'Workout started.';
    }
    case WORKOUT_EVENTS.PHASE_RUN: {
      const durText = formatDurationSpeech(payload.durationSec || 60);
      return `Round ${payload.round ?? 1}. Run, ${durText}.`;
    }
    case WORKOUT_EVENTS.PHASE_WALK: {
      const durText = formatDurationSpeech(payload.durationSec || 60);
      return `Time to walk, ${durText}. Relax.`;
    }
    case WORKOUT_EVENTS.PHASE_COOLDOWN: {
      const durText = formatDurationSpeech(payload.durationSec || 120);
      return `Cool down, ${durText}. Walk slow and relax.`;
    }
    case WORKOUT_EVENTS.COOLDOWN_HALFWAY: {
      const remText = formatDurationSpeech(payload.remainingSec || 60);
      return `${remText} left. Keep walking slow.`;
    }
    case WORKOUT_EVENTS.COOLDOWN_COMPLETE:
      return 'Cool down complete. Great work! Hold finish to save.';
    case WORKOUT_EVENTS.GUIDE_COMPLETE:
      return 'All rounds complete. Great work! Hold finish to save.';
    case WORKOUT_EVENTS.BREATH_CHECK:
      return 'Breath check. Can you talk easy? Slow down if it feels hard.';
    case WORKOUT_EVENTS.KILOMETER_COMPLETED: {
      const km = payload.lapNumber ?? 1;
      const paceText = formatPaceSpeech(payload.splitPaceSecPerKm);
      return paceText
        ? `Kilometer ${km} completed. Pace, ${paceText}.`
        : `Kilometer ${km} completed.`;
    }
    case WORKOUT_EVENTS.WORKOUT_PAUSED:
      return 'Workout paused.';
    case WORKOUT_EVENTS.WORKOUT_RESUMED:
      return 'Workout resumed.';
    case WORKOUT_EVENTS.WORKOUT_FINISHED: {
      const distKm = ((payload.distanceMeters || 0) / 1000).toFixed(2);
      const unit = distKm === '1.00' ? 'kilometer' : 'kilometers';
      const avgPaceText = formatPaceSpeech(payload.averagePaceSecPerKm);
      return avgPaceText
        ? `Workout finished. Total distance, ${distKm} ${unit}. Average pace, ${avgPaceText}.`
        : `Workout finished. Total distance, ${distKm} ${unit}.`;
    }
    default:
      return '';
  }
}

function buildVisualNotice(eventType, payload = {}) {
  switch (eventType) {
    case WORKOUT_EVENTS.WORKOUT_STARTED:
      return {
        eventType,
        tone: 'good',
        title:
          payload.activityMode === ACTIVITY_MODES.WALK
            ? 'Walk Started'
            : payload.activityMode === ACTIVITY_MODES.RUN_WALK
              ? 'Run-Walk Started'
              : 'Workout Started',
        detail:
          payload.activityMode === ACTIVITY_MODES.RUN_WALK && payload.initialPhase
            ? `Starting with ${payload.initialPhase.toUpperCase()} (${formatDurationSpeech(payload.durationSec || 60)}).`
            : 'GPS recording is active.',
      };
    case WORKOUT_EVENTS.PHASE_RUN:
      return {
        eventType,
        tone: 'good',
        title: `Round ${payload.round ?? 1} — RUN`,
        detail: `Time to run for ${formatDurationSpeech(payload.durationSec || 60)}.`,
      };
    case WORKOUT_EVENTS.PHASE_WALK:
      return {
        eventType,
        tone: 'good',
        title: `Round ${payload.round ?? 1} — WALK`,
        detail: `Walk for ${formatDurationSpeech(payload.durationSec || 60)} and catch your breath.`,
      };
    case WORKOUT_EVENTS.PHASE_COOLDOWN:
      return {
        eventType,
        tone: 'good',
        title: 'Cool Down Started',
        detail: `Walk slowly for ${formatDurationSpeech(payload.durationSec || 120)} to relax.`,
      };
    case WORKOUT_EVENTS.COOLDOWN_HALFWAY:
      return {
        eventType,
        tone: 'good',
        title: 'Cool Down Halfway',
        detail: `${formatDurationSpeech(payload.remainingSec || 60)} left. Keep walking easy.`,
      };
    case WORKOUT_EVENTS.COOLDOWN_COMPLETE:
      return {
        eventType,
        tone: 'good',
        title: 'Cool Down Complete',
        detail: 'Great work! Hold finish when ready to save.',
      };
    case WORKOUT_EVENTS.GUIDE_COMPLETE:
      return {
        eventType,
        tone: 'good',
        title: 'All Rounds Complete',
        detail: 'Great work! Hold finish when ready to save.',
      };
    case WORKOUT_EVENTS.BREATH_CHECK:
      return {
        eventType,
        tone: 'good',
        title: 'Talk Test Check-In',
        detail: 'Try speaking one full sentence. Slow down if gasping.',
      };
    case WORKOUT_EVENTS.KILOMETER_COMPLETED: {
      const km = payload.lapNumber ?? 1;
      const paceLabel = payload.splitPaceLabel || '--:--';
      return {
        eventType,
        tone: 'good',
        title: `KM ${km} Completed`,
        detail: `Split pace ${paceLabel} /km`,
      };
    }
    case WORKOUT_EVENTS.WORKOUT_PAUSED:
      return {
        eventType,
        tone: 'warning',
        title: 'Workout Paused',
        detail: 'Movement is not counted while paused.',
      };
    case WORKOUT_EVENTS.WORKOUT_RESUMED:
      return {
        eventType,
        tone: 'good',
        title: 'Workout Resumed',
        detail: 'New route segment started.',
      };
    case WORKOUT_EVENTS.WORKOUT_FINISHED: {
      const distKm = ((payload.distanceMeters || 0) / 1000).toFixed(2);
      return {
        eventType,
        tone: 'good',
        title: 'Workout Finished',
        detail: `Total distance ${distKm} km.`,
      };
    }
    default:
      return null;
  }
}

export class AudioHapticManager {
  constructor() {
    this.audioCtx = null;
    this.audioUnlocked = false;
    this.speechPrimed = false;
    this.voices = [];
    this.pendingSpeakTimerId = null;
    this.activeUtterance = null;
    this.speechQueue = [];
    this.speechSpeaking = false;
    this.speechWatchdogId = null;
    this.preferences = {
      audioEnabled: true,
      voiceEnabled: true,
      hapticEnabled: true,
    };
    this.capabilities = this.#detectCapabilities();
    this.#bindVoicesListener();
  }

  #detectCapabilities() {
    const hasWindow = typeof window !== 'undefined';
    const hasNavigator = typeof navigator !== 'undefined';

    const AudioCtx = hasWindow
      ? window.AudioContext || window.webkitAudioContext || null
      : null;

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

  #bindVoicesListener() {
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

  getCapabilities() {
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

  getPreferences() {
    return { ...this.preferences };
  }

  setPreferences(nextPrefs) {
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
    };
  }

  /**
   * Must be invoked directly inside a user gesture handler (click/pointerdown)
   * to unlock mobile Web Audio & prime SpeechSynthesis autoplay policies.
   */
  unlockAudio() {
    let audioOk = false;
    if (this.capabilities.audioSupported) {
      try {
        if (!this.audioCtx) {
          const Ctx = this.capabilities.AudioCtx;
          this.audioCtx = new Ctx();
        }
        if (this.audioCtx.state === 'suspended') {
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

  #playAudioCue(eventType) {
    if (!this.preferences.audioEnabled || !this.capabilities.audioSupported) {
      return false;
    }
    const notes = AUDIO_PATTERNS[eventType];
    if (!notes) return false;

    try {
      if (!this.audioCtx) {
        const Ctx = this.capabilities.AudioCtx;
        this.audioCtx = new Ctx();
      }
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }

      const now = this.audioCtx.currentTime;
      for (const note of notes) {
        const osc = this.audioCtx.createOscillator();
        const gainNode = this.audioCtx.createGain();
        const startAt = now + note.delaySec;
        const stopAt = startAt + note.durationSec;

        osc.type = 'sine';
        osc.frequency.setValueAtTime(note.freq, startAt);

        gainNode.gain.setValueAtTime(0.0001, startAt);
        gainNode.gain.exponentialRampToValueAtTime(note.gain, startAt + 0.015);
        gainNode.gain.exponentialRampToValueAtTime(0.0001, stopAt);

        osc.connect(gainNode);
        gainNode.connect(this.audioCtx.destination);

        osc.start(startAt);
        osc.stop(stopAt + 0.02);
      }
      return true;
    } catch {
      return false;
    }
  }

  #selectPreferredVoice() {
    if (!this.voices || this.voices.length === 0) {
      try {
        this.voices = window.speechSynthesis.getVoices() || [];
      } catch {
        this.voices = [];
      }
    }
    return selectBestEnglishVoice(this.voices);
  }

  #clearSpeechWatchdog() {
    if (this.speechWatchdogId !== null) {
      clearTimeout(this.speechWatchdogId);
      this.speechWatchdogId = null;
    }
  }

  #speakNow(text) {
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
      this.speechWatchdogId = setTimeout(finishUtterance, 9000);
      synth.speak(utterance);
    } catch {
      this.activeUtterance = null;
      this.speechSpeaking = false;
      this.#clearSpeechWatchdog();
    }
  }

  #pumpSpeechQueue() {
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

  #speakTextDirect(text, delayMs = 0, { interrupt = true } = {}) {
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

  #speakAnnouncement(eventType, payload, delayMs = 0, options = {}) {
    const text = buildSpeechText(eventType, payload);
    return this.#speakTextDirect(text, delayMs, options);
  }

  testFeedback() {
    this.unlockAudio();
    const audioPlayed = this.#playAudioCue(WORKOUT_EVENTS.KILOMETER_COMPLETED);
    const voiceDelayMs = audioPlayed
      ? getAudioCueDurationMs(WORKOUT_EVENTS.KILOMETER_COMPLETED) + 140
      : 0;
    const voiceSpoken = this.#speakTextDirect(
      'Audio and voice check. Ready to run.',
      voiceDelayMs
    );
    const vibrated = this.#triggerVibration(WORKOUT_EVENTS.WORKOUT_STARTED);

    const activeChannels = [];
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

  playCountdownTick(step) {
    let audioPlayed = false;
    if (this.preferences.audioEnabled && this.capabilities.audioSupported) {
      try {
        if (!this.audioCtx) {
          const Ctx = this.capabilities.AudioCtx;
          this.audioCtx = new Ctx();
        }
        if (this.audioCtx.state === 'suspended') {
          this.audioCtx.resume().catch(() => {});
        }
        const now = this.audioCtx.currentTime;
        const osc = this.audioCtx.createOscillator();
        const gainNode = this.audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(523.25, now);
        gainNode.gain.setValueAtTime(0.0001, now);
        gainNode.gain.exponentialRampToValueAtTime(0.18, now + 0.01);
        gainNode.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
        osc.connect(gainNode);
        gainNode.connect(this.audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.11);
        audioPlayed = true;
      } catch {
        // Ignore gracefully
      }
    }

    if (this.preferences.voiceEnabled && this.capabilities.speechSupported) {
      this.#speakTextDirect(String(step), audioPlayed ? 120 : 0);
    }
    this.triggerHapticPulse(35);
  }

  announceLiveStatus({
    distanceMeters = 0,
    currentPaceSecPerKm = null,
    averagePaceSecPerKm = null,
    isPaused = false,
    activityMode = ACTIVITY_MODES.RUN,
    intervalPhase = null,
    phaseRemainingSec = null,
    steps = null,
  } = {}) {
    this.unlockAudio();
    const distKm = (Math.max(0, distanceMeters) / 1000).toFixed(2);
    const unit = distKm === '1.00' ? 'kilometer' : 'kilometers';

    let speech = `Distance, ${distKm} ${unit}.`;
    if (isPaused) {
      speech = `Workout paused. Distance, ${distKm} ${unit}.`;
    } else if (
      activityMode === ACTIVITY_MODES.RUN_WALK &&
      intervalPhase &&
      intervalPhase !== 'complete' &&
      Number.isFinite(phaseRemainingSec)
    ) {
      const phaseWord =
        intervalPhase === 'cooldown'
          ? 'Cooling down'
          : intervalPhase === 'walk'
            ? 'Walking'
            : 'Running';
      const remSpeech = formatDurationSpeech(phaseRemainingSec);
      const currentText = formatPaceSpeech(currentPaceSecPerKm);
      speech = currentText
        ? `${phaseWord}, ${remSpeech} left. Distance, ${distKm} ${unit}. Current pace, ${currentText}.`
        : `${phaseWord}, ${remSpeech} left. Distance, ${distKm} ${unit}.`;
    } else {
      const currentText = formatPaceSpeech(currentPaceSecPerKm);
      const avgText = formatPaceSpeech(averagePaceSecPerKm);
      const stepsText =
        activityMode === ACTIVITY_MODES.WALK && Number.isFinite(steps)
          ? ` ${steps} steps.`
          : '';
      if (currentText) {
        speech = `Distance, ${distKm} ${unit}. Current pace, ${currentText}.${stepsText}`;
      } else if (avgText) {
        speech = `Distance, ${distKm} ${unit}. Average pace, ${avgText}.${stepsText}`;
      } else if (stepsText) {
        speech = `Distance, ${distKm} ${unit}.${stepsText}`;
      }
    }

    const paceDisplaySec = isPaused
      ? averagePaceSecPerKm
      : currentPaceSecPerKm || averagePaceSecPerKm;
    let paceShort = null;
    if (Number.isFinite(paceDisplaySec) && paceDisplaySec > 0 && paceDisplaySec <= 3600) {
      const totalSec = Math.round(paceDisplaySec);
      const m = Math.floor(totalSec / 60);
      const s = totalSec % 60;
      paceShort = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }

    const audioPlayed = this.#playAudioCue(WORKOUT_EVENTS.WORKOUT_RESUMED);
    const voiceDelayMs = audioPlayed
      ? getAudioCueDurationMs(WORKOUT_EVENTS.WORKOUT_RESUMED) + 120
      : 0;
    const voiceSpoken = this.#speakTextDirect(speech, voiceDelayMs);
    this.triggerHapticPulse(30);

    return {
      audioPlayed,
      voiceSpoken,
      visualNotice: {
        eventType: 'LIVE_STATUS',
        tone: isPaused ? 'warning' : 'good',
        title: 'Live Status',
        detail: paceShort ? `${distKm} km • ${paceShort} /km` : `${distKm} km`,
      },
    };
  }

  /**
   * Triggers a brief tactile vibration when haptic feedback is enabled & supported.
   */
  triggerHapticPulse(durationMs = 30) {
    if (!this.preferences.hapticEnabled || !this.capabilities.vibrationSupported) {
      return false;
    }
    try {
      return Boolean(navigator.vibrate(durationMs));
    } catch {
      return false;
    }
  }

  #triggerVibration(eventType) {
    if (!this.preferences.hapticEnabled || !this.capabilities.vibrationSupported) {
      return false;
    }
    const pattern = HAPTIC_PATTERNS[eventType];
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
  dispatch(eventType, payload = {}) {
    const audioPlayed = this.#playAudioCue(eventType);
    // Wait until chime finishes (+140ms buffer) so beep and voice never overlap
    const voiceDelayMs = audioPlayed ? getAudioCueDurationMs(eventType) + 140 : 0;
    const queuedEvents = new Set([
      WORKOUT_EVENTS.KILOMETER_COMPLETED,
      WORKOUT_EVENTS.PHASE_RUN,
      WORKOUT_EVENTS.PHASE_WALK,
      WORKOUT_EVENTS.PHASE_COOLDOWN,
      WORKOUT_EVENTS.COOLDOWN_HALFWAY,
      WORKOUT_EVENTS.BREATH_CHECK,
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
