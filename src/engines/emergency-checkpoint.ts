import {
  isValidTrackPoint,
  type ActiveSessionRecord,
  type StoredTrackPoint,
} from './storage-types';

const EMERGENCY_CHECKPOINT_KEY = 'paceline_emergency_checkpoint_v1';
const MAX_EMERGENCY_POINTS = 50;

export interface EmergencyCheckpointPayload {
  schemaVersion: 1;
  savedAtMs: number;
  session: ActiveSessionRecord;
  points: StoredTrackPoint[];
}

/**
 * Synchronously writes a compact recovery checkpoint to localStorage.
 * Used during pagehide / visibilitychange(hidden) / freeze where async IndexedDB
 * transactions may be aborted before committing on mobile browsers.
 */
export function saveEmergencyCheckpoint(
  session: ActiveSessionRecord,
  bufferedPoints: ReadonlyArray<StoredTrackPoint> = []
): boolean {
  if (typeof localStorage === 'undefined' || !session?.sessionId) return false;
  try {
    const tailPoints =
      bufferedPoints.length > MAX_EMERGENCY_POINTS
        ? bufferedPoints.slice(bufferedPoints.length - MAX_EMERGENCY_POINTS)
        : [...bufferedPoints];
    const payload: EmergencyCheckpointPayload = {
      schemaVersion: 1,
      savedAtMs: Date.now(),
      session: {
        ...session,
        id: 'current',
        updatedAtMs: Date.now(),
      },
      points: tailPoints,
    };
    localStorage.setItem(EMERGENCY_CHECKPOINT_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

/**
 * Reads and validates the synchronous emergency checkpoint if present.
 */
export function loadEmergencyCheckpoint(): EmergencyCheckpointPayload | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(EMERGENCY_CHECKPOINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<EmergencyCheckpointPayload> | null;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !parsed.session ||
      typeof parsed.session.sessionId !== 'string' ||
      parsed.session.sessionId.length === 0
    ) {
      return null;
    }
    const validPoints = Array.isArray(parsed.points)
      ? parsed.points.filter(isValidTrackPoint)
      : [];
    return {
      schemaVersion: 1,
      savedAtMs: typeof parsed.savedAtMs === 'number' ? parsed.savedAtMs : Date.now(),
      session: parsed.session,
      points: validPoints,
    };
  } catch {
    return null;
  }
}

/**
 * Clears the emergency checkpoint once IndexedDB has committed safely or the session ended.
 */
export function clearEmergencyCheckpoint(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(EMERGENCY_CHECKPOINT_KEY);
  } catch {
    // Ignore storage errors in restricted environments
  }
}
