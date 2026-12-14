import { ACTIVITY_MODES } from './interval-presets';
import {
  WORKOUT_EVENTS,
  type LiveStatusInput,
  type SpeechPayload,
  type WorkoutEvent,
} from './audio-patterns';

export type VoicePackLang = 'id' | 'en';

export interface OfflineVoicePackStatus {
  lang: VoicePackLang;
  cachedCount: number;
  totalCount: number;
  ready: boolean;
  supported: boolean;
}

const OFFLINE_AUDIO_CACHE_NAME = 'paceline-v10';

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
]);

const EXACT_HUNDRED_CLIPS = new Set<number>([100, 200, 400, 500, 800]);
const AVAILABLE_PACER_BUCKETS = [50, 100, 200, 400, 500, 800] as const;

function nearestPacerBucket(meters: number): number {
  let best: number = AVAILABLE_PACER_BUCKETS[0];
  let bestDiff = Math.abs(meters - best);
  for (let i = 1; i < AVAILABLE_PACER_BUCKETS.length; i += 1) {
    const candidate = AVAILABLE_PACER_BUCKETS[i];
    const diff = Math.abs(meters - candidate);
    if (diff < bestDiff) {
      best = candidate;
      bestDiff = diff;
    }
  }
  return best;
}

/**
 * Converts a non-negative integer into natural concatenative clip IDs (0..99 + exact hundreds).
 * Both Indonesian ("enam puluh" + "empat") and English ("sixty" + "four") share identical structure.
 */
export function buildNumberClipIds(raw: number): string[] {
  if (!Number.isFinite(raw)) return ['num_0'];
  const n = Math.max(0, Math.round(raw));
  if (EXACT_HUNDRED_CLIPS.has(n)) return [`num_${n}`];
  if (n <= 20) return [`num_${n}`];
  if (n < 100) {
    const tens = Math.floor(n / 10) * 10;
    const ones = n % 10;
    return ones === 0 ? [`num_${tens}`] : [`num_${tens}`, `num_${ones}`];
  }
  // Cap smoothly at 99 for safety on single-component numbers
  return ['num_90', 'num_9'];
}

export function buildDurationClipIds(totalSecRaw: number): string[] {
  const totalSec = Math.max(0, Math.round(totalSecRaw));
  if (totalSec === 0) return [];
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const out: string[] = [];
  if (hours > 0) {
    out.push(...buildNumberClipIds(Math.min(99, hours)));
    out.push(hours === 1 ? 'u_hour' : 'u_hour_pl');
  }
  if (mins > 0) {
    out.push(...buildNumberClipIds(mins));
    out.push(mins === 1 ? 'u_min' : 'u_min_pl');
  }
  if (secs > 0 && hours === 0) {
    out.push(...buildNumberClipIds(secs));
    out.push(secs === 1 ? 'u_sec' : 'u_sec_pl');
  }
  return out;
}

export function buildPaceClipIds(secPerKm: number | null | undefined): string[] {
  if (typeof secPerKm !== 'number' || !Number.isFinite(secPerKm) || secPerKm <= 0) {
    return [];
  }
  const total = Math.round(secPerKm);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  const out: string[] = [];
  out.push(...buildNumberClipIds(Math.min(59, mins)));
  out.push(mins === 1 ? 'u_min' : 'u_min_pl');
  if (secs > 0) {
    out.push(...buildNumberClipIds(secs));
    out.push(secs === 1 ? 'u_sec' : 'u_sec_pl');
  }
  out.push('u_per_km');
  return out;
}

export function buildDistanceMetersClipIds(metersRaw: number): string[] {
  const meters = Math.max(0, Math.round(metersRaw));
  if (meters >= 1000 && meters % 1000 === 0) {
    const km = meters / 1000;
    return [...buildNumberClipIds(km), km === 1 ? 'u_km' : 'u_km_pl'];
  }
  if (EXACT_HUNDRED_CLIPS.has(meters)) {
    return [`num_${meters}`, 'u_m'];
  }
  if (meters >= 1000) {
    const tenths = Math.round(meters / 100);
    const whole = Math.floor(tenths / 10);
    const frac = tenths % 10;
    if (frac === 0) {
      return [...buildNumberClipIds(whole), whole === 1 ? 'u_km' : 'u_km_pl'];
    }
    return [...buildNumberClipIds(whole), 'u_point', `num_${frac}`, 'u_km_pl'];
  }
  if (meters <= 99) {
    return [...buildNumberClipIds(meters), 'u_m'];
  }
  // For 100..999m not in exact hundred clips, announce accurately as 0.x km (e.g. 300m -> 0.3 km)
  const tenthsKm = Math.max(1, Math.min(9, Math.round(meters / 100)));
  return ['num_0', 'u_point', `num_${tenthsKm}`, 'u_km_pl'];
}

/**
 * Builds pre-recorded MP3 clip sequence for Live Status / 500m check-in announcements
 * so bilingual voice output matches Auto-Lap 1 KM quality across iOS & Android.
 */
export function buildLiveStatusClipIds(input: LiveStatusInput = {}): string[] {
  const out: string[] = [];
  if (input.isPaused) {
    out.push('ev_paused');
  }
  const distM = typeof input.distanceMeters === 'number' && Number.isFinite(input.distanceMeters)
    ? Math.max(0, input.distanceMeters)
    : 0;
  if (distM >= 100) {
    out.push('ev_total_dist', ...buildDistanceMetersClipIds(distM));
  }
  const curPaceClips = buildPaceClipIds(input.currentPaceSecPerKm);
  if (curPaceClips.length > 0) {
    out.push('ev_pace', ...curPaceClips);
  }
  const avgPaceClips = buildPaceClipIds(input.averagePaceSecPerKm);
  if (avgPaceClips.length > 0) {
    out.push('ev_avg_pace', ...avgPaceClips);
  }
  return out;
}

/**
 * Builds the exact ordered sequence of pre-recorded clip IDs for any PACELINE workout event.
 * Works identically for both `id` (id-ID-GadisNeural) and `en` (en-US-AvaNeural).
 */
export function buildEventClipIds(
  eventType: WorkoutEvent | string,
  payload: SpeechPayload = {}
): string[] {
  switch (eventType) {
    case WORKOUT_EVENTS.WORKOUT_STARTED: {
      if (payload.activityMode === ACTIVITY_MODES.WALK) return ['ev_walk_start'];
      const out = ['ev_start'];
      if (payload.activityMode === ACTIVITY_MODES.RUN_WALK && payload.initialPhase) {
        out.push(payload.initialPhase === 'walk' ? 'ev_walk' : 'ev_run');
        out.push(...buildDurationClipIds(payload.durationSec || 60));
      } else if (
        (payload.activityMode === ACTIVITY_MODES.INTERVAL ||
          payload.activityMode === ACTIVITY_MODES.TEMPO) &&
        payload.initialPhase
      ) {
        if (payload.initialPhase === 'warmup') out.push('ev_warmup');
        else if (payload.initialPhase === 'tempo') out.push('ev_tempo');
        else if (payload.initialPhase === 'work') out.push('ev_work');
        if (payload.distanceTargetMeters && payload.distanceTargetMeters > 0) {
          out.push(...buildDistanceMetersClipIds(payload.distanceTargetMeters));
        } else if (payload.durationSec && payload.durationSec > 0) {
          out.push(...buildDurationClipIds(payload.durationSec));
        }
      }
      return out;
    }
    case WORKOUT_EVENTS.KILOMETER_COMPLETED: {
      const km = Math.max(1, Math.round(payload.lapNumber ?? 1));
      const out: string[] = ['u_km', ...buildNumberClipIds(km), 'ev_km_done'];
      const paceClips = buildPaceClipIds(payload.splitPaceSecPerKm);
      if (paceClips.length > 0) {
        out.push('ev_pace', ...paceClips);
      }
      if (typeof payload.splitDeltaSec === 'number' && Number.isFinite(payload.splitDeltaSec)) {
        if (payload.splitDeltaSec <= -4) out.push('ev_faster');
        else if (payload.splitDeltaSec >= 4) out.push('ev_slower');
      }
      if (
        typeof payload.etaFinishSec === 'number' &&
        Number.isFinite(payload.etaFinishSec) &&
        payload.etaFinishSec >= 60 &&
        payload.etaFinishSec < 36000
      ) {
        out.push('ev_eta', ...buildDurationClipIds(Math.round(payload.etaFinishSec / 10) * 10));
      }
      return out;
    }
    case WORKOUT_EVENTS.WORKOUT_PAUSED:
      return ['ev_paused'];
    case WORKOUT_EVENTS.WORKOUT_RESUMED:
      return ['ev_resumed'];
    case WORKOUT_EVENTS.AUTO_PAUSED:
      return ['ev_auto_paused'];
    case WORKOUT_EVENTS.AUTO_RESUMED:
      return ['ev_auto_resumed'];
    case WORKOUT_EVENTS.WORKOUT_FINISHED: {
      const out = ['ev_finished'];
      const distKm = Math.max(0, (payload.distanceMeters || 0) / 1000);
      if (distKm >= 0.1) {
        const tenths = Math.round(distKm * 10);
        const whole = Math.floor(tenths / 10);
        const frac = tenths % 10;
        out.push('ev_total_dist', ...buildNumberClipIds(whole));
        if (frac > 0) out.push('u_point', `num_${frac}`);
        out.push(whole === 1 && frac === 0 ? 'u_km' : 'u_km_pl');
      }
      const avgClips = buildPaceClipIds(payload.averagePaceSecPerKm);
      if (avgClips.length > 0) {
        out.push('ev_avg_pace', ...avgClips);
      }
      return out;
    }
    case WORKOUT_EVENTS.PHASE_RUN:
      return [
        'ev_round',
        ...buildNumberClipIds(payload.round ?? 1),
        'ev_run',
        ...buildDurationClipIds(payload.durationSec || 60),
      ];
    case WORKOUT_EVENTS.PHASE_WALK:
      return ['ev_walk', ...buildDurationClipIds(payload.durationSec || 60)];
    case WORKOUT_EVENTS.PHASE_WARMUP:
      return ['ev_warmup', ...buildDurationClipIds(payload.durationSec || 180)];
    case WORKOUT_EVENTS.PHASE_WORK: {
      const out = ['ev_round', ...buildNumberClipIds(payload.round ?? 1), 'ev_work'];
      if (payload.distanceTargetMeters && payload.distanceTargetMeters > 0) {
        out.push(...buildDistanceMetersClipIds(payload.distanceTargetMeters));
      } else {
        out.push(...buildDurationClipIds(payload.durationSec || 60));
      }
      return out;
    }
    case WORKOUT_EVENTS.PHASE_RECOVERY: {
      const out = ['ev_recovery'];
      if (payload.distanceTargetMeters && payload.distanceTargetMeters > 0) {
        out.push(...buildDistanceMetersClipIds(payload.distanceTargetMeters));
      } else {
        out.push(...buildDurationClipIds(payload.durationSec || 60));
      }
      return out;
    }
    case WORKOUT_EVENTS.PHASE_TEMPO:
      return ['ev_tempo', ...buildDurationClipIds(payload.durationSec || 900)];
    case WORKOUT_EVENTS.PHASE_COOLDOWN:
      return ['ev_cooldown', ...buildDurationClipIds(payload.durationSec || 120)];
    case WORKOUT_EVENTS.COOLDOWN_HALFWAY:
      return ['ev_cooldown', ...buildDurationClipIds(payload.remainingSec || 60)];
    case WORKOUT_EVENTS.COOLDOWN_COMPLETE:
    case WORKOUT_EVENTS.GUIDE_COMPLETE:
      return ['ev_complete'];
    case WORKOUT_EVENTS.TEMPO_PACE_ON:
    case WORKOUT_EVENTS.PACE_GUARDRAIL_ON:
      return ['ev_on_pace'];
    case WORKOUT_EVENTS.TEMPO_PACE_FAST:
    case WORKOUT_EVENTS.PACE_GUARDRAIL_FAST:
      return ['ev_too_fast'];
    case WORKOUT_EVENTS.TEMPO_PACE_SLOW:
    case WORKOUT_EVENTS.PACE_GUARDRAIL_SLOW:
      return ['ev_too_slow'];
    case WORKOUT_EVENTS.HALFWAY_TURNAROUND:
      return ['ev_halfway'];
    case WORKOUT_EVENTS.FINAL_KICK:
      return ['ev_final_kick'];
    case WORKOUT_EVENTS.GOAL_COMPLETED:
      return ['ev_goal_done'];
    case WORKOUT_EVENTS.HYDRATION_REMINDER:
      return ['ev_hydration'];
    case WORKOUT_EVENTS.BREATH_CHECK:
      return ['ev_breath'];
    case WORKOUT_EVENTS.MANUAL_LAP:
      return [
        'ev_lap',
        ...buildNumberClipIds(payload.lapNumber ?? 1),
        ...buildDurationClipIds(payload.durationSec || 0),
      ];
    case WORKOUT_EVENTS.PACER_UPDATE: {
      const absM = Math.round(Math.abs(payload.pacerDeltaMeters || 0));
      if (payload.pacerStatus === 'ahead' && absM >= 5) {
        if (absM <= 99) return [...buildNumberClipIds(absM), 'ev_ahead'];
        if (absM < 1000) return [`num_${nearestPacerBucket(absM)}`, 'ev_ahead'];
        // >= 1000m: fall back to exact TTS readout rather than misreporting "on pace"
        return [];
      }
      if (payload.pacerStatus === 'behind' && absM >= 5) {
        if (absM <= 99) return [...buildNumberClipIds(absM), 'ev_behind'];
        if (absM < 1000) return [`num_${nearestPacerBucket(absM)}`, 'ev_behind'];
        return [];
      }
      return ['ev_on_pace'];
    }
    default:
      return [];
  }
}

/**
 * Finds exact sample-accurate non-silent bounds in a decoded AudioBuffer so
 * concatenated words flow naturally without awkward dead-air gaps.
 */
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
        const res = await fetch(`/audio/${lang}/${clipId}.mp3`);
        if (!res.ok) return null;
        const arrayBuf = await res.arrayBuffer();
        const decoded = await audioCtx.decodeAudioData(arrayBuf);
        const trim = findAudioTrimBounds(decoded.getChannelData(0), decoded.sampleRate);
        const entry: CachedClip = { buffer: decoded, ...trim };
        this.cache.set(key, entry);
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
  }

  getRemainingPlaybackMs(audioCtx: AudioContext | null): number {
    if (!audioCtx || this.activeSources.length === 0) return 0;
    return Math.max(0, Math.ceil((this.scheduledEndTimeSec - audioCtx.currentTime) * 1000));
  }

  async preloadEssentials(audioCtx: AudioContext, lang: VoicePackLang): Promise<void> {
    const essentials = ['ev_start', 'ev_paused', 'ev_resumed', 'ev_km_done', 'u_km', 'ev_pace'];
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
      const hits = await Promise.all(
        clips.map((clipId) =>
          caches
            .match(`/audio/${lang}/${clipId}.mp3`)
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
            const url = `/audio/${lang}/${clipId}.mp3`;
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
            fetch(`/audio/${lang}/${clipId}.mp3`)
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
        const earliestStart = Math.max(audioCtx.currentTime + 0.02, targetStartSec);
        let cursor = interrupt
          ? earliestStart
          : Math.max(earliestStart, this.scheduledEndTimeSec + 0.18);

        let lastSrc: AudioBufferSourceNode | null = null;
        const useLimiter =
          this.volumeGain > 1.1 && typeof audioCtx.createDynamicsCompressor === 'function';
        for (let i = 0; i < loaded.length; i += 1) {
          const clip = loaded[i]!;
          const id = clipIds[i];
          const src = audioCtx.createBufferSource();
          const gain = audioCtx.createGain();
          src.buffer = clip.buffer;
          gain.gain.value = this.volumeGain;
          src.connect(gain);
          let limiter: DynamicsCompressorNode | null = null;
          if (useLimiter) {
            limiter = audioCtx.createDynamicsCompressor();
            limiter.threshold.value = -4;
            limiter.knee.value = 6;
            limiter.ratio.value = 8;
            gain.connect(limiter);
            limiter.connect(audioCtx.destination);
          } else {
            gain.connect(audioCtx.destination);
          }
          src.start(cursor, clip.startSec, clip.durationSec);
          this.activeSources.push(src);
          lastSrc = src;
          src.onended = () => {
            const idx = this.activeSources.indexOf(src);
            if (idx >= 0) this.activeSources.splice(idx, 1);
            try {
              src.disconnect();
              gain.disconnect();
              limiter?.disconnect();
            } catch {
              // Ignore disconnect error
            }
          };
          const gapSec = SENTENCE_PAUSE_CLIPS.has(id) ? 0.14 : 0.045;
          cursor += clip.durationSec + gapSec;
        }
        this.scheduledEndTimeSec = cursor;

        if (onComplete) {
          let doneFired = false;
          const finish = () => {
            if (doneFired || gen !== this.playGeneration) return;
            doneFired = true;
            onComplete();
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
          }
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
