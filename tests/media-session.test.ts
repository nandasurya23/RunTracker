import { describe, expect, it } from 'vitest';
import { MediaSessionController } from '@/engines/media-session-controller';

describe('media-session-controller', () => {
  it('binds TWS action handlers on activate, invokes callbacks, and clears cleanly on deactivate', () => {
    const handlers = new Map<string, (() => void) | null>();
    const mockMediaSession: {
      metadata: unknown;
      playbackState: MediaSessionPlaybackState;
      setActionHandler: (action: string, handler: (() => void) | null) => void;
    } = {
      metadata: null,
      playbackState: 'none',
      setActionHandler: (action, handler) => {
        handlers.set(action, handler);
      },
    };

    const origNav = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      value: { mediaSession: mockMediaSession },
      configurable: true,
    });

    try {
      const ctrl = new MediaSessionController();
      expect(ctrl.isSupported()).toBe(true);
      expect(ctrl.isActive()).toBe(false);

      const calls: string[] = [];
      const ok = ctrl.activate(
        {
          onPlay: () => calls.push('play'),
          onPause: () => calls.push('pause'),
          onNextTrack: () => calls.push('next'),
          onPreviousTrack: () => calls.push('prev'),
        },
        { title: 'PACELINE · Running' },
        'playing'
      );

      expect(ok).toBe(true);
      expect(ctrl.isActive()).toBe(true);
      expect(mockMediaSession.playbackState).toBe('playing');

      handlers.get('pause')?.();
      handlers.get('play')?.();
      handlers.get('nexttrack')?.();
      handlers.get('previoustrack')?.();
      expect(calls).toEqual(['pause', 'play', 'next', 'prev']);

      ctrl.updateState('paused', { title: 'PACELINE · Paused' });
      expect(mockMediaSession.playbackState).toBe('paused');

      ctrl.deactivate();
      expect(ctrl.isActive()).toBe(false);
      expect(mockMediaSession.playbackState).toBe('none');
      expect(mockMediaSession.metadata).toBeNull();
      expect(handlers.get('play')).toBeNull();
      expect(handlers.get('pause')).toBeNull();
      expect(handlers.get('nexttrack')).toBeNull();
      expect(handlers.get('previoustrack')).toBeNull();
    } finally {
      Object.defineProperty(globalThis, 'navigator', {
        value: origNav,
        configurable: true,
      });
    }
  });

  it('degrades gracefully when navigator.mediaSession is unavailable', () => {
    const origNav = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      value: {},
      configurable: true,
    });
    try {
      const ctrl = new MediaSessionController();
      expect(ctrl.isSupported()).toBe(false);
      expect(
        ctrl.activate(
          { onPlay: () => {}, onPause: () => {}, onNextTrack: () => {}, onPreviousTrack: () => {} },
          { title: 'Test' }
        )
      ).toBe(false);
      ctrl.deactivate();
    } finally {
      Object.defineProperty(globalThis, 'navigator', {
        value: origNav,
        configurable: true,
      });
    }
  });
});
