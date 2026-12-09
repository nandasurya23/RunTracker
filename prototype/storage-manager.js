/**
 * Local Storage Manager (Native IndexedDB Wrapper, Zero Dependencies)
 * Database: runners_db (version 1)
 * Object Stores:
 *   1. active_session       (keyPath: 'id', singleton key 'current')
 *   2. active_track_points  (keyPath: 'id', autoIncrement, indexes: by_session, by_session_seq)
 *   3. completed_activities (keyPath: 'id', index: by_startedAt)
 *   4. preferences          (keyPath: 'key')
 */

import { calculateHaversineMeters, isValidRawPosition } from './gps-engine.js';
import {
  ACTIVITY_MODES,
  DEFAULT_RUN_WALK_CONFIG,
  normalizeRunWalkConfig,
} from './interval-guide.js';

export const DB_NAME = 'runners_db';
export const DB_VERSION = 1;

export const STORES = Object.freeze({
  ACTIVE_SESSION: 'active_session',
  ACTIVE_TRACK_POINTS: 'active_track_points',
  COMPLETED_ACTIVITIES: 'completed_activities',
  PREFERENCES: 'preferences',
});

export const STORAGE_STATUS = Object.freeze({
  IDLE: 'idle',
  SAVING: 'saving',
  SAVED: 'saved',
  ERROR: 'error',
  UNAVAILABLE: 'unavailable',
});

function promisifyRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
  });
}

function promisifyTransaction(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

function isValidTrackPoint(pt) {
  return (
    isValidRawPosition(pt) &&
    Number.isInteger(pt.seq) &&
    pt.seq >= 0 &&
    Number.isInteger(pt.segmentIndex) &&
    pt.segmentIndex >= 0 &&
    Number.isFinite(pt.cumulativeDistanceMeters) &&
    pt.cumulativeDistanceMeters >= 0
  );
}

/**
 * Replays valid points to recompute distance & segment consistency if snapshot metadata lagged behind.
 */
function replayDistanceAndSegments(points) {
  const sorted = [...points].sort((a, b) => a.seq - b.seq);
  let totalDist = 0;
  let prev = null;
  let maxSeg = 0;

  for (const pt of sorted) {
    if (pt.segmentIndex > maxSeg) maxSeg = pt.segmentIndex;
    if (prev && prev.segmentIndex === pt.segmentIndex) {
      totalDist += calculateHaversineMeters(prev.lat, prev.lng, pt.lat, pt.lng);
    }
    pt.cumulativeDistanceMeters = totalDist;
    prev = pt;
  }

  return {
    sortedPoints: sorted,
    replayedDistanceMeters: totalDist,
    maxSegmentIndex: maxSeg,
  };
}

export class StorageManager {
  constructor() {
    this.db = null;
    this.available = false;
    this.status = STORAGE_STATUS.IDLE;
    this.lastSavedAtMs = null;
    this.lastError = null;
    this.queue = Promise.resolve();
    this.persistenceRequested = false;
  }

  #enqueue(task) {
    const next = this.queue.then(task, task);
    this.queue = next.catch(() => {});
    return next;
  }

  #classifyError(err) {
    const name = err?.name || '';
    if (name === 'QuotaExceededError') {
      return {
        code: 'STORAGE_QUOTA_EXCEEDED',
        message: 'Browser local storage is full. Delete older runs after finishing.',
      };
    }
    return {
      code: 'STORAGE_ERROR',
      message: err?.message || 'Failed to write to local IndexedDB storage.',
    };
  }

  getStatus() {
    return {
      available: this.available,
      status: this.status,
      lastSavedAtMs: this.lastSavedAtMs,
      lastError: this.lastError,
    };
  }

  async init() {
    if (typeof indexedDB === 'undefined') {
      this.available = false;
      this.status = STORAGE_STATUS.UNAVAILABLE;
      this.lastError = {
        code: 'STORAGE_UNSUPPORTED',
        message: 'IndexedDB is unavailable in this browser. Data is kept in memory only.',
      };
      return this.getStatus();
    }

    try {
      this.db = await new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);

        req.onupgradeneeded = (event) => {
          const db = event.target.result;

          if (!db.objectStoreNames.contains(STORES.ACTIVE_SESSION)) {
            db.createObjectStore(STORES.ACTIVE_SESSION, { keyPath: 'id' });
          }

          if (!db.objectStoreNames.contains(STORES.ACTIVE_TRACK_POINTS)) {
            const ptsStore = db.createObjectStore(STORES.ACTIVE_TRACK_POINTS, {
              keyPath: 'id',
              autoIncrement: true,
            });
            ptsStore.createIndex('by_session', 'sessionId', { unique: false });
            ptsStore.createIndex('by_session_seq', ['sessionId', 'seq'], { unique: true });
          }

          if (!db.objectStoreNames.contains(STORES.COMPLETED_ACTIVITIES)) {
            const actStore = db.createObjectStore(STORES.COMPLETED_ACTIVITIES, {
              keyPath: 'id',
            });
            actStore.createIndex('by_startedAt', 'startedAtMs', { unique: false });
          }

          if (!db.objectStoreNames.contains(STORES.PREFERENCES)) {
            db.createObjectStore(STORES.PREFERENCES, { keyPath: 'key' });
          }
        };

        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
        req.onblocked = () =>
          reject(new Error('Local database is blocked by another open tab. Close duplicate tabs if any.'));
      });

      this.db.onversionchange = () => {
        this.db?.close();
        this.db = null;
      };

      this.available = true;
      this.status = STORAGE_STATUS.IDLE;
      this.lastError = null;
    } catch (err) {
      this.available = false;
      this.status = STORAGE_STATUS.UNAVAILABLE;
      this.lastError = {
        code: 'STORAGE_UNAVAILABLE',
        message:
          err?.message ||
          'Local storage cannot be accessed (possibly private browsing). Workout is kept in memory only.',
      };
    }

    return this.getStatus();
  }

  async requestPersistentStorage() {
    if (this.persistenceRequested) return;
    this.persistenceRequested = true;
    try {
      if (navigator.storage && typeof navigator.storage.persist === 'function') {
        await navigator.storage.persist();
      }
    } catch {
      // Best-effort only
    }
  }

  /**
   * Appends newly buffered track points and updates active_session metadata in one transaction.
   */
  async saveActiveSnapshot(sessionRecord, bufferedPoints = []) {
    if (!this.available || !this.db) {
      return { ok: false, status: this.getStatus() };
    }

    return this.#enqueue(async () => {
      this.status = STORAGE_STATUS.SAVING;
      try {
        const tx = this.db.transaction(
          [STORES.ACTIVE_SESSION, STORES.ACTIVE_TRACK_POINTS],
          'readwrite'
        );
        const sessionStore = tx.objectStore(STORES.ACTIVE_SESSION);
        const pointsStore = tx.objectStore(STORES.ACTIVE_TRACK_POINTS);

        sessionStore.put({
          ...sessionRecord,
          id: 'current',
          updatedAtMs: Date.now(),
        });

        for (const pt of bufferedPoints) {
          const req = pointsStore.add(pt);
          req.onerror = (ev) => {
            // Ignore duplicate (sessionId, seq) keys so retried flushes remain idempotent
            if (req.error && req.error.name === 'ConstraintError') {
              ev.preventDefault();
              ev.stopPropagation();
            }
          };
        }

        await promisifyTransaction(tx);
        this.status = STORAGE_STATUS.SAVED;
        this.lastSavedAtMs = Date.now();
        this.lastError = null;
        return { ok: true, status: this.getStatus() };
      } catch (err) {
        this.status = STORAGE_STATUS.ERROR;
        this.lastError = this.#classifyError(err);
        return { ok: false, status: this.getStatus() };
      }
    });
  }

  /**
   * Loads unfinished session & validates integrity. Never deletes unfinished session automatically.
   */
  async loadPendingSession() {
    if (!this.available || !this.db) return null;

    return this.#enqueue(async () => {
      try {
        const tx = this.db.transaction(
          [STORES.ACTIVE_SESSION, STORES.ACTIVE_TRACK_POINTS],
          'readonly'
        );
        const sessionStore = tx.objectStore(STORES.ACTIVE_SESSION);
        const pointsStore = tx.objectStore(STORES.ACTIVE_TRACK_POINTS);

        const session = await promisifyRequest(sessionStore.get('current'));
        if (!session || typeof session.sessionId !== 'string') {
          return null;
        }

        const index = pointsStore.index('by_session');
        const rawPoints = await promisifyRequest(index.getAll(session.sessionId));
        const validPoints = Array.isArray(rawPoints)
          ? rawPoints.filter(isValidTrackPoint)
          : [];

        const { sortedPoints, replayedDistanceMeters, maxSegmentIndex } =
          replayDistanceAndSegments(validPoints);

        const safeMovingDistance =
          sortedPoints.length > 0 &&
          Math.abs((session.movingDistanceMeters || 0) - replayedDistanceMeters) > 1
            ? replayedDistanceMeters
            : Number.isFinite(session.movingDistanceMeters)
              ? session.movingDistanceMeters
              : 0;

        return {
          session: {
            ...session,
            movingDistanceMeters: safeMovingDistance,
            segmentIndex: Math.max(session.segmentIndex || 0, maxSegmentIndex),
            pointCount: sortedPoints.length,
            laps: Array.isArray(session.laps) ? session.laps : [],
          },
          points: sortedPoints,
          integrityRepaired: sortedPoints.length !== (session.pointCount || 0),
        };
      } catch (err) {
        this.lastError = this.#classifyError(err);
        return { corrupted: true, error: this.lastError };
      }
    });
  }

  /**
   * Atomically saves finished activity to completed_activities and removes active session data.
   */
  async saveCompletedActivity(activityRecord) {
    if (!this.available || !this.db) {
      return { ok: false, status: this.getStatus() };
    }

    return this.#enqueue(async () => {
      this.status = STORAGE_STATUS.SAVING;
      try {
        const tx = this.db.transaction(
          [STORES.COMPLETED_ACTIVITIES, STORES.ACTIVE_SESSION, STORES.ACTIVE_TRACK_POINTS],
          'readwrite'
        );
        const completedStore = tx.objectStore(STORES.COMPLETED_ACTIVITIES);
        const activeStore = tx.objectStore(STORES.ACTIVE_SESSION);
        const pointsStore = tx.objectStore(STORES.ACTIVE_TRACK_POINTS);

        completedStore.put(activityRecord);
        activeStore.delete('current');

        const index = pointsStore.index('by_session');
        const keys = await promisifyRequest(index.getAllKeys(activityRecord.id));
        for (const key of keys) {
          pointsStore.delete(key);
        }

        await promisifyTransaction(tx);
        this.status = STORAGE_STATUS.SAVED;
        this.lastSavedAtMs = Date.now();
        this.lastError = null;
        this.requestPersistentStorage();
        return { ok: true, status: this.getStatus() };
      } catch (err) {
        this.status = STORAGE_STATUS.ERROR;
        this.lastError = this.#classifyError(err);
        return { ok: false, status: this.getStatus() };
      }
    });
  }

  async discardActiveSession(sessionId = null) {
    if (!this.available || !this.db) return false;

    return this.#enqueue(async () => {
      try {
        const tx = this.db.transaction(
          [STORES.ACTIVE_SESSION, STORES.ACTIVE_TRACK_POINTS],
          'readwrite'
        );
        const activeStore = tx.objectStore(STORES.ACTIVE_SESSION);
        const pointsStore = tx.objectStore(STORES.ACTIVE_TRACK_POINTS);

        let targetSessionId = sessionId;
        if (!targetSessionId) {
          const existing = await promisifyRequest(activeStore.get('current'));
          targetSessionId = existing?.sessionId || null;
        }

        activeStore.delete('current');

        if (targetSessionId) {
          const index = pointsStore.index('by_session');
          const keys = await promisifyRequest(index.getAllKeys(targetSessionId));
          for (const key of keys) {
            pointsStore.delete(key);
          }
        } else {
          pointsStore.clear();
        }

        await promisifyTransaction(tx);
        this.status = STORAGE_STATUS.IDLE;
        this.lastError = null;
        return true;
      } catch (err) {
        this.lastError = this.#classifyError(err);
        return false;
      }
    });
  }

  async listCompletedActivities() {
    if (!this.available || !this.db) return [];

    return this.#enqueue(async () => {
      try {
        const tx = this.db.transaction(STORES.COMPLETED_ACTIVITIES, 'readonly');
        const store = tx.objectStore(STORES.COMPLETED_ACTIVITIES);
        const list = await promisifyRequest(store.getAll());
        if (!Array.isArray(list)) return [];
        const validModes = new Set(Object.values(ACTIVITY_MODES));
        return list
          .map((act) => ({
            ...act,
            activityMode: validModes.has(act?.activityMode)
              ? act.activityMode
              : ACTIVITY_MODES.RUN,
          }))
          .sort((a, b) => (b.startedAtMs || 0) - (a.startedAtMs || 0));
      } catch {
        return [];
      }
    });
  }

  async deleteCompletedActivity(activityId) {
    if (!this.available || !this.db) return false;

    return this.#enqueue(async () => {
      try {
        const tx = this.db.transaction(STORES.COMPLETED_ACTIVITIES, 'readwrite');
        tx.objectStore(STORES.COMPLETED_ACTIVITIES).delete(activityId);
        await promisifyTransaction(tx);
        return true;
      } catch {
        return false;
      }
    });
  }

  async loadPreferences() {
    const defaults = {
      key: 'feedback_prefs',
      audioEnabled: true,
      voiceEnabled: true,
      hapticEnabled: true,
      countdownEnabled: false,
      daylightMode: false,
      focusMetricsMode: false,
      talkTestEnabled: true,
      activityMode: ACTIVITY_MODES.RUN,
      runWalkConfig: { ...DEFAULT_RUN_WALK_CONFIG },
      updatedAtMs: Date.now(),
    };
    if (!this.available || !this.db) return defaults;

    return this.#enqueue(async () => {
      try {
        const tx = this.db.transaction(STORES.PREFERENCES, 'readonly');
        const saved = await promisifyRequest(
          tx.objectStore(STORES.PREFERENCES).get('feedback_prefs')
        );
        if (!saved) return defaults;
        const validModes = new Set(Object.values(ACTIVITY_MODES));
        return {
          key: 'feedback_prefs',
          audioEnabled:
            typeof saved.audioEnabled === 'boolean' ? saved.audioEnabled : true,
          voiceEnabled:
            typeof saved.voiceEnabled === 'boolean' ? saved.voiceEnabled : true,
          hapticEnabled:
            typeof saved.hapticEnabled === 'boolean' ? saved.hapticEnabled : true,
          countdownEnabled:
            typeof saved.countdownEnabled === 'boolean' ? saved.countdownEnabled : false,
          daylightMode:
            typeof saved.daylightMode === 'boolean' ? saved.daylightMode : false,
          focusMetricsMode:
            typeof saved.focusMetricsMode === 'boolean' ? saved.focusMetricsMode : false,
          talkTestEnabled:
            typeof saved.talkTestEnabled === 'boolean' ? saved.talkTestEnabled : true,
          activityMode: validModes.has(saved.activityMode)
            ? saved.activityMode
            : ACTIVITY_MODES.RUN,
          runWalkConfig: normalizeRunWalkConfig(
            saved.runWalkConfig,
            DEFAULT_RUN_WALK_CONFIG
          ),
          updatedAtMs: saved.updatedAtMs || Date.now(),
        };
      } catch {
        return defaults;
      }
    });
  }

  async savePreferences(prefs) {
    if (!this.available || !this.db) return false;

    return this.#enqueue(async () => {
      try {
        const validModes = new Set(Object.values(ACTIVITY_MODES));
        const tx = this.db.transaction(STORES.PREFERENCES, 'readwrite');
        tx.objectStore(STORES.PREFERENCES).put({
          key: 'feedback_prefs',
          audioEnabled: Boolean(prefs.audioEnabled),
          voiceEnabled: Boolean(prefs.voiceEnabled),
          hapticEnabled: Boolean(prefs.hapticEnabled),
          countdownEnabled: Boolean(prefs.countdownEnabled),
          daylightMode: Boolean(prefs.daylightMode),
          focusMetricsMode: Boolean(prefs.focusMetricsMode),
          talkTestEnabled:
            typeof prefs.talkTestEnabled === 'boolean' ? prefs.talkTestEnabled : true,
          activityMode: validModes.has(prefs.activityMode)
            ? prefs.activityMode
            : ACTIVITY_MODES.RUN,
          runWalkConfig: normalizeRunWalkConfig(
            prefs.runWalkConfig,
            DEFAULT_RUN_WALK_CONFIG
          ),
          updatedAtMs: Date.now(),
        });
        await promisifyTransaction(tx);
        return true;
      } catch {
        return false;
      }
    });
  }
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Generates standard GPX 1.1 XML for client-side export with pause-separated track segments.
 */
export function buildGpxXml(activity) {
  const startedIso = Number.isFinite(activity?.startedAtMs)
    ? new Date(activity.startedAtMs).toISOString()
    : new Date().toISOString();
  const distKm = ((activity?.distanceMeters || 0) / 1000).toFixed(2);
  const modeLabel =
    activity?.activityMode === ACTIVITY_MODES.WALK
      ? 'Walk'
      : activity?.activityMode === ACTIVITY_MODES.RUN_WALK
        ? 'Run-Walk'
        : 'Run';
  const trackName = escapeXml(`RunTracker ${modeLabel} ${distKm} km (${startedIso.slice(0, 10)})`);

  const segmentsXml = (Array.isArray(activity?.segments) ? activity.segments : [])
    .filter((seg) => Array.isArray(seg?.points) && seg.points.length > 0)
    .map((seg) => {
      const ptsXml = seg.points
        .filter((pt) => Number.isFinite(pt.lat) && Number.isFinite(pt.lng))
        .map((pt) => {
          const timeIso = Number.isFinite(pt.timestampMs)
            ? new Date(pt.timestampMs).toISOString()
            : startedIso;
          return `      <trkpt lat="${pt.lat.toFixed(7)}" lon="${pt.lng.toFixed(7)}">\n        <time>${timeIso}</time>\n      </trkpt>`;
        })
        .join('\n');
      return `    <trkseg>\n${ptsXml}\n    </trkseg>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="RunTracker MVP" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${trackName}</name>
    <time>${startedIso}</time>
  </metadata>
  <trk>
    <name>${trackName}</name>
${segmentsXml}
  </trk>
</gpx>
`;
}
