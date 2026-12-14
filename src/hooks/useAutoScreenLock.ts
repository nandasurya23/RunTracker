'use client';

import { useEffect } from 'react';

const AUTO_LOCK_IDLE_MS = 15000;

interface UseAutoScreenLockOptions {
  isRecording: boolean;
  autoLockEnabled: boolean;
  isScreenLocked: boolean;
  anyModalOpen: boolean;
  onLock: () => void;
}

/**
 * Automatically enables Touch Lock during active RECORDING after 15s of
 * pointer inactivity (resets on tap while unlocked).
 */
export function useAutoScreenLock({
  isRecording,
  autoLockEnabled,
  isScreenLocked,
  anyModalOpen,
  onLock,
}: UseAutoScreenLockOptions) {
  useEffect(() => {
    if (!isRecording || !autoLockEnabled || isScreenLocked || anyModalOpen) {
      return;
    }
    if (typeof window === 'undefined') return;

    let timerId: ReturnType<typeof setTimeout> | null = null;
    const armTimer = () => {
      if (timerId !== null) clearTimeout(timerId);
      timerId = setTimeout(() => {
        onLock();
      }, AUTO_LOCK_IDLE_MS);
    };

    armTimer();
    window.addEventListener('pointerdown', armTimer, { passive: true });
    return () => {
      if (timerId !== null) clearTimeout(timerId);
      window.removeEventListener('pointerdown', armTimer);
    };
  }, [isRecording, autoLockEnabled, isScreenLocked, anyModalOpen, onLock]);
}

/**
 * Syncs document theme (`data-theme`), browser `meta[name="theme-color"]`,
 * and `modal-open` scroll-lock class.
 */
export function useShellDocumentSync(
  isDaylight: boolean,
  isScreenLocked: boolean,
  anyModalOpen: boolean
) {
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.theme = isDaylight ? 'light' : 'dark';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', isScreenLocked ? '#000000' : isDaylight ? '#ffffff' : '#0a0b0d');
    }
  }, [isDaylight, isScreenLocked]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('modal-open', anyModalOpen);
    return () => {
      document.documentElement.classList.remove('modal-open');
    };
  }, [anyModalOpen]);
}

/**
 * Registers Escape-key dismissal when any modal/sheet is open.
 */
export function useEscapeKeyHandler(enabled: boolean, onEscape: () => void) {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      onEscape();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled, onEscape]);
}
