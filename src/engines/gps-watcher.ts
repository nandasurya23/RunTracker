import {
  DEFAULT_GPS_CONFIG,
  GPS_ERROR_CODES,
  type GpsConfig,
  type GpsError,
  type RawPosition,
} from './gps-math';

/**
 * Single-owner wrapper around navigator.geolocation.watchPosition.
 * Guarantees no duplicate active watchers and classifies platform errors accurately.
 */
export class GpsWatcher {
  config: GpsConfig;
  watchId: number | null = null;
  lastOnPosition: ((pos: RawPosition) => void) | null = null;
  lastOnError: ((err: GpsError) => void) | null = null;
  nudgeInFlight: boolean = false;
  private nudgeSafetyTimerId: ReturnType<typeof setTimeout> | null = null;
  private watchGen = 0;

  constructor(config: Partial<GpsConfig> = DEFAULT_GPS_CONFIG) {
    this.config = { ...DEFAULT_GPS_CONFIG, ...config };
  }

  isSupported(): boolean {
    return (
      typeof navigator !== 'undefined' &&
      'geolocation' in navigator &&
      typeof navigator.geolocation.watchPosition === 'function'
    );
  }

  async checkPermissionState(): Promise<PermissionState | 'unsupported' | 'unknown'> {
    if (!this.isSupported()) return 'unsupported';
    if (
      typeof navigator !== 'undefined' &&
      navigator.permissions &&
      typeof navigator.permissions.query === 'function'
    ) {
      try {
        const status = await navigator.permissions.query({ name: 'geolocation' });
        return status.state; // 'granted' | 'prompt' | 'denied'
      } catch {
        return 'unknown';
      }
    }
    return 'unknown';
  }

  isWatching(): boolean {
    return this.watchId !== null;
  }

  start(
    onPosition?: ((pos: RawPosition) => void) | null,
    onError?: ((err: GpsError) => void) | null
  ): boolean {
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      onError?.({
        code: GPS_ERROR_CODES.PERMISSION_DENIED,
        message: 'HTTPS is required for GPS tracking. Open this app via a secure https:// link.',
      });
      return false;
    }

    if (!this.isSupported()) {
      onError?.({
        code: GPS_ERROR_CODES.UNSUPPORTED,
        message: 'This browser or device does not support the Geolocation API.',
      });
      return false;
    }

    // Idempotent guard: never create duplicate watchers
    this.lastOnPosition = onPosition || null;
    this.lastOnError = onError || null;
    if (this.watchId !== null) {
      return true;
    }

    const options: PositionOptions = {
      enableHighAccuracy: true,
      maximumAge: this.config.watchMaximumAgeMs,
      timeout: this.config.watchTimeoutMs,
    };

    this.watchId = navigator.geolocation.watchPosition(
      (position) => {
        this.lastOnPosition?.({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
          speedMps:
            position.coords.speed !== null &&
            Number.isFinite(position.coords.speed) &&
            position.coords.speed >= 0
              ? position.coords.speed
              : null,
          headingDeg:
            position.coords.heading !== null &&
            Number.isFinite(position.coords.heading) &&
            position.coords.heading >= 0
              ? position.coords.heading
              : null,
          altitudeMeters:
            position.coords.altitude !== null && Number.isFinite(position.coords.altitude)
              ? position.coords.altitude
              : null,
          altitudeAccuracyMeters:
            position.coords.altitudeAccuracy !== null &&
            Number.isFinite(position.coords.altitudeAccuracy)
              ? position.coords.altitudeAccuracy
              : null,
          timestampMs: Number.isFinite(position.timestamp)
            ? position.timestamp
            : Date.now(),
        });
      },
      (geoError) => {
        const mapped = this.#mapGeolocationError(geoError);
        if (mapped.code === GPS_ERROR_CODES.PERMISSION_DENIED) {
          this.stop();
        }
        this.lastOnError?.(mapped);
      },
      options
    );

    return true;
  }

  /**
   * Fires a single getCurrentPosition request to nudge stalled mobile GPS chips.
   */
  nudge(): boolean {
    if (
      !this.isSupported() ||
      this.nudgeInFlight ||
      !this.lastOnPosition ||
      typeof navigator.geolocation.getCurrentPosition !== 'function'
    ) {
      return false;
    }
    this.nudgeInFlight = true;
    const gen = this.watchGen;
    if (this.nudgeSafetyTimerId !== null) {
      clearTimeout(this.nudgeSafetyTimerId);
    }
    // Safety reset: mobile browsers may drop getCurrentPosition callbacks across suspend
    this.nudgeSafetyTimerId = setTimeout(() => {
      this.nudgeSafetyTimerId = null;
      this.nudgeInFlight = false;
    }, 6500);
    const clearNudge = () => {
      this.nudgeInFlight = false;
      if (this.nudgeSafetyTimerId !== null) {
        clearTimeout(this.nudgeSafetyTimerId);
        this.nudgeSafetyTimerId = null;
      }
    };
    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          clearNudge();
          if (gen !== this.watchGen || this.watchId === null) return;
          this.lastOnPosition?.({
            lat: position.coords.latitude,
            lng: position.coords.longitude,
            accuracy: position.coords.accuracy,
            speedMps:
              position.coords.speed !== null &&
              Number.isFinite(position.coords.speed) &&
              position.coords.speed >= 0
                ? position.coords.speed
                : null,
            headingDeg:
              position.coords.heading !== null &&
              Number.isFinite(position.coords.heading) &&
              position.coords.heading >= 0
                ? position.coords.heading
                : null,
            altitudeMeters:
              position.coords.altitude !== null && Number.isFinite(position.coords.altitude)
                ? position.coords.altitude
                : null,
            altitudeAccuracyMeters:
              position.coords.altitudeAccuracy !== null &&
              Number.isFinite(position.coords.altitudeAccuracy)
                ? position.coords.altitudeAccuracy
                : null,
            timestampMs: Number.isFinite(position.timestamp)
              ? position.timestamp
              : Date.now(),
          });
        },
        () => {
          clearNudge();
        },
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: 5000,
        }
      );
      return true;
    } catch {
      clearNudge();
      return false;
    }
  }

  /**
   * Cleanly tears down and re-registers watchPosition when browser throttling/signal stalls occur.
   */
  restart(): boolean {
    if (!this.lastOnPosition) return false;
    this.stop();
    return this.start(this.lastOnPosition, this.lastOnError);
  }

  stop(): void {
    this.watchGen += 1;
    this.nudgeInFlight = false;
    if (this.nudgeSafetyTimerId !== null) {
      clearTimeout(this.nudgeSafetyTimerId);
      this.nudgeSafetyTimerId = null;
    }
    if (this.watchId !== null && this.isSupported()) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
  }

  #mapGeolocationError(err: GeolocationPositionError | null | undefined): GpsError {
    const code = err?.code;
    if (code === 1) {
      return {
        code: GPS_ERROR_CODES.PERMISSION_DENIED,
        message:
          'Location permission was denied. Enable location access for this site in your browser settings.',
      };
    }
    if (code === 2) {
      return {
        code: GPS_ERROR_CODES.POSITION_UNAVAILABLE,
        message:
          'GPS signal is currently unavailable. Ensure device Location/GPS is enabled in an open area.',
      };
    }
    if (code === 3) {
      return {
        code: GPS_ERROR_CODES.TIMEOUT,
        message:
          'GPS signal search timed out. The tracker will keep trying to acquire your position.',
      };
    }
    return {
      code: GPS_ERROR_CODES.POSITION_UNAVAILABLE,
      message: err?.message || 'Failed to read device GPS position.',
    };
  }
}
