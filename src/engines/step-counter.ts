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
} as const);

export type StepSensorStatus = (typeof STEP_SENSOR_STATUS)[keyof typeof STEP_SENSOR_STATUS];

export interface StepSensorSnapshot {
  supported: boolean;
  insecureContext: boolean;
  requiresPermission: boolean;
  status: StepSensorStatus;
  sensorConfirmed: boolean;
  steps: number | null;
}

export type StepSnapshot = StepSensorSnapshot;

export interface StepCounterOptions {
  onStep?: (steps: number) => void;
  onStatusChange?: (snapshot: StepSensorSnapshot) => void;
}

interface MotionVector {
  x: number | null;
  y: number | null;
  z: number | null;
}

interface MotionEventLike {
  accelerationIncludingGravity?: MotionVector | null;
  acceleration?: MotionVector | null;
}

type DeviceMotionCtor = { requestPermission?: () => Promise<string> };

function getMotionCtor(): DeviceMotionCtor | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { DeviceMotionEvent?: DeviceMotionCtor }).DeviceMotionEvent;
}

export class StepCounterEngine {
  onStep: ((steps: number) => void) | null;
  onStatusChange: ((snapshot: StepSensorSnapshot) => void) | null;
  supported: boolean;
  insecureContext: boolean;
  requiresPermission: boolean;
  listening: boolean;
  counting: boolean;
  sensorConfirmed: boolean;
  steps: number;
  gravityBaseline: number | null;
  linearBaseline: number | null;
  filteredAccel: number;
  lastSampleTsMs: number | null;
  wasAboveThreshold: boolean;
  lastStepTsMs: number;
  status: StepSensorStatus;
  #boundHandleMotion: (event: MotionEventLike) => void;

  constructor(options: StepCounterOptions = {}) {
    this.onStep = typeof options.onStep === 'function' ? options.onStep : null;
    this.onStatusChange =
      typeof options.onStatusChange === 'function' ? options.onStatusChange : null;

    const hasWindow = typeof window !== 'undefined';
    this.supported = hasWindow && 'DeviceMotionEvent' in window;
    this.insecureContext = hasWindow && window.isSecureContext === false;
    this.requiresPermission =
      this.supported && typeof getMotionCtor()?.requestPermission === 'function';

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

    this.#boundHandleMotion = (event: MotionEventLike) => this.#handleDeviceMotion(event);
  }

  #setStatus(nextStatus: StepSensorStatus): void {
    if (this.status === nextStatus) return;
    this.status = nextStatus;
    this.onStatusChange?.(this.getSnapshot());
  }

  #attachListener(): void {
    if (!this.supported || this.listening || typeof window === 'undefined') return;
    window.addEventListener(
      'devicemotion',
      this.#boundHandleMotion as unknown as EventListener,
      { passive: true }
    );
    this.listening = true;
    if (!this.sensorConfirmed) {
      this.#setStatus(STEP_SENSOR_STATUS.WAITING);
    }
  }

  #handleDeviceMotion(event: MotionEventLike | null | undefined): void {
    const accG = event?.accelerationIncludingGravity;
    if (
      accG &&
      Number.isFinite(accG.x) &&
      Number.isFinite(accG.y) &&
      Number.isFinite(accG.z)
    ) {
      this.processAcceleration(accG.x as number, accG.y as number, accG.z as number, Date.now());
      return;
    }

    const accLin = event?.acceleration;
    if (
      accLin &&
      Number.isFinite(accLin.x) &&
      Number.isFinite(accLin.y) &&
      Number.isFinite(accLin.z)
    ) {
      this.processLinearAcceleration(
        accLin.x as number,
        accLin.y as number,
        accLin.z as number,
        Date.now()
      );
    }
  }

  #confirmActive(): void {
    const newlyConfirmed = !this.sensorConfirmed;
    this.sensorConfirmed = true;
    if (newlyConfirmed || this.status !== STEP_SENSOR_STATUS.ACTIVE) {
      this.#setStatus(STEP_SENSOR_STATUS.ACTIVE);
    }
  }

  #detectStepFromDynamic(dynamicMag: number, dtSec: number, timestampMs: number): boolean {
    // 55ms LPF suppresses high-frequency hand vibration while preserving 1.2-2.4 Hz walking waves
    const alphaS = dtSec / (0.055 + dtSec);
    this.filteredAccel += alphaS * (dynamicMag - this.filteredAccel);

    // Require heel-strike peak (>= 0.58 m/s²), full negative swing trough (<= -0.15 m/s²)
    // before re-arming, and >= 400ms refractory lockout (max ~150 spm) to prevent toe-off double counts.
    if (
      !this.wasAboveThreshold &&
      this.filteredAccel >= 0.58 &&
      timestampMs - this.lastStepTsMs >= 400
    ) {
      this.wasAboveThreshold = true;
      if (this.counting) {
        this.steps += 1;
        this.lastStepTsMs = timestampMs;
        this.onStep?.(this.steps);
        return true;
      }
    } else if (this.wasAboveThreshold && this.filteredAccel <= -0.15) {
      this.wasAboveThreshold = false;
    }

    return false;
  }

  /**
   * Ensures passive listener is attached on platforms that do not require an iOS prompt
   * (e.g. Android Chrome) so sensor confirmation can be detected cleanly.
   */
  initPassiveProbe(): void {
    if (!this.supported || this.requiresPermission) return;
    this.#attachListener();
  }

  /**
   * Requests Motion sensor permission (must run inside user gesture on iOS 13+).
   */
  async requestPermission(): Promise<boolean> {
    if (!this.supported) {
      this.#setStatus(STEP_SENSOR_STATUS.UNSUPPORTED);
      return false;
    }

    if (this.requiresPermission) {
      try {
        const result = await getMotionCtor()?.requestPermission?.();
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
  processAcceleration(ax: number, ay: number, az: number, timestampMs: number = Date.now()): boolean {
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

    const dtSec = Math.min(0.25, Math.max(0.005, (timestampMs - (this.lastSampleTsMs as number)) / 1000));
    this.lastSampleTsMs = timestampMs;

    const alphaG = dtSec / (0.9 + dtSec);
    this.gravityBaseline += alphaG * (mag - this.gravityBaseline);
    const dynamicMag = mag - this.gravityBaseline;

    return this.#detectStepFromDynamic(dynamicMag, dtSec, timestampMs);
  }

  /**
   * Fallback step detector when browsers only populate gravity-free event.acceleration.
   */
  processLinearAcceleration(
    ax: number,
    ay: number,
    az: number,
    timestampMs: number = Date.now()
  ): boolean {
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

    const dtSec = Math.min(0.25, Math.max(0.005, (timestampMs - (this.lastSampleTsMs as number)) / 1000));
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

  startCounting(initialSteps: number = 0): void {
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

  pauseCounting(): void {
    this.counting = false;
    this.wasAboveThreshold = false;
  }

  resumeCounting(): void {
    this.counting = true;
    this.wasAboveThreshold = false;
    this.filteredAccel = 0;
    this.lastSampleTsMs = null;
    if (this.supported && !this.requiresPermission && !this.listening) {
      this.#attachListener();
    }
  }

  stopAndReset(): void {
    this.counting = false;
    this.steps = 0;
    this.gravityBaseline = null;
    this.linearBaseline = null;
    this.filteredAccel = 0;
    this.lastSampleTsMs = null;
    this.wasAboveThreshold = false;
    this.lastStepTsMs = 0;
  }

  destroy(): void {
    this.counting = false;
    if (this.listening && typeof window !== 'undefined') {
      window.removeEventListener('devicemotion', this.#boundHandleMotion as unknown as EventListener);
      this.listening = false;
    }
  }

  getSnapshot(): StepSensorSnapshot {
    return {
      supported: this.supported,
      insecureContext: this.insecureContext,
      requiresPermission: this.requiresPermission,
      status: this.status,
      sensorConfirmed: this.sensorConfirmed,
      // P1-9: Preserve recovered step counts on iOS 13+ even before motion permission is re-granted
      steps: this.sensorConfirmed || this.steps > 0 ? this.steps : null,
    };
  }
}
