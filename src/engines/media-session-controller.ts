/**
 * MediaSessionController — Hands-free Bluetooth TWS / Lock-Screen workout control.
 *
 * Only activated when the user explicitly selects `twsMode === 'hands_free'`
 * (runs without background music). Plays a tiny in-memory silent WAV loop so
 * mobile browsers route Bluetooth AVRCP earbud buttons (Play/Pause, Next, Prev)
 * to PACELINE, and cleanly releases audio focus as soon as the session ends or
 * the user switches back to `with_music`.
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

let cachedSilentWavUri: string | null = null;

function buildSilentWavDataUri(): string {
  if (cachedSilentWavUri) return cachedSilentWavUri;
  // 0.5s of 8kHz 8-bit unsigned mono PCM silence (0x80)
  const sampleRate = 8000;
  const numSamples = 4000;
  const buffer = new Uint8Array(44 + numSamples);
  const view = new DataView(buffer.buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      buffer[offset + i] = text.charCodeAt(i);
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + numSamples, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate, true); // byte rate
  view.setUint16(32, 1, true); // block align
  view.setUint16(34, 8, true); // bits per sample
  writeAscii(36, 'data');
  view.setUint32(40, numSamples, true);
  buffer.fill(0x80, 44);

  let binary = '';
  for (let i = 0; i < buffer.length; i += 1) {
    binary += String.fromCharCode(buffer[i]);
  }
  const encoded = typeof btoa === 'function' ? btoa(binary) : '';
  cachedSilentWavUri = encoded ? `data:audio/wav;base64,${encoded}` : '';
  return cachedSilentWavUri;
}

export class MediaSessionController {
  private active = false;
  private keepAliveAudio: HTMLAudioElement | null = null;
  private playbackState: MediaSessionPlaybackState = 'none';

  isSupported(): boolean {
    return typeof navigator !== 'undefined' && Boolean(navigator.mediaSession);
  }

  isActive(): boolean {
    return this.active;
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
        const playPromise = this.keepAliveAudio.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {
            // Autoplay may be blocked if not triggered from a user gesture; handlers still bind cleanly
          });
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
    // Keep silent loop alive during active/paused workout so TWS Play button can still resume the run
    if (this.keepAliveAudio && this.keepAliveAudio.paused) {
      try {
        const p = this.keepAliveAudio.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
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
  }

  getPlaybackState(): MediaSessionPlaybackState {
    return this.playbackState;
  }

  #ensureAudioElement(): void {
    if (this.keepAliveAudio || typeof Audio === 'undefined') return;
    const uri = buildSilentWavDataUri();
    if (!uri) return;
    try {
      const el = new Audio(uri);
      el.loop = true;
      el.volume = 0.01;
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
