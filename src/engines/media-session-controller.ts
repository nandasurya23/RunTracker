/**
 * MediaSessionController — Hands-free Bluetooth TWS / Lock-Screen workout control.
 *
 * Only activated when the user explicitly selects `twsMode === 'hands_free'`
 * (runs without background music). Plays a 6-second in-memory 16-bit PCM WAV
 * with an ultra-low sub-audible 22 Hz floor (-56 dB) at volume 1.0 so mobile
 * browsers (Android Chrome & iOS Safari) pass their audible + min-duration
 * MediaSession gates and route Bluetooth AVRCP earbud buttons to PACELINE.
 */

export interface MediaSessionHandlers {
  onPlay: () => void;
  onPause: () => void;
  onNextTrack: () => void;
  onPreviousTrack: () => void;
}

export interface MediaSessionDisplayInfo {
  title: string;
  artist?: string;
  album?: string;
}

const HANDLED_ACTIONS: readonly MediaSessionAction[] = [
  'play',
  'pause',
  'nexttrack',
  'previoustrack',
];

function buildKeepAliveWavBlobUrl(): string {
  // 6 seconds @ 22050 Hz, 16-bit signed mono PCM with a -56 dB 22 Hz floor
  // Passes Chromium/WebKit IsAudible + >=5s MediaSession registration while imperceptible on TWS
  const sampleRate = 22050;
  const durationSec = 6;
  const numSamples = sampleRate * durationSec;
  const dataBytes = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      bytes[offset + i] = text.charCodeAt(i);
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(36, 'data');
  view.setUint32(40, dataBytes, true);

  const amplitude = 160; // ~-46.2 dBFS (passes Chromium -50 dBFS IsAudible gate while imperceptible at 18 Hz)
  const omega = (2 * Math.PI * 18) / sampleRate;
  for (let i = 0; i < numSamples; i += 1) {
    const sample = Math.round(Math.sin(omega * i) * amplitude);
    view.setInt16(44 + i * 2, sample, true);
  }

  if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const blob = new Blob([buffer], { type: 'audio/wav' });
    return URL.createObjectURL(blob);
  }
  return '';
}

export class MediaSessionController {
  private active = false;
  private keepAliveAudio: HTMLAudioElement | null = null;
  private blobUrl: string | null = null;
  private playbackState: MediaSessionPlaybackState = 'none';
  private visibilityListener: (() => void) | null = null;

  isSupported(): boolean {
    return typeof navigator !== 'undefined' && Boolean(navigator.mediaSession);
  }

  isActive(): boolean {
    return this.active;
  }

  /**
   * Unlocks the underlying HTMLAudioElement inside a direct user tap gesture
   * (e.g. before a 3-second countdown starts) so deferred activate() is not blocked by Autoplay Policy.
   */
  primeForGesture(): void {
    if (!this.isSupported()) return;
    this.#ensureAudioElement();
    if (!this.keepAliveAudio) return;
    try {
      const el = this.keepAliveAudio;
      const playPromise = el.play();
      if (playPromise && typeof playPromise.then === 'function') {
        void playPromise
          .then(() => {
            if (!this.active) {
              el.pause();
              el.currentTime = 0;
            }
          })
          .catch(() => {
            // Ignore autoplay errors
          });
      } else if (!this.active) {
        el.pause();
      }
    } catch {
      // Ignore
    }
  }

  activate(
    handlers: MediaSessionHandlers,
    info: MediaSessionDisplayInfo,
    state: 'playing' | 'paused' = 'playing'
  ): boolean {
    if (!this.isSupported()) return false;
    const ms = navigator.mediaSession;
    this.active = true;
    this.playbackState = state;

    this.#ensureAudioElement();
    if (this.keepAliveAudio) {
      try {
        if (state === 'playing') {
          const playPromise = this.keepAliveAudio.play();
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(() => {
              // Autoplay may be blocked if not triggered from a user gesture
            });
          }
        } else {
          this.keepAliveAudio.pause();
        }
      } catch {
        // Ignore playback errors in restricted environments
      }
    }

    this.#setMetadata(info);
    try {
      ms.playbackState = state;
    } catch {
      // Ignore read-only/unsupported environments
    }

    if (!this.visibilityListener && typeof document !== 'undefined') {
      this.visibilityListener = () => {
        if (
          document.visibilityState === 'visible' &&
          this.active &&
          this.playbackState === 'playing' &&
          this.keepAliveAudio?.paused
        ) {
          try {
            const p = this.keepAliveAudio.play();
            if (p && typeof p.catch === 'function') p.catch(() => {});
          } catch {
            // Ignore
          }
        }
      };
      document.addEventListener('visibilitychange', this.visibilityListener);
    }

    const bind = (action: MediaSessionAction, fn: () => void) => {
      try {
        ms.setActionHandler(action, fn);
      } catch {
        // Some browsers reject individual MediaSession actions
      }
    };

    bind('play', handlers.onPlay);
    bind('pause', handlers.onPause);
    bind('nexttrack', handlers.onNextTrack);
    bind('previoustrack', handlers.onPreviousTrack);
    return true;
  }

  updateState(state: 'playing' | 'paused', info?: MediaSessionDisplayInfo): void {
    if (!this.active || !this.isSupported()) return;
    this.playbackState = state;
    try {
      navigator.mediaSession.playbackState = state;
    } catch {
      // Ignore
    }
    if (info) this.#setMetadata(info);
    if (this.keepAliveAudio) {
      try {
        if (state === 'playing' && this.keepAliveAudio.paused) {
          const p = this.keepAliveAudio.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } else if (state === 'paused' && !this.keepAliveAudio.paused) {
          this.keepAliveAudio.pause();
        }
      } catch {
        // Ignore
      }
    }
  }

  deactivate(): void {
    if (!this.active && !this.keepAliveAudio) return;
    this.active = false;
    this.playbackState = 'none';

    if (this.keepAliveAudio) {
      try {
        this.keepAliveAudio.pause();
        this.keepAliveAudio.currentTime = 0;
      } catch {
        // Ignore
      }
    }

    if (this.visibilityListener && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityListener);
      this.visibilityListener = null;
    }

    if (this.isSupported()) {
      const ms = navigator.mediaSession;
      for (const action of HANDLED_ACTIONS) {
        try {
          ms.setActionHandler(action, null);
        } catch {
          // Ignore
        }
      }
      try {
        ms.metadata = null;
        ms.playbackState = 'none';
      } catch {
        // Ignore
      }
    }
  }

  destroy(): void {
    this.deactivate();
    if (this.keepAliveAudio) {
      try {
        this.keepAliveAudio.src = '';
      } catch {
        // Ignore
      }
      this.keepAliveAudio = null;
    }
    if (this.blobUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      try {
        URL.revokeObjectURL(this.blobUrl);
      } catch {
        // Ignore
      }
      this.blobUrl = null;
    }
  }

  getPlaybackState(): MediaSessionPlaybackState {
    return this.playbackState;
  }

  #ensureAudioElement(): void {
    if (this.keepAliveAudio || typeof Audio === 'undefined') return;
    if (!this.blobUrl) {
      this.blobUrl = buildKeepAliveWavBlobUrl();
    }
    if (!this.blobUrl) return;
    try {
      const el = new Audio(this.blobUrl);
      el.loop = true;
      el.volume = 1.0;
      el.preload = 'auto';
      el.setAttribute?.('playsinline', 'true');
      this.keepAliveAudio = el;
    } catch {
      this.keepAliveAudio = null;
    }
  }

  #setMetadata(info: MediaSessionDisplayInfo): void {
    if (!this.isSupported()) return;
    try {
      if (typeof MediaMetadata !== 'undefined') {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: info.title,
          artist: info.artist || 'PACELINE Audio Coach',
          album: info.album || 'Hands-Free TWS',
          artwork: [
            { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          ],
        });
      }
    } catch {
      // Ignore metadata assignment errors
    }
  }
}
