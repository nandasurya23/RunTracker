/**
 * Web Audio Cadence Metronome (140–210 SPM) — zero external dependencies, 100% offline.
 * Uses a lookahead AudioContext scheduler so beat intervals stay rock-solid without JS drift.
 * Supports Continuous mode or Music-Friendly `km_check` (20s rhythm check every 1 KM).
 */

export type MetronomeMode = 'continuous' | 'km_check';

export interface CadenceMetronomeConfig {
  enabled: boolean;
  spm: number;
  mode: MetronomeMode;
  checkDurationSec: number;
}

export const METRONOME_PRESET_SPMS = [165, 170, 175, 180] as const;

export const METRONOME_PACE_PRESETS = [
  { id: 'easy', labelEn: 'Easy 7:00', labelId: 'Santai 7:00', paceSecPerKm: 420, spm: 166 },
  { id: 'steady', labelEn: 'Steady 6:00', labelId: 'Stabil 6:00', paceSecPerKm: 360, spm: 172 },
  { id: 'tempo', labelEn: 'Tempo 5:00', labelId: 'Tempo 5:00', paceSecPerKm: 300, spm: 178 },
  { id: 'fast', labelEn: 'Fast 4:00', labelId: 'Cepat 4:00', paceSecPerKm: 240, spm: 184 },
] as const;

/**
 * Recommends a practical running cadence (SPM) matched to target pace (sec/km).
 * Reference curve: 6:00/km -> 172 SPM, ±1 SPM per 10s/km faster/slower, clamped 150–196 SPM.
 */
export function suggestCadenceSpmForPace(paceSecPerKm: number): number {
  if (!Number.isFinite(paceSecPerKm) || paceSecPerKm <= 0) return DEFAULT_METRONOME_CONFIG.spm;
  const raw = Math.round(172 + (360 - paceSecPerKm) / 10);
  return Math.max(150, Math.min(196, raw));
}

export const DEFAULT_METRONOME_CONFIG: Readonly<CadenceMetronomeConfig> = Object.freeze({
  enabled: false,
  spm: 175,
  mode: 'km_check',
  checkDurationSec: 20,
});

export function normalizeMetronomeConfig(
  partial: Partial<CadenceMetronomeConfig> | null | undefined,
  base: Readonly<CadenceMetronomeConfig> = DEFAULT_METRONOME_CONFIG
): CadenceMetronomeConfig {
  const spmRaw = Number(partial?.spm);
  const spm = Number.isFinite(spmRaw)
    ? Math.max(140, Math.min(210, Math.round(spmRaw)))
    : base.spm;
  const durRaw = Number(partial?.checkDurationSec);
  const checkDurationSec = Number.isFinite(durRaw)
    ? Math.max(10, Math.min(60, Math.round(durRaw)))
    : base.checkDurationSec;
  const mode: MetronomeMode =
    partial?.mode === 'continuous' || partial?.mode === 'km_check' ? partial.mode : base.mode;
  return {
    enabled: typeof partial?.enabled === 'boolean' ? partial.enabled : base.enabled,
    spm,
    mode,
    checkDurationSec,
  };
}

export class CadenceMetronome {
  private config: CadenceMetronomeConfig = { ...DEFAULT_METRONOME_CONFIG };
  private timerId: ReturnType<typeof setInterval> | null = null;
  private burstStopTimerId: ReturnType<typeof setTimeout> | null = null;
  private lastResumeAttemptMs = 0;
  private nextBeatTimeSec = 0;
  private beatCount = 0;
  private running = false;
  private volumeMultiplier = 1.0;
  private ducked = false;
  private sessionGain: GainNode | null = null;
  private getAudioCtx: (() => AudioContext | null) | null = null;

  setVolumeMultiplier(multiplier: number): void {
    if (Number.isFinite(multiplier) && multiplier > 0) {
      this.volumeMultiplier = Math.max(0.5, Math.min(1.6, multiplier));
    }
  }

  /**
   * Ducks metronome volume while Voice Coach announcements play so beats never overpower speech.
   */
  setDucked(ducked: boolean): void {
    this.ducked = ducked;
    if (this.sessionGain) {
      try {
        const ctx = this.getAudioCtx?.();
        const target = ducked ? 0.25 : 1.0;
        if (ctx) {
          this.sessionGain.gain.setTargetAtTime(target, ctx.currentTime, 0.02);
        } else {
          this.sessionGain.gain.value = target;
        }
      } catch {
        // Ignore
      }
    }
  }

  getConfig(): CadenceMetronomeConfig {
    return { ...this.config };
  }

  isRunning(): boolean {
    return this.running;
  }

  setConfig(next: Partial<CadenceMetronomeConfig>): CadenceMetronomeConfig {
    this.config = normalizeMetronomeConfig(next, this.config);
    if (!this.config.enabled && this.running) {
      this.stop();
    }
    return this.getConfig();
  }

  startContinuous(getAudioCtx: () => AudioContext | null): void {
    if (!this.config.enabled || this.config.mode !== 'continuous') {
      this.stop();
      return;
    }
    this.#startScheduler(getAudioCtx, null);
  }

  /**
   * Plays a timed rhythm check (e.g. 20 seconds after a 1 KM split) then stops cleanly.
   */
  triggerBurst(getAudioCtx: () => AudioContext | null, durationSec = this.config.checkDurationSec): void {
    if (!this.config.enabled) return;
    this.#startScheduler(getAudioCtx, Math.max(5, durationSec) * 1000);
  }

  /**
   * Previews the cadence click without mutating enabled/mode configuration (P1-4).
   */
  previewBurst(getAudioCtx: () => AudioContext | null, durationSec = 6): void {
    this.#startScheduler(getAudioCtx, Math.max(3, Math.min(15, durationSec)) * 1000);
  }

  stop(): void {
    this.running = false;
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.burstStopTimerId !== null) {
      clearTimeout(this.burstStopTimerId);
      this.burstStopTimerId = null;
    }
    if (this.sessionGain) {
      try {
        this.sessionGain.gain.value = 0;
        this.sessionGain.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.sessionGain = null;
    }
    this.getAudioCtx = null;
  }

  #startScheduler(getAudioCtx: () => AudioContext | null, autoStopAfterMs: number | null): void {
    const ctx = getAudioCtx();
    if (!ctx) return;

    this.stop();
    this.getAudioCtx = getAudioCtx;
    this.running = true;
    this.beatCount = 0;
    this.nextBeatTimeSec = ctx.currentTime + 0.06;
    try {
      const sg = ctx.createGain();
      sg.gain.value = this.ducked ? 0.25 : 1.0;
      sg.connect(ctx.destination);
      this.sessionGain = sg;
    } catch {
      this.sessionGain = null;
    }

    this.timerId = setInterval(() => this.#scheduleAhead(), 50);
    this.#scheduleAhead();

    if (autoStopAfterMs !== null) {
      this.burstStopTimerId = setTimeout(() => {
        this.stop();
      }, autoStopAfterMs);
    }
  }

  #scheduleAhead(): void {
    if (!this.running || !this.getAudioCtx) return;
    const ctx = this.getAudioCtx();
    if (!ctx) return;
    if (ctx.state !== 'running') {
      // Throttle resume attempts to at most once every 2s so suspended/interrupted contexts don't burn battery at 20 Hz
      const nowMs = Date.now();
      if (nowMs - this.lastResumeAttemptMs >= 2000) {
        this.lastResumeAttemptMs = nowMs;
        ctx.resume().catch(() => {});
      }
      return;
    }

    const isHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    const lookaheadSec = isHidden ? 1.2 : 0.2;
    const intervalSec = 60 / Math.max(140, Math.min(210, this.config.spm));

    // Guard against tab-sleep jump or slightly past timestamps so we never schedule clicks in the past
    if (this.nextBeatTimeSec < ctx.currentTime) {
      this.nextBeatTimeSec = ctx.currentTime + 0.04;
    }

    while (this.nextBeatTimeSec < ctx.currentTime + lookaheadSec) {
      this.#scheduleClick(ctx, this.nextBeatTimeSec, this.beatCount % 4 === 0);
      this.nextBeatTimeSec += intervalSec;
      this.beatCount += 1;
    }
  }

  #scheduleClick(ctx: AudioContext, atSec: number, isAccent: boolean): void {
    try {
      const dest: AudioNode = this.sessionGain || ctx.destination;
      const basePeak = isAccent ? 0.44 : 0.32;
      const peak = Math.min(0.75, basePeak * this.volumeMultiplier);

      // 1. Woodblock body
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(isAccent ? 1520 : 1120, atSec);
      osc.frequency.exponentialRampToValueAtTime(isAccent ? 820 : 620, atSec + 0.036);

      gain.gain.setValueAtTime(0.0001, atSec);
      gain.gain.linearRampToValueAtTime(peak, atSec + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0001, atSec + 0.044);

      osc.connect(gain);
      gain.connect(dest);
      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          // Ignore disconnect errors
        }
      };
      osc.start(atSec);
      osc.stop(atSec + 0.048);

      // 2. Crisp 2.8 kHz percussive transient so click cuts through upbeat running music
      const hiOsc = ctx.createOscillator();
      const hiGain = ctx.createGain();
      hiOsc.type = 'sine';
      hiOsc.frequency.setValueAtTime(isAccent ? 3100 : 2600, atSec);
      hiGain.gain.setValueAtTime(0.0001, atSec);
      hiGain.gain.linearRampToValueAtTime(peak * 0.35, atSec + 0.0015);
      hiGain.gain.exponentialRampToValueAtTime(0.0001, atSec + 0.014);
      hiOsc.connect(hiGain);
      hiGain.connect(dest);
      hiOsc.onended = () => {
        try {
          hiOsc.disconnect();
          hiGain.disconnect();
        } catch {
          // Ignore
        }
      };
      hiOsc.start(atSec);
      hiOsc.stop(atSec + 0.016);
    } catch {
      // Non-fatal audio scheduling error
    }
  }
}
