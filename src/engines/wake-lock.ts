/**
 * Encapsulates Screen Wake Lock acquisition, release, and honest fallback notices.
 */
export class WakeLockController {
  supported: boolean;
  active = false;
  notice: string | null = null;
  private sentinel: WakeLockSentinel | null = null;
  private acquireInFlight: Promise<void> | null = null;
  private desiredActive = false;
  private onChange: () => void;

  constructor(onChange: () => void) {
    this.onChange = onChange;
    this.supported =
      typeof navigator !== 'undefined' &&
      'wakeLock' in navigator &&
      typeof navigator.wakeLock?.request === 'function';
  }

  async acquire(): Promise<void> {
    this.desiredActive = true;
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
        this.sentinel.addEventListener('release', () => {
          if (this.sentinel === nextSentinel) {
            this.sentinel = null;
          }
          this.active = false;
          this.onChange();
        });
      } catch {
        this.active = false;
        this.notice = 'Could not keep screen awake. Keep this page open while running.';
      } finally {
        this.acquireInFlight = null;
        this.onChange();
      }
    })();
    return this.acquireInFlight;
  }

  async release(): Promise<void> {
    this.desiredActive = false;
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
