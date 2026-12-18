import { afterEach, describe, expect, it, vi } from 'vitest';
import { StorageManager } from '@/engines/storage-manager';
import {
  clearEmergencyCheckpoint,
  loadEmergencyCheckpoint,
  saveEmergencyCheckpoint,
} from '@/engines/emergency-checkpoint';
import { AudioHapticManager, WORKOUT_EVENTS } from '@/engines/audio-manager';
import { WakeLockController } from '@/engines/wake-lock';
import { GpsWatcher } from '@/engines/gps-watcher';

describe('recording protection & audio reliability hardening', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    clearEmergencyCheckpoint();
  });

  it('reconnects and retries saveActiveSnapshot once when IndexedDB throws InvalidStateError', async () => {
    const sm = new StorageManager();
    const writtenSessions: unknown[] = [];
    const writtenPoints: unknown[] = [];

    const workingDb = {
      transaction: () => {
        const tx: Record<string, unknown> = {
          oncomplete: null,
          onerror: null,
          onabort: null,
          objectStore: (name: string) => ({
            put: (rec: unknown) => {
              if (name === 'active_session') writtenSessions.push(rec);
              queueMicrotask(() => {
                (tx.oncomplete as (() => void) | null)?.();
              });
            },
            add: (pt: unknown) => {
              writtenPoints.push(pt);
              return { onerror: null };
            },
          }),
        };
        return tx;
      },
    };

    const closedDb = {
      transaction: () => {
        const err = new Error('The database connection is closing.');
        err.name = 'InvalidStateError';
        throw err;
      },
    };

    (sm as unknown as { db: unknown; available: boolean }).db = closedDb;
    (sm as unknown as { db: unknown; available: boolean }).available = true;
    sm.init = async () => {
      (sm as unknown as { db: unknown; available: boolean }).db = workingDb;
      (sm as unknown as { db: unknown; available: boolean }).available = true;
      return sm.getStatus();
    };

    const res = await sm.saveActiveSnapshot(
      {
        sessionId: 'sess_reconnect_1',
        status: 'RECORDING',
        startedAtMs: 1000,
        finishedAtMs: null,
        updatedAtMs: 5000,
        lastActiveSegmentStartMs: 1000,
        lastPausedAtMs: null,
        accumulatedMovingTimeMs: 0,
        accumulatedPausedTimeMs: 0,
        movingDistanceMeters: 120,
        segmentIndex: 0,
        pointCount: 1,
        laps: [],
        revision: 2,
      },
      [
        {
          sessionId: 'sess_reconnect_1',
          seq: 0,
          segmentIndex: 0,
          lat: -6.2,
          lng: 106.8,
          accuracy: 8,
          timestampMs: 5000,
          cumulativeDistanceMeters: 120,
        },
      ]
    );

    expect(res.ok).toBe(true);
    expect(writtenSessions).toHaveLength(1);
    expect(writtenPoints).toHaveLength(1);
  });

  it('recovers from synchronous localStorage emergency checkpoint when IndexedDB is unavailable', async () => {
    const store = new Map<string, string>();
    const origLocalStorage = globalThis.localStorage;
    (globalThis as unknown as Record<string, unknown>).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };

    try {
      const saved = saveEmergencyCheckpoint(
        {
          sessionId: 'sess_emergency_1',
          status: 'RECORDING',
          startedAtMs: 1000,
          finishedAtMs: null,
          updatedAtMs: 6000,
          lastActiveSegmentStartMs: 1000,
          lastPausedAtMs: null,
          accumulatedMovingTimeMs: 0,
          accumulatedPausedTimeMs: 0,
          movingDistanceMeters: 50,
          segmentIndex: 0,
          pointCount: 1,
          laps: [],
          revision: 3,
        },
        [
          {
            sessionId: 'sess_emergency_1',
            seq: 0,
            segmentIndex: 0,
            lat: -6.2,
            lng: 106.8,
            accuracy: 6,
            timestampMs: 6000,
            cumulativeDistanceMeters: 50,
          },
        ]
      );
      expect(saved).toBe(true);
      expect(loadEmergencyCheckpoint()?.session.sessionId).toBe('sess_emergency_1');

      const sm = new StorageManager();
      const recovered = await sm.loadPendingSession();
      expect(recovered).not.toBeNull();
      expect(recovered?.corrupted).toBeFalsy();
      expect(recovered?.session?.sessionId).toBe('sess_emergency_1');
      expect(recovered?.points).toHaveLength(1);
    } finally {
      if (origLocalStorage === undefined) {
        delete (globalThis as unknown as Record<string, unknown>).localStorage;
      } else {
        (globalThis as unknown as Record<string, unknown>).localStorage = origLocalStorage;
      }
    }
  });

  it('does not allow AUTO_PAUSED or AUTO_RESUMED to cancel an active 1 KM split announcement', () => {
    const spoken: string[] = [];
    let cancelled = 0;

    class MockUtterance {
      text: string;
      lang = 'en-US';
      rate = 1;
      pitch = 1;
      volume = 1;
      voice: unknown = null;
      onend?: () => void;
      onerror?: () => void;
      constructor(text: string) {
        this.text = text;
      }
    }

    const mockSynth = {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => [{ name: 'Samantha', lang: 'en-US', localService: true }],
      speak: (u: MockUtterance) => {
        mockSynth.speaking = true;
        spoken.push(u.text);
      },
      cancel: () => {
        cancelled += 1;
        mockSynth.speaking = false;
      },
      resume: () => {},
    };

    const origWindow = globalThis.window;
    (globalThis as unknown as Record<string, unknown>).window = {
      speechSynthesis: mockSynth,
      SpeechSynthesisUtterance: MockUtterance,
      addEventListener: () => {},
      removeEventListener: () => {},
    };

    try {
      const am = new AudioHapticManager();
      am.dispatch(WORKOUT_EVENTS.KILOMETER_COMPLETED, { lapNumber: 1, splitPaceSecPerKm: 320 });
      expect(am.getQueueState().activeEvent).toBe(WORKOUT_EVENTS.KILOMETER_COMPLETED);

      am.dispatch(WORKOUT_EVENTS.AUTO_PAUSED);
      expect(cancelled).toBe(0);
      expect(am.getQueueState().activeEvent).toBe(WORKOUT_EVENTS.KILOMETER_COMPLETED);
      expect(am.getQueueState().queuedEvents).toContain(WORKOUT_EVENTS.AUTO_PAUSED);

      am.destroy();
    } finally {
      if (origWindow === undefined) {
        delete (globalThis as unknown as Record<string, unknown>).window;
      } else {
        (globalThis as unknown as Record<string, unknown>).window = origWindow;
      }
    }
  });

  it('resets GpsWatcher nudgeInFlight on stop() and safety timeout', () => {
    vi.useFakeTimers();
    const origNav = globalThis.navigator;
    (globalThis as unknown as Record<string, unknown>).navigator = {
      geolocation: {
        watchPosition: () => 42,
        clearWatch: () => {},
        // Simulate a hung getCurrentPosition that never invokes callbacks
        getCurrentPosition: () => {},
      },
    };

    try {
      const watcher = new GpsWatcher();
      watcher.start(() => {}, () => {});
      expect(watcher.nudge()).toBe(true);
      expect(watcher.nudgeInFlight).toBe(true);
      expect(watcher.nudge()).toBe(false);

      // Safety timer clears stuck nudgeInFlight after 6.5s
      vi.advanceTimersByTime(6600);
      expect(watcher.nudgeInFlight).toBe(false);

      // stop() also clears nudgeInFlight immediately
      expect(watcher.nudge()).toBe(true);
      expect(watcher.nudgeInFlight).toBe(true);
      watcher.stop();
      expect(watcher.nudgeInFlight).toBe(false);
    } finally {
      if (origNav === undefined) {
        delete (globalThis as unknown as Record<string, unknown>).navigator;
      } else {
        (globalThis as unknown as Record<string, unknown>).navigator = origNav;
      }
    }
  });

  it('clears WakeLockController notice and timers on release()', async () => {
    const wl = new WakeLockController(() => {});
    await wl.acquire();
    // In Node without navigator.wakeLock, supported is false and notice is set
    expect(wl.active).toBe(false);
    expect(wl.notice).toBeTruthy();

    await wl.release();
    expect(wl.active).toBe(false);
    expect(wl.notice).toBeNull();
  });
});
