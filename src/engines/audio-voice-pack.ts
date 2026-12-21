export {
  buildNumberClipIds,
  buildDurationClipIds,
  buildPaceClipIds,
  buildDistanceMetersClipIds,
  buildLiveStatusClipIds,
  buildEventClipIds,
} from './audio-clip-builder';

export type VoicePackLang = 'id' | 'en';

export interface OfflineVoicePackStatus {
  lang: VoicePackLang;
  cachedCount: number;
  totalCount: number;
  ready: boolean;
  supported: boolean;
}

async function fetchWithTimeout(url: string, timeoutMs = 4500): Promise<Response> {
  if (typeof AbortController === 'undefined') {
    return fetch(url);
  }
  const controller = new AbortController();
  const tid = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(tid);
  }
}

export const OFFLINE_AUDIO_CACHE_NAME = 'paceline-audio-v3';

export function getVoiceClipUrl(lang: VoicePackLang, clipId: string): string {
  return `/audio/${lang}/${clipId}.mp3`;
}

const SENTENCE_PAUSE_CLIPS = new Set<string>([
  'ev_start',
  'ev_walk_start',
  'ev_paused',
  'ev_resumed',
  'ev_auto_paused',
  'ev_auto_resumed',
  'ev_finished',
  'ev_km_done',
  'u_per_km',
  'ev_run',
  'ev_walk',
  'ev_warmup',
  'ev_work',
  'ev_recovery',
  'ev_tempo',
  'ev_cooldown',
  'ev_complete',
  'ev_too_fast',
  'ev_too_slow',
  'ev_on_pace',
  'ev_halfway',
  'ev_final_kick',
  'ev_goal_done',
  'ev_hydration',
  'ev_breath',
  'ev_faster',
  'ev_slower',
  'ev_ahead',
  'ev_behind',
  'ev_get_ready',
  'ev_halfway_time',
  'ev_last_round',
  'coach_relax_shoulders',
  'coach_cadence_light',
  'coach_posture_tall',
  'coach_talk_test',
  'coach_steady_rhythm',
  'coach_strong_finish',
  'coach_split_steady',
  'coach_split_negative',
  'coach_split_drift',
  'coach_start_easy',
  'coach_push_phase',
  'coach_hill_effort',
  'arc_start_easy',
  'arc_start_runwalk',
  'arc_start_interval',
  'arc_start_tempo',
  'arc_milestone_75',
  'arc_finish_cooldown',
]);

export function findAudioTrimBounds(
  channelData: Float32Array,
  sampleRate: number,
  threshold = 0.014
): { startSec: number; durationSec: number } {
  const len = channelData.length;
  if (len === 0 || sampleRate <= 0) return { startSec: 0, durationSec: 0 };

  let first = 0;
  while (first < len && Math.abs(channelData[first]) < threshold) {
    first += 1;
  }
  if (first >= len) {
    return { startSec: 0, durationSec: Math.min(0.05, len / sampleRate) };
  }
  let last = len - 1;
  while (last > first && Math.abs(channelData[last]) < threshold) {
    last -= 1;
  }

  // Keep tiny 12ms safety pad on edges so consonants are never clipped
  const padSamples = Math.round(sampleRate * 0.012);
  const startSample = Math.max(0, first - padSamples);
  const endSample = Math.min(len - 1, last + padSamples);
  const startSec = startSample / sampleRate;
  const durationSec = Math.max(0.05, (endSample - startSample) / sampleRate);
  return { startSec, durationSec };
}

interface CachedClip {
  buffer: AudioBuffer;
  startSec: number;
  durationSec: number;
}

/**
 * Plays pre-recorded neural voice clips via Web Audio API (`AudioBufferSourceNode`).
 * Completely immune to iOS Safari SpeechSynthesis lockups & missing Indonesian OS voices.
 */
export class VoicePackPlayer {
  private cache = new Map<string, CachedClip>();
  private lastCachedLang: VoicePackLang | null = null;
  private inFlight = new Map<string, Promise<CachedClip | null>>();
  private activeSources: AudioBufferSourceNode[] = [];
  private activeDoneTimers: Array<ReturnType<typeof setTimeout>> = [];
  private activeNodes: AudioNode[] = [];
  private lastPlayedAtSec = -10;
  private volumeGain = 1.05;

  setVolumeMultiplier(multiplier: number): void {
    if (Number.isFinite(multiplier) && multiplier > 0) {
      this.volumeGain = Math.max(0.5, Math.min(1.6, multiplier));
    }
  }
  private playGeneration = 0;
  private scheduledEndTimeSec = 0;
  private queuedCount = 0;
  private queueChain: Promise<void> = Promise.resolve();
  private warmedLangs = new Set<VoicePackLang>();
  private warmingLangs = new Set<VoicePackLang>();

  async #loadClip(
    audioCtx: AudioContext,
    lang: VoicePackLang,
    clipId: string
  ): Promise<CachedClip | null> {
    const key = `${lang}/${clipId}`;
    const cached = this.cache.get(key);
    if (cached) return cached;

    const existing = this.inFlight.get(key);
    if (existing) return existing;

    if (this.lastCachedLang && this.lastCachedLang !== lang) {
      // Evict other language's decoded PCM buffers (~30MB) on language switch to stay safe under iOS Jetsam limits
      for (const k of this.cache.keys()) {
        if (!k.startsWith(`${lang}/`)) {
          this.cache.delete(k);
        }
      }
    }
    this.lastCachedLang = lang;

    const loader = (async (): Promise<CachedClip | null> => {
      if (typeof fetch !== 'function') return null;
      try {
        const res = await fetchWithTimeout(getVoiceClipUrl(lang, clipId), 4500);
        if (!res.ok) return null;
        const arrayBuf = await res.arrayBuffer();
        const decoded = await audioCtx.decodeAudioData(arrayBuf);
        const trim = findAudioTrimBounds(decoded.getChannelData(0), decoded.sampleRate);
        const entry: CachedClip = { buffer: decoded, ...trim };
        if (this.lastCachedLang === lang) {
          this.cache.set(key, entry);
        }
        return entry;
      } catch {
        return null;
      } finally {
        this.inFlight.delete(key);
      }
    })();

    this.inFlight.set(key, loader);
    return loader;
  }

  stop(): void {
    this.playGeneration += 1;
    this.scheduledEndTimeSec = 0;
    this.queuedCount = 0;
    for (const tid of this.activeDoneTimers) {
      clearTimeout(tid);
    }
    this.activeDoneTimers = [];
    for (const src of this.activeSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.activeSources = [];
    for (const node of this.activeNodes) {
      try {
        node.disconnect();
      } catch {
        // Ignore already-disconnected nodes
      }
    }
    this.activeNodes = [];
  }

  getRemainingPlaybackMs(audioCtx: AudioContext | null): number {
    if (!audioCtx || this.activeSources.length === 0) return 0;
    return Math.max(0, Math.ceil((this.scheduledEndTimeSec - audioCtx.currentTime) * 1000));
  }

  async preloadEssentials(audioCtx: AudioContext, lang: VoicePackLang): Promise<void> {
    const essentials = [
      'num_1',
      'num_2',
      'num_3',
      'ev_start',
      'ev_paused',
      'ev_resumed',
      'ev_km_done',
      'u_km',
      'ev_pace',
    ];
    await Promise.all(essentials.map((id) => this.#loadClip(audioCtx, lang, id)));
    void this.#warmOfflineCache(lang);
  }

  async getOfflinePackStatus(lang: VoicePackLang): Promise<OfflineVoicePackStatus> {
    if (typeof fetch !== 'function' || typeof caches === 'undefined') {
      return { lang, cachedCount: 0, totalCount: 0, ready: false, supported: false };
    }
    try {
      const res = await fetch('/audio/manifest.json');
      if (!res.ok) {
        return { lang, cachedCount: 0, totalCount: 0, ready: false, supported: true };
      }
      const manifest = (await res.json()) as Record<string, { clips?: string[] }>;
      const clips = manifest?.[lang]?.clips;
      if (!Array.isArray(clips) || clips.length === 0) {
        return { lang, cachedCount: 0, totalCount: 0, ready: false, supported: true };
      }
      const cache = await caches.open(OFFLINE_AUDIO_CACHE_NAME).catch(() => null);
      if (!cache) {
        return { lang, cachedCount: 0, totalCount: clips.length, ready: false, supported: true };
      }
      const hits = await Promise.all(
        clips.map((clipId) =>
          cache
            .match(getVoiceClipUrl(lang, clipId))
            .then((m) => Boolean(m))
            .catch(() => false)
        )
      );
      const cachedCount = hits.filter(Boolean).length;
      const ready = cachedCount >= clips.length;
      if (ready) this.warmedLangs.add(lang);
      return { lang, cachedCount, totalCount: clips.length, ready, supported: true };
    } catch {
      return { lang, cachedCount: 0, totalCount: 0, ready: false, supported: true };
    }
  }

  async downloadOfflinePack(
    lang: VoicePackLang,
    onProgress?: (done: number, total: number) => void
  ): Promise<OfflineVoicePackStatus> {
    if (typeof fetch !== 'function') {
      return { lang, cachedCount: 0, totalCount: 0, ready: false, supported: false };
    }
    const hasCacheApi = typeof caches !== 'undefined';
    try {
      const res = await fetch('/audio/manifest.json');
      if (!res.ok) {
        return { lang, cachedCount: 0, totalCount: 0, ready: false, supported: hasCacheApi };
      }
      const manifest = (await res.json()) as Record<string, { clips?: string[] }>;
      const clips = manifest?.[lang]?.clips;
      if (!Array.isArray(clips) || clips.length === 0) {
        return { lang, cachedCount: 0, totalCount: 0, ready: false, supported: hasCacheApi };
      }
      const cache = hasCacheApi ? await caches.open(OFFLINE_AUDIO_CACHE_NAME).catch(() => null) : null;
      let cachedCount = 0;
      const batchSize = 6;
      for (let i = 0; i < clips.length; i += batchSize) {
        const batch = clips.slice(i, i + batchSize);
        const results = await Promise.all(
          batch.map(async (clipId) => {
            const url = getVoiceClipUrl(lang, clipId);
            try {
              if (cache) {
                const existing = await cache.match(url);
                if (existing) return true;
              }
              const r = await fetch(url);
              if (!r.ok) return false;
              if (cache && r.type === 'basic') {
                await cache.put(url, r.clone()).catch(() => {});
              }
              return true;
            } catch {
              return false;
            }
          })
        );
        cachedCount += results.filter(Boolean).length;
        onProgress?.(Math.min(clips.length, i + batch.length), clips.length);
      }
      const ready = cachedCount >= clips.length;
      if (ready) this.warmedLangs.add(lang);
      return { lang, cachedCount, totalCount: clips.length, ready, supported: hasCacheApi };
    } catch {
      return { lang, cachedCount: 0, totalCount: 0, ready: false, supported: hasCacheApi };
    }
  }

  /**
   * Background-fetches all clips of the active language (~0.9-1.0 MB total) in small batches
   * so the Service Worker caches them for 100% offline playback before the runner loses signal.
   */
  async #warmOfflineCache(lang: VoicePackLang): Promise<void> {
    if (this.warmedLangs.has(lang) || this.warmingLangs.has(lang) || typeof fetch !== 'function') {
      return;
    }
    this.warmingLangs.add(lang);
    try {
      const res = await fetch('/audio/manifest.json');
      if (!res.ok) return;
      const manifest = (await res.json()) as Record<string, { clips?: string[] }>;
      const clips = manifest?.[lang]?.clips;
      if (!Array.isArray(clips) || clips.length === 0) return;

      let allOk = true;
      const batchSize = 6;
      for (let i = 0; i < clips.length; i += batchSize) {
        const batch = clips.slice(i, i + batchSize);
        const results = await Promise.all(
          batch.map((clipId) =>
            fetch(getVoiceClipUrl(lang, clipId))
              .then((r) => r.ok)
              .catch(() => false)
          )
        );
        if (results.some((ok) => !ok)) {
          allOk = false;
        }
      }
      // P1-3: Only mark language warmed when 100% of clips actually fetched/cached
      if (allOk) {
        this.warmedLangs.add(lang);
      }
    } catch {
      // Leave unmarked so next unlockAudio retries once online
    } finally {
      this.warmingLangs.delete(lang);
    }
  }

  async playSequence(
    audioCtx: AudioContext,
    lang: VoicePackLang,
    clipIds: readonly string[],
    startDelayMs = 0,
    interrupt = true,
    onComplete?: () => void
  ): Promise<boolean> {
    if (clipIds.length === 0) return false;
    if (interrupt) {
      this.stop();
    } else if (this.queuedCount >= 4) {
      return true; // Drop overflow non-interrupting cues cleanly to avoid backlog
    }

    const gen = this.playGeneration;
    // Anchor target start time BEFORE async fetch/decode so network/decode latency
    // is never double-counted on top of chime delay (P1-13).
    const targetStartSec = audioCtx.currentTime + Math.max(0.02, startDelayMs / 1000);
    if (!interrupt) {
      this.queuedCount += 1;
    }

    const runPlay = async (): Promise<boolean> => {
      try {
        if (gen !== this.playGeneration) return true;
        const loaded = await Promise.all(clipIds.map((id) => this.#loadClip(audioCtx, lang, id)));
        if (gen !== this.playGeneration) return true; // superseded cleanly
        if (loaded.some((c) => c === null)) return false; // fall back to TTS if any clip missing

        if (audioCtx.state !== 'running') {
          // Bounded wait: iOS may never settle resume() outside a user gesture.
          await Promise.race([
            audioCtx.resume(),
            new Promise<void>((resolve) => setTimeout(resolve, 1500)),
          ]);
          if (gen !== this.playGeneration) return true; // superseded during resume wait
          if ((audioCtx.state as string) !== 'running') return false; // let TTS fallback handle it
        }
        // Bluetooth TWS DAC wake-up pre-roll: when earbuds have been idle >2.5s and no chime preceded the voice,
        // emit a tiny silent buffer and offset voice by ~180ms so the first syllable is never clipped.
        const needsBtWake =
          startDelayMs < 180 && audioCtx.currentTime - this.lastPlayedAtSec > 2.5;
        let earliestStart = Math.max(audioCtx.currentTime + 0.02, targetStartSec);
        if (needsBtWake) {
          try {
            const wakeBuf = audioCtx.createBuffer(1, 256, audioCtx.sampleRate || 22050);
            const wakeSrc = audioCtx.createBufferSource();
            wakeSrc.buffer = wakeBuf;
            wakeSrc.connect(audioCtx.destination);
            wakeSrc.onended = () => {
              try {
                wakeSrc.disconnect();
              } catch {
                // Ignore
              }
            };
            wakeSrc.start(audioCtx.currentTime + 0.005);
          } catch {
            // Best-effort only
          }
          earliestStart = Math.max(earliestStart, audioCtx.currentTime + 0.18);
        }

        let cursor = interrupt
          ? earliestStart
          : Math.max(earliestStart, this.scheduledEndTimeSec + 0.18);

        // Broadcast-grade vocal output bus: Gain -> Vocal Presence EQ (2.6 kHz) -> Soft Limiter/Compressor
        // Cuts cleanly through outdoor wind/traffic & TWS background music without digital clipping.
        const masterGain = audioCtx.createGain();
        masterGain.gain.value = this.volumeGain;
        const seqNodes: AudioNode[] = [masterGain];
        let busTail: AudioNode = masterGain;

        if (typeof audioCtx.createBiquadFilter === 'function') {
          try {
            const vocalEq = audioCtx.createBiquadFilter();
            vocalEq.type = 'peaking';
            vocalEq.frequency.value = 2600;
            vocalEq.Q.value = 1.1;
            vocalEq.gain.value = this.volumeGain > 1.15 ? 3.5 : 2.2;
            busTail.connect(vocalEq);
            busTail = vocalEq;
            seqNodes.push(vocalEq);
          } catch {
            // Optional vocal clarity enhancement
          }
        }

        if (typeof audioCtx.createDynamicsCompressor === 'function') {
          try {
            const limiter = audioCtx.createDynamicsCompressor();
            limiter.threshold.value = this.volumeGain > 1.15 ? -6 : -10;
            limiter.knee.value = 10;
            limiter.ratio.value = 6;
            if (limiter.attack) limiter.attack.value = 0.004;
            if (limiter.release) limiter.release.value = 0.12;
            busTail.connect(limiter);
            busTail = limiter;
            seqNodes.push(limiter);
          } catch {
            // Fall back to direct output if compressor params unsupported
          }
        }

        busTail.connect(audioCtx.destination);
        this.activeNodes.push(...seqNodes);

        const disconnectSeqNodes = () => {
          for (const node of seqNodes) {
            const idx = this.activeNodes.indexOf(node);
            if (idx >= 0) this.activeNodes.splice(idx, 1);
            try {
              node.disconnect();
            } catch {
              // Ignore
            }
          }
        };

        let lastSrc: AudioBufferSourceNode | null = null;
        for (let i = 0; i < loaded.length; i += 1) {
          const clip = loaded[i]!;
          const id = clipIds[i];
          const src = audioCtx.createBufferSource();
          const clipGain = audioCtx.createGain();
          src.buffer = clip.buffer;
          // 4ms linear fade-in/out removes hard-cut clicks/pops at trim edges (especially in Boost mode)
          const fadeSec = Math.min(0.004, clip.durationSec / 4);
          clipGain.gain.setValueAtTime(0.001, cursor);
          clipGain.gain.linearRampToValueAtTime(1.0, cursor + fadeSec);
          clipGain.gain.setValueAtTime(1.0, Math.max(cursor + fadeSec, cursor + clip.durationSec - fadeSec));
          clipGain.gain.linearRampToValueAtTime(0.001, cursor + clip.durationSec);
          src.connect(clipGain);
          clipGain.connect(masterGain);
          src.start(cursor, clip.startSec, clip.durationSec);
          this.activeSources.push(src);
          this.activeNodes.push(clipGain);
          lastSrc = src;
          src.onended = () => {
            const idx = this.activeSources.indexOf(src);
            if (idx >= 0) this.activeSources.splice(idx, 1);
            const gIdx = this.activeNodes.indexOf(clipGain);
            if (gIdx >= 0) this.activeNodes.splice(gIdx, 1);
            try {
              src.disconnect();
              clipGain.disconnect();
            } catch {
              // Ignore disconnect error
            }
          };
          const gapSec = SENTENCE_PAUSE_CLIPS.has(id) ? 0.16 : 0.038;
          cursor += clip.durationSec + gapSec;
        }
        this.scheduledEndTimeSec = cursor;
        this.lastPlayedAtSec = cursor;

        let doneFired = false;
        const finish = () => {
          if (doneFired || gen !== this.playGeneration) return;
          doneFired = true;
          disconnectSeqNodes();
          onComplete?.();
        };
        const estMs = Math.max(80, Math.ceil((cursor - audioCtx.currentTime) * 1000) + 250);
        const safetyTid = setTimeout(() => {
          const idx = this.activeDoneTimers.indexOf(safetyTid);
          if (idx >= 0) this.activeDoneTimers.splice(idx, 1);
          // Stop any lingering sources if AudioContext was interrupted mid-sentence so they never resume over the next cue
          if (gen === this.playGeneration && !doneFired) {
            for (const s of this.activeSources) {
              try {
                s.onended = null;
                s.stop();
              } catch {
                // Already stopped
              }
            }
            this.activeSources = [];
          }
          finish();
        }, estMs);
        this.activeDoneTimers.push(safetyTid);

        if (lastSrc) {
          const prevOnEnded = lastSrc.onended;
          lastSrc.onended = (ev) => {
            if (typeof prevOnEnded === 'function') prevOnEnded.call(lastSrc, ev);
            clearTimeout(safetyTid);
            const idx = this.activeDoneTimers.indexOf(safetyTid);
            if (idx >= 0) this.activeDoneTimers.splice(idx, 1);
            finish();
          };
        } else {
          clearTimeout(safetyTid);
          finish();
        }
        return true;
      } catch {
        return false;
      } finally {
        if (!interrupt && this.queuedCount > 0) {
          this.queuedCount -= 1;
        }
      }
    };

    if (interrupt) {
      return runPlay();
    }

    const resultPromise = this.queueChain.then(runPlay, runPlay);
    this.queueChain = resultPromise.then(
      () => undefined,
      () => undefined
    );
    return resultPromise;
  }
}
