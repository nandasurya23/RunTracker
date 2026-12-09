'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Lightweight 60fps cubic ease-out number interpolator for smooth live metrics.
 * Only runs requestAnimationFrame during the short transition (~320ms), 0% CPU when idle.
 */
export function useSmoothNumber(
  target: number | null,
  durationMs = 320
): number | null {
  const [display, setDisplay] = useState<number | null>(target);
  const currentRef = useRef<number | null>(target);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (target === null || !Number.isFinite(target)) {
      currentRef.current = target;
      setDisplay(target);
      return;
    }

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const from = currentRef.current;
    if (
      prefersReduced ||
      from === null ||
      !Number.isFinite(from) ||
      Math.abs(target - from) < 1e-4
    ) {
      currentRef.current = target;
      setDisplay(target);
      return;
    }

    const startMs = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - startMs) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const val = from + (target - from) * eased;
      currentRef.current = val;
      setDisplay(val);
      if (t < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [target, durationMs]);

  return display;
}
