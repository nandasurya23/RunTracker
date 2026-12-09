/**
 * Encapsulates Screen Wake Lock acquisition, release, and honest fallback notices.
 */
export class WakeLockController {
  supported: boolean;
  active = false;
  notice: string | null = null;
  private sentinel: WakeLockSentinel | null = null;
  private onChange: () => void;

  constructor(onChange: () => void) {
    this.onChange = onChange;
    this.supported =
      typeof navigator !== 'undefined' &&
      'wakeLock' in navigator &&
      typeof navigator.wakeLock?.request === 'function';
  }

  async acquire(): Promise<void> {
    if (!this.supported) {
      this.active = false;
      this.notice =
        'Screen Wake Lock is not supported in this browser. Keep the screen awake while running.';
      return;
    }
    try {
      if (this.sentinel && !this.sentinel.released) {
        this.active = true;
        this.notice = null;
        return;
      }
      this.sentinel = await navigator.wakeLock.request('screen');
      this.active = Boolean(this.sentinel);
      this.notice = null;
      this.sentinel.addEventListener('release', () => {
        this.active = false;
        this.onChange();
      });
    } catch {
      this.active = false;
      this.notice = 'Could not keep screen awake. Keep this page open while running.';
    }
  }

  async release(): Promise<void> {
    if (this.sentinel) {
      try {
        await this.sentinel.release();
      } catch {
        // Ignore release errors
      }
      this.sentinel = null;
    }
    this.active = false;
  }
}
