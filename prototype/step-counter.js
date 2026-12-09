/**
 * Step Counter Engine (Real DeviceMotionEvent Accelerometer)
 * Measures walking steps honestly when a physical accelerometer is present and permitted.
 * Never fabricates steps from GPS distance or estimates.
 */

export const STEP_SENSOR_STATUS = Object.freeze({
  UNSUPPORTED: 'unsupported',
  PROMPT: 'prompt',
  WAITING: 'waiting',
  ACTIVE: 'active',
  DENIED: 'denied',
});

export class StepCounterEngine {
  constructor(options = {}) {
    this.onStep = typeof options.onStep === 'function' ? options.onStep : null;
    this.onStatusChange =
      typeof options.onStatusChange === 'function' ? options.onStatusChange : null;

    const hasWindow = typeof window !== 'undefined';
    this.supported = hasWindow && 'DeviceMotionEvent' in window;
    this.insecureContext = hasWindow && window.isSecureContext === false;
    this.requiresPermission =
      this.supported && typeof window.DeviceMotionEvent.requestPermission === 'function';

    this.listening = false;
    this.counting = false;
    this.sensorConfirmed = false;
    this.steps = 0;

    this.gravityBaseline = null;
    this.linearBaseline = null;
    this.filteredAccel = 0;
    this.lastSampleTsMs = null;
    this.wasAboveThreshold = false;
    this.lastStepTsMs = 0;

    this.status = !this.supported
      ? STEP_SENSOR_STATUS.UNSUPPORTED
      : this.requiresPermission
        ? STEP_SENSOR_STATUS.PROMPT
        : STEP_SENSOR_STATUS.WAITING;

    this.#boundHandleMotion = (event) => this.#handleDeviceMotion(event);
  }

  #boundHandleMotion;

  #setStatus(nextStatus) {
    if (this.status === nextStatus) return;
    this.status = nextStatus;
    this.onStatusChange?.(this.getSnapshot());
  }

  #attachListener() {
    if (!this.supported || this.listening || typeof window === 'undefined') return;
    window.addEventListener('devicemotion', this.#boundHandleMotion, { passive: true });
    this.listening = true;
    if (!this.sensorConfirmed) {
      this.#setStatus(STEP_SENSOR_STATUS.WAITING);
    }
  }

  #handleDeviceMotion(event) {
    const accG = event?.accelerationIncludingGravity;
    if (
      accG &&
      Number.isFinite(accG.x) &&
      Number.isFinite(accG.y) &&
      Number.isFinite(accG.z)
    ) {
      this.processAcceleration(accG.x, accG.y, accG.z, Date.now());
      return;
    }

    const accLin = event?.acceleration;
    if (
      accLin &&
      Number.isFinite(accLin.x) &&
      Number.isFinite(accLin.y) &&
      Number.isFinite(accLin.z)
    ) {
      this.processLinearAcceleration(accLin.x, accLin.y, accLin.z, Date.now());
    }
  }

  #confirmActive() {
    const newlyConfirmed = !this.sensorConfirmed;
    this.sensorConfirmed = true;
    if (newlyConfirmed || this.status !== STEP_SENSOR_STATUS.ACTIVE) {
      this.#setStatus(STEP_SENSOR_STATUS.ACTIVE);
    }
  }

  #detectStepFromDynamic(dynamicMag, dtSec, timestampMs) {
    const alphaS = dtSec / (0.04 + dtSec);
    this.filteredAccel += alphaS * (dynamicMag - this.filteredAccel);

    if (
      !this.wasAboveThreshold &&
      this.filteredAccel >= 0.55 &&
      timestampMs - this.lastStepTsMs >= 300
    ) {
      this.wasAboveThreshold = true;
      if (this.counting) {
        this.steps += 1;
        this.lastStepTsMs = timestampMs;
        this.onStep?.(this.steps);
        return true;
      }
    } else if (this.wasAboveThreshold && this.filteredAccel <= 0.20) {
      this.wasAboveThreshold = false;
    }

    return false;
  }

  /**
   * Ensures passive listener is attached on platforms that do not require an iOS prompt
   * (e.g. Android Chrome) so sensor confirmation can be detected cleanly.
   */
  initPassiveProbe() {
    if (!this.supported || this.requiresPermission) return;
    this.#attachListener();
  }

  /**
   * Requests Motion sensor permission (must run inside user gesture on iOS 13+).
   */
  async requestPermission() {
    if (!this.supported) {
      this.#setStatus(STEP_SENSOR_STATUS.UNSUPPORTED);
      return false;
    }

    if (this.requiresPermission) {
      try {
        const result = await window.DeviceMotionEvent.requestPermission();
        if (result === 'granted') {
          this.#attachListener();
          return true;
        }
        this.#setStatus(STEP_SENSOR_STATUS.DENIED);
        return false;
      } catch {
        this.#setStatus(STEP_SENSOR_STATUS.DENIED);
        return false;
      }
    }

    this.#attachListener();
    return true;
  }

  /**
   * dt-adaptive 3-axis magnitude + gravity baseline LPF + rising-edge step detector.
   */
  processAcceleration(ax, ay, az, timestampMs = Date.now()) {
    if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(az)) {
      return false;
    }

    this.#confirmActive();

    const mag = Math.sqrt(ax * ax + ay * ay + az * az);
    if (
      this.gravityBaseline === null ||
      (this.lastSampleTsMs !== null && timestampMs - this.lastSampleTsMs > 1000)
    ) {
      this.gravityBaseline = mag;
      this.filteredAccel = 0;
      this.lastSampleTsMs = timestampMs;
      return false;
    }

    const dtSec = Math.min(0.25, Math.max(0.005, (timestampMs - this.lastSampleTsMs) / 1000));
    this.lastSampleTsMs = timestampMs;

    const alphaG = dtSec / (0.9 + dtSec);
    this.gravityBaseline += alphaG * (mag - this.gravityBaseline);
    const dynamicMag = mag - this.gravityBaseline;

    return this.#detectStepFromDynamic(dynamicMag, dtSec, timestampMs);
  }

  /**
   * Fallback step detector when browsers only populate gravity-free event.acceleration.
   */
  processLinearAcceleration(ax, ay, az, timestampMs = Date.now()) {
    if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(az)) {
      return false;
    }

    this.#confirmActive();

    const mag = Math.sqrt(ax * ax + ay * ay + az * az);
    if (
      this.linearBaseline === null ||
      (this.lastSampleTsMs !== null && timestampMs - this.lastSampleTsMs > 1000)
    ) {
      this.linearBaseline = mag;
      this.filteredAccel = 0;
      this.lastSampleTsMs = timestampMs;
      return false;
    }

    const dtSec = Math.min(0.25, Math.max(0.005, (timestampMs - this.lastSampleTsMs) / 1000));
    this.lastSampleTsMs = timestampMs;

    const alphaG = dtSec / (0.9 + dtSec);
    this.linearBaseline += alphaG * (mag - this.linearBaseline);
    const dynamicMag = mag - this.linearBaseline;

    const alphaS = dtSec / (0.04 + dtSec);
    this.filteredAccel += alphaS * (dynamicMag - this.filteredAccel);

    if (
      !this.wasAboveThreshold &&
      mag >= 0.70 &&
      this.filteredAccel >= 0.20 &&
      timestampMs - this.lastStepTsMs >= 400
    ) {
      this.wasAboveThreshold = true;
      if (this.counting) {
        this.steps += 1;
        this.lastStepTsMs = timestampMs;
        this.onStep?.(this.steps);
        return true;
      }
    } else if (this.wasAboveThreshold && this.filteredAccel <= 0.0) {
      this.wasAboveThreshold = false;
    }

    return false;
  }

  startCounting(initialSteps = 0) {
    this.steps = Number.isFinite(initialSteps) && initialSteps >= 0 ? Math.floor(initialSteps) : 0;
    this.wasAboveThreshold = false;
    this.lastStepTsMs = 0;
    this.filteredAccel = 0;
    this.lastSampleTsMs = null;
    this.counting = true;
    if (this.supported && !this.requiresPermission && !this.listening) {
      this.#attachListener();
    }
  }

  pauseCounting() {
    this.counting = false;
    this.wasAboveThreshold = false;
  }

  resumeCounting() {
    this.counting = true;
    this.wasAboveThreshold = false;
    this.filteredAccel = 0;
    this.lastSampleTsMs = null;
    if (this.supported && !this.requiresPermission && !this.listening) {
      this.#attachListener();
    }
  }

  stopAndReset() {
    this.counting = false;
    this.steps = 0;
    this.gravityBaseline = null;
    this.linearBaseline = null;
    this.filteredAccel = 0;
    this.lastSampleTsMs = null;
    this.wasAboveThreshold = false;
    this.lastStepTsMs = 0;
  }

  destroy() {
    this.counting = false;
    if (this.listening && typeof window !== 'undefined') {
      window.removeEventListener('devicemotion', this.#boundHandleMotion);
      this.listening = false;
    }
  }

  getSnapshot() {
    return {
      supported: this.supported,
      insecureContext: this.insecureContext,
      requiresPermission: this.requiresPermission,
      status: this.status,
      sensorConfirmed: this.sensorConfirmed,
      steps: this.sensorConfirmed ? this.steps : null,
    };
  }
}
