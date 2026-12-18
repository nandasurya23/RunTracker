/**
 * Encapsulates Screen Wake Lock acquisition, release, automatic retry on
 * unexpected release / focus / user gesture, and honest fallback notices.
 */
export class WakeLockController {
  supported: boolean;
  active = false;
  notice: string | null = null;
  private sentinel: WakeLockSentinel | null = null;
  private acquireInFlight: Promise<void> | null = null;
  private desiredActive = false;
  private retryTimerId: ReturnType<typeof setTimeout> | null = null;
  private unbindGestureRetry: (() => void) | null = null;
  private onChange: () => void;

  constructor(onChange: () => void) {
    this.onChange = onChange;
    this.supported =
      typeof navigator !== 'undefined' &&
      'wakeLock' in navigator &&
      typeof navigator.wakeLock?.request === 'function';
  }

  #clearRetryTimer(): void {
    if (this.retryTimerId !== null) {
      clearTimeout(this.retryTimerId);
      this.retryTimerId = null;
    }
  }

  #disarmGestureRetry(): void {
    if (this.unbindGestureRetry) {
      this.unbindGestureRetry();
      this.unbindGestureRetry = null;
    }
  }

  #armGestureRetry(): void {
    if (this.unbindGestureRetry || typeof window === 'undefined' || !this.supported) return;
    const onGesture = () => {
      this.#disarmGestureRetry();
      if (
        this.desiredActive &&
        !this.active &&
        (typeof document === 'undefined' || document.visibilityState === 'visible')
      ) {
        void this.acquire();
      }
    };
    window.addEventListener('pointerdown', onGesture, { passive: true, once: true });
    window.addEventListener('touchstart', onGesture, { passive: true, once: true });
    this.unbindGestureRetry = () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('touchstart', onGesture);
    };
  }

  async acquire(): Promise<void> {
    this.desiredActive = true;
    this.#clearRetryTimer();
    if (!this.supported) {
      this.active = false;
      this.notice =
        'This browser cannot keep the screen awake automatically. Keep the screen open while running.';
      this.onChange();
      return;
    }
    if (this.acquireInFlight) return this.acquireInFlight;
    this.acquireInFlight = (async () => {
      try {
        if (this.sentinel && !this.sentinel.released) {
          this.active = true;
          this.notice = null;
          this.#disarmGestureRetry();
          return;
        }
        const nextSentinel = await navigator.wakeLock.request('screen');
        if (!this.desiredActive) {
          void nextSentinel.release().catch(() => {});
          this.active = false;
          return;
        }
        if (this.sentinel && !this.sentinel.released && this.sentinel !== nextSentinel) {
          void this.sentinel.release().catch(() => {});
        }
        this.sentinel = nextSentinel;
        this.active = Boolean(this.sentinel);
        this.notice = null;
        this.#disarmGestureRetry();
        this.sentinel.addEventListener('release', () => {
          if (this.sentinel === nextSentinel) {
            this.sentinel = null;
          }
          this.active = false;
          if (
            this.desiredActive &&
            typeof document !== 'undefined' &&
            document.visibilityState === 'visible'
          ) {
            // OS or low-power mode released Wake Lock while visible: attempt 1 delayed re-acquire
            this.#clearRetryTimer();
            this.retryTimerId = setTimeout(() => {
              this.retryTimerId = null;
              if (
                this.desiredActive &&
                !this.active &&
                document.visibilityState === 'visible'
              ) {
                void this.acquire();
              }
            }, 300);
            this.#armGestureRetry();
          }
          this.onChange();
        });
      } catch {
        this.active = false;
        this.notice = 'Could not keep screen awake. Keep this page open while running.';
        if (this.desiredActive) {
          this.#armGestureRetry();
        }
      } finally {
        this.acquireInFlight = null;
        this.onChange();
      }
    })();
    return this.acquireInFlight;
  }

  async release(): Promise<void> {
    this.desiredActive = false;
    this.#clearRetryTimer();
    this.#disarmGestureRetry();
    this.notice = null;
    if (this.sentinel) {
      const target = this.sentinel;
      this.sentinel = null;
      try {
        await target.release();
      } catch {
        // Ignore release errors
      }
    }
    this.active = false;
    this.onChange();
  }
}
