import { ACTIVITY_MODES } from './interval-guide';
import {
  clearEmergencyCheckpoint,
  loadEmergencyCheckpoint,
} from './emergency-checkpoint';
import {
  DB_NAME,
  DB_VERSION,
  STORAGE_STATUS,
  STORES,
  createDefaultPreferences,
  isValidTrackPoint,
  normalizeStoredPreferences,
  promisifyRequest,
  promisifyTransaction,
  replayDistanceAndSegments,
  type ActiveSessionRecord,
  type CompletedActivity,
  type RecoveredSession,
  type SaveCompletedResult,
  type SaveSnapshotResult,
  type StorageError,
  type StorageStatus,
  type StorageStatusValue,
  type StoredTrackPoint,
  type StravaSyncMeta,
  type UserPreferencesRecord,
} from './storage-types';

export * from './storage-types';
export { buildGpxXml } from './gpx-exporter';

export class StorageManager {
  private db: IDBDatabase | null = null;
  private available = false;
  private status: StorageStatusValue = STORAGE_STATUS.IDLE;
  private lastSavedAtMs: number | null = null;
  private lastError: StorageError | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private initPromise: Promise<StorageStatus> | null = null;
  private persistenceRequested = false;

  #enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task);
    this.queue = next.catch(() => {});
    return next;
  }

  #classifyError(err: unknown): StorageError {
    const errorObj = err as { name?: string; message?: string } | null | undefined;
    const name = errorObj?.name || '';
    if (name === 'QuotaExceededError') {
      return {
        code: 'STORAGE_QUOTA_EXCEEDED',
        message: 'Browser local storage is full. Delete older runs after finishing.',
      };
    }
    return {
      code: 'STORAGE_ERROR',
      message: errorObj?.message || 'Failed to write to local IndexedDB storage.',
    };
  }

  getStatus(): StorageStatus {
    return {
      available: this.available,
      status: this.status,
      lastSavedAtMs: this.lastSavedAtMs,
      lastError: this.lastError,
    };
  }

  async init(): Promise<StorageStatus> {
    if (this.available && this.db) {
      return this.getStatus();
    }
    if (this.initPromise) {
      return this.initPromise;
    }
    this.initPromise = this.#openDb().finally(() => {
      this.initPromise = null;
    });
    return this.initPromise;
  }

  async #ensureReady(): Promise<boolean> {
    if (this.available && this.db) return true;
    const status = await this.init();
    return Boolean(status.available && this.db);
  }

  async #openDb(): Promise<StorageStatus> {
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
      this.db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);

        req.onupgradeneeded = (event: IDBVersionChangeEvent) => {
          const target = event.target as IDBOpenDBRequest | null;
          if (!target) return;
          const db = target.result;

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
          reject(
            new Error(
              'Local database is blocked by another open tab. Close duplicate tabs if any.'
            )
          );
      });

      this.db.onversionchange = () => {
        this.db?.close();
        this.db = null;
        this.available = false;
        this.status = STORAGE_STATUS.ERROR;
        this.lastError = {
          code: 'VERSION_CHANGE',
          message: 'Local database updated in another tab. Reload to reconnect.',
        };
      };

      // Mobile browsers (especially iOS Safari) can close idle IDB connections after backgrounding
      this.db.onclose = () => {
        this.db = null;
        this.available = false;
      };

      this.available = true;
      this.status = STORAGE_STATUS.IDLE;
      this.lastError = null;
    } catch (err: unknown) {
      const errorObj = err as { message?: string } | null | undefined;
      this.available = false;
      this.status = STORAGE_STATUS.UNAVAILABLE;
      this.lastError = {
        code: 'STORAGE_UNAVAILABLE',
        message:
          errorObj?.message ||
          'Local storage cannot be accessed (possibly private browsing). Workout is kept in memory only.',
      };
    }

    return this.getStatus();
  }

  async requestPersistentStorage(): Promise<void> {
    if (this.persistenceRequested) return;
    this.persistenceRequested = true;
    try {
      if (
        typeof navigator !== 'undefined' &&
        navigator.storage &&
        typeof navigator.storage.persist === 'function'
      ) {
        await navigator.storage.persist();
      }
    } catch {
      // Best-effort only
    }
  }

  /**
   * Appends newly buffered track points and updates active_session metadata in one transaction.
   * Reconnects and retries once if the mobile browser silently closed an idle IDB handle.
   */
  async saveActiveSnapshot(
    sessionRecord: ActiveSessionRecord,
    bufferedPoints: StoredTrackPoint[] = []
  ): Promise<SaveSnapshotResult> {
    if (!(await this.#ensureReady())) {
      return { ok: false, status: this.getStatus() };
    }

    const writeOnce = async (): Promise<void> => {
      if (!this.db) throw new Error('Local database connection unavailable.');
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
        req.onerror = (ev: Event) => {
          // Ignore duplicate (sessionId, seq) keys so retried flushes remain idempotent
          if (req.error && req.error.name === 'ConstraintError') {
            ev.preventDefault();
            ev.stopPropagation();
          }
        };
      }

      await promisifyTransaction(tx);
    };

    return this.#enqueue<SaveSnapshotResult>(async () => {
      if (!(await this.#ensureReady())) {
        return { ok: false, status: this.getStatus() };
      }
      this.status = STORAGE_STATUS.SAVING;
      try {
        try {
          await writeOnce();
        } catch (firstErr: unknown) {
          const name = (firstErr as { name?: string } | null)?.name || '';
          if (name === 'InvalidStateError' || name === 'AbortError') {
            // Reconnect once if mobile browser silently closed the idle IDB handle after backgrounding
            this.db = null;
            this.available = false;
            if (await this.#ensureReady()) {
              await writeOnce();
            } else {
              throw firstErr;
            }
          } else {
            throw firstErr;
          }
        }
        this.status = STORAGE_STATUS.SAVED;
        this.lastSavedAtMs = Date.now();
        this.lastError = null;
        clearEmergencyCheckpoint();
        return { ok: true, status: this.getStatus() };
      } catch (err: unknown) {
        this.status = STORAGE_STATUS.ERROR;
        this.lastError = this.#classifyError(err);
        return { ok: false, status: this.getStatus() };
      }
    });
  }

  /**
   * Loads unfinished session & validates integrity. Never deletes unfinished session automatically.
   * Merges any newer synchronous emergency checkpoint written during pagehide/freeze.
   */
  async loadPendingSession(): Promise<RecoveredSession | null> {
    const emergency = loadEmergencyCheckpoint();
    if (!this.available || !this.db) {
      if (!emergency) return null;
      return this.#buildRecoveredSession(emergency.session, emergency.points, true);
    }

    return this.#enqueue<RecoveredSession | null>(async () => {
      if (!this.db) {
        return emergency ? this.#buildRecoveredSession(emergency.session, emergency.points, true) : null;
      }
      try {
        const tx = this.db.transaction(
          [STORES.ACTIVE_SESSION, STORES.ACTIVE_TRACK_POINTS],
          'readonly'
        );
        const sessionStore = tx.objectStore(STORES.ACTIVE_SESSION);
        const pointsStore = tx.objectStore(STORES.ACTIVE_TRACK_POINTS);

        const idbSession = await promisifyRequest<ActiveSessionRecord | undefined>(
          sessionStore.get('current')
        );
        if (!idbSession || typeof idbSession.sessionId !== 'string') {
          if (emergency) {
            return this.#buildRecoveredSession(emergency.session, emergency.points, true);
          }
          return null;
        }

        const index = pointsStore.index('by_session');
        const rawPoints = await promisifyRequest<unknown[]>(index.getAll(idbSession.sessionId));
        const validPoints = Array.isArray(rawPoints)
          ? rawPoints.filter(isValidTrackPoint)
          : [];

        let session = idbSession;
        let mergedPoints = validPoints;
        let mergedFromEmergency = false;

        if (emergency && emergency.session.sessionId === idbSession.sessionId) {
          const bySeq = new Map<number, StoredTrackPoint>();
          for (const pt of validPoints) bySeq.set(pt.seq, pt);
          for (const pt of emergency.points) {
            if (pt.sessionId === idbSession.sessionId && !bySeq.has(pt.seq)) {
              bySeq.set(pt.seq, pt);
              mergedFromEmergency = true;
            }
          }
          mergedPoints = Array.from(bySeq.values());
          const emergencyNewer =
            (emergency.session.revision ?? 0) > (idbSession.revision ?? 0) ||
            (emergency.session.updatedAtMs ?? 0) > (idbSession.updatedAtMs ?? 0);
          if (emergencyNewer) {
            session = { ...idbSession, ...emergency.session };
            mergedFromEmergency = true;
          }
        }

        return this.#buildRecoveredSession(session, mergedPoints, mergedFromEmergency);
      } catch (err: unknown) {
        this.lastError = this.#classifyError(err);
        if (emergency) {
          return this.#buildRecoveredSession(emergency.session, emergency.points, true);
        }
        return { corrupted: true, error: this.lastError };
      }
    });
  }

  #buildRecoveredSession(
    session: ActiveSessionRecord,
    validPoints: StoredTrackPoint[],
    mergedFromEmergency: boolean
  ): RecoveredSession {
    const {
      sortedPoints,
      replayedDistanceMeters,
      maxSegmentIndex,
      replayedAutoLaps,
      replayedLapBoundaryMovingMs,
    } = replayDistanceAndSegments(validPoints);

    const distanceMismatch =
      sortedPoints.length > 0 &&
      Math.abs((session.movingDistanceMeters || 0) - replayedDistanceMeters) > 1;
    const safeMovingDistance = distanceMismatch
      ? replayedDistanceMeters
      : Number.isFinite(session.movingDistanceMeters)
        ? session.movingDistanceMeters
        : 0;

    const storedLaps = Array.isArray(session.laps)
      ? (session.laps as Array<{ isManual?: boolean; completedAtMs?: number }>)
      : [];
    const storedAutoCount = storedLaps.filter((l) => !l?.isManual).length;
    const needsLapReplay =
      replayedAutoLaps.length > 0 &&
      (distanceMismatch || replayedAutoLaps.length > storedAutoCount);

    const mergedLaps = needsLapReplay
      ? [
          ...replayedAutoLaps,
          ...storedLaps.filter((l) => Boolean(l?.isManual)),
        ].sort((a, b) => (a.completedAtMs || 0) - (b.completedAtMs || 0))
      : storedLaps;

    return {
      session: {
        ...session,
        movingDistanceMeters: safeMovingDistance,
        segmentIndex: Math.max(session.segmentIndex || 0, maxSegmentIndex),
        pointCount: sortedPoints.length,
        laps: mergedLaps,
        lastCompletedLapBoundaryMs: needsLapReplay
          ? replayedLapBoundaryMovingMs
          : session.lastCompletedLapBoundaryMs || 0,
      },
      points: sortedPoints,
      integrityRepaired:
        mergedFromEmergency || sortedPoints.length !== (session.pointCount || 0) || needsLapReplay,
    };
  }

  /**
   * Atomically saves finished activity to completed_activities and removes active session data.
   */
  async saveCompletedActivity(
    activityRecord: CompletedActivity
  ): Promise<SaveCompletedResult> {
    if (!(await this.#ensureReady())) {
      return { ok: false, status: this.getStatus() };
    }

    const writeOnce = async (): Promise<void> => {
      if (!this.db) throw new Error('Local database connection unavailable.');
      const tx = this.db.transaction(
        [STORES.COMPLETED_ACTIVITIES, STORES.ACTIVE_SESSION, STORES.ACTIVE_TRACK_POINTS],
        'readwrite'
      );
      const txDone = promisifyTransaction(tx);
      const completedStore = tx.objectStore(STORES.COMPLETED_ACTIVITIES);
      const activeStore = tx.objectStore(STORES.ACTIVE_SESSION);
      const pointsStore = tx.objectStore(STORES.ACTIVE_TRACK_POINTS);

      completedStore.put(activityRecord);
      activeStore.delete('current');

      const index = pointsStore.index('by_session');
      const keysReq = index.getAllKeys(activityRecord.id);
      keysReq.onsuccess = () => {
        const keys = Array.isArray(keysReq.result) ? keysReq.result : [];
        for (const key of keys) {
          pointsStore.delete(key);
        }
      };

      await txDone;
    };

    return this.#enqueue<SaveCompletedResult>(async () => {
      if (!(await this.#ensureReady())) {
        return { ok: false, status: this.getStatus() };
      }
      this.status = STORAGE_STATUS.SAVING;
      try {
        try {
          await writeOnce();
        } catch (firstErr: unknown) {
          const name = (firstErr as { name?: string } | null)?.name || '';
          if (name === 'InvalidStateError') {
            // Reconnect once if mobile browser silently closed the idle IDB handle
            this.db = null;
            this.available = false;
            if (await this.#ensureReady()) {
              await writeOnce();
            } else {
              throw firstErr;
            }
          } else {
            throw firstErr;
          }
        }
        this.status = STORAGE_STATUS.SAVED;
        this.lastSavedAtMs = Date.now();
        this.lastError = null;
        clearEmergencyCheckpoint();
        this.requestPersistentStorage();
        return { ok: true, status: this.getStatus() };
      } catch (err: unknown) {
        this.status = STORAGE_STATUS.ERROR;
        this.lastError = this.#classifyError(err);
        return { ok: false, status: this.getStatus() };
      }
    });
  }

  async discardActiveSession(sessionId: string | null = null): Promise<boolean> {
    clearEmergencyCheckpoint();
    if (!this.available || !this.db) return false;

    return this.#enqueue<boolean>(async () => {
      if (!this.db) return false;
      try {
        const tx = this.db.transaction(
          [STORES.ACTIVE_SESSION, STORES.ACTIVE_TRACK_POINTS],
          'readwrite'
        );
        const txDone = promisifyTransaction(tx);
        const activeStore = tx.objectStore(STORES.ACTIVE_SESSION);
        const pointsStore = tx.objectStore(STORES.ACTIVE_TRACK_POINTS);

        const deleteSessionPoints = (targetId: string | null) => {
          if (targetId) {
            const index = pointsStore.index('by_session');
            const keysReq = index.getAllKeys(targetId);
            keysReq.onsuccess = () => {
              const keys = Array.isArray(keysReq.result) ? keysReq.result : [];
              for (const key of keys) {
                pointsStore.delete(key);
              }
            };
          } else {
            pointsStore.clear();
          }
        };

        if (sessionId) {
          activeStore.delete('current');
          deleteSessionPoints(sessionId);
        } else {
          const getReq = activeStore.get('current');
          getReq.onsuccess = () => {
            const existing = getReq.result as ActiveSessionRecord | undefined;
            activeStore.delete('current');
            deleteSessionPoints(existing?.sessionId || null);
          };
        }

        await txDone;
        this.status = STORAGE_STATUS.IDLE;
        this.lastError = null;
        return true;
      } catch (err: unknown) {
        this.lastError = this.#classifyError(err);
        return false;
      }
    });
  }

  async listCompletedActivities(
    options?: { includeSegments?: boolean }
  ): Promise<CompletedActivity[]> {
    if (!(await this.#ensureReady())) return [];
    const includeSegments = options?.includeSegments !== false;

    return this.#enqueue<CompletedActivity[]>(async () => {
      if (!this.db) return [];
      try {
        const tx = this.db.transaction(STORES.COMPLETED_ACTIVITIES, 'readonly');
        const store = tx.objectStore(STORES.COMPLETED_ACTIVITIES);
        const validModes = new Set<string>(Object.values(ACTIVITY_MODES));

        const normalizeRecord = (act: CompletedActivity): CompletedActivity => ({
          ...act,
          segments: includeSegments && Array.isArray(act.segments) ? act.segments : [],
          activityMode:
            act.activityMode && validModes.has(act.activityMode)
              ? act.activityMode
              : ACTIVITY_MODES.RUN,
        });

        // Stream via cursor when stripping segments so large histories don't materialize all GPS points in RAM at once
        if (!includeSegments && typeof store.openCursor === 'function') {
          const results: CompletedActivity[] = [];
          await new Promise<void>((resolve, reject) => {
            const req = store.openCursor();
            req.onsuccess = () => {
              const cursor = req.result;
              if (!cursor) {
                resolve();
                return;
              }
              const act = cursor.value as CompletedActivity | undefined;
              if (act && typeof act === 'object' && typeof act.id === 'string') {
                results.push(normalizeRecord(act));
              }
              cursor.continue();
            };
            req.onerror = () => reject(req.error || new Error('Cursor read failed'));
          });
          return results.sort((a, b) => (b.startedAtMs || 0) - (a.startedAtMs || 0));
        }

        const list = await promisifyRequest<CompletedActivity[]>(store.getAll());
        if (!Array.isArray(list)) return [];
        return list
          .filter((act): act is CompletedActivity => Boolean(act && typeof act === 'object' && typeof act.id === 'string'))
          .map(normalizeRecord)
          .sort((a, b) => (b.startedAtMs || 0) - (a.startedAtMs || 0));
      } catch {
        return [];
      }
    });
  }

  async getCompletedActivity(activityId: string): Promise<CompletedActivity | null> {
    if (!this.available || !this.db || !activityId) return null;
    return this.#enqueue<CompletedActivity | null>(async () => {
      if (!this.db) return null;
      try {
        const tx = this.db.transaction(STORES.COMPLETED_ACTIVITIES, 'readonly');
        const act = await promisifyRequest<CompletedActivity | undefined>(
          tx.objectStore(STORES.COMPLETED_ACTIVITIES).get(activityId)
        );
        if (!act) return null;
        const validModes = new Set<string>(Object.values(ACTIVITY_MODES));
        return {
          ...act,
          activityMode:
            act?.activityMode && validModes.has(act.activityMode)
              ? act.activityMode
              : ACTIVITY_MODES.RUN,
        };
      } catch {
        return null;
      }
    });
  }

  async importCompletedActivities(records: ReadonlyArray<CompletedActivity>): Promise<number> {
    if (!Array.isArray(records) || records.length === 0) return 0;
    if (!this.available || !this.db) return -1;
    return this.#enqueue<number>(async () => {
      if (!this.db) return -1;
      try {
        const tx = this.db.transaction(STORES.COMPLETED_ACTIVITIES, 'readwrite');
        const store = tx.objectStore(STORES.COMPLETED_ACTIVITIES);
        for (const rec of records) {
          store.put(rec);
        }
        await promisifyTransaction(tx);
        return records.length;
      } catch (err: unknown) {
        const errObj = err as { name?: string; message?: string } | null | undefined;
        this.status = STORAGE_STATUS.ERROR;
        this.lastError = {
          code: errObj?.name || 'IMPORT_FAILED',
          message: errObj?.message || 'Failed to restore activities into local storage.',
        };
        return -1;
      }
    });
  }

  async updateCompletedActivityMetadata(
    activityId: string,
    patch: {
      effortRating?: 'easy' | 'moderate' | 'hard' | null;
      bodyFeel?: 'fresh' | 'sore' | 'pain' | null;
      runContext?: 'normal' | 'hot' | 'tired';
      shoeId?: string | null;
      notes?: string | null;
      stravaSync?: StravaSyncMeta | null;
    }
  ): Promise<CompletedActivity | null> {
    if (!this.available || !this.db || !activityId) return null;
    return this.#enqueue<CompletedActivity | null>(async () => {
      if (!this.db) return null;
      try {
        const tx = this.db.transaction(STORES.COMPLETED_ACTIVITIES, 'readwrite');
        const store = tx.objectStore(STORES.COMPLETED_ACTIVITIES);
        const existing = await promisifyRequest<CompletedActivity | undefined>(store.get(activityId));
        if (!existing) return null;
        const updated: CompletedActivity = {
          ...existing,
          ...(patch.effortRating !== undefined ? { effortRating: patch.effortRating } : {}),
          ...(patch.bodyFeel !== undefined ? { bodyFeel: patch.bodyFeel } : {}),
          ...(patch.runContext !== undefined ? { runContext: patch.runContext } : {}),
          ...(patch.shoeId !== undefined ? { shoeId: patch.shoeId } : {}),
          ...(patch.notes !== undefined
            ? { notes: patch.notes ? String(patch.notes).trim().slice(0, 140) || null : null }
            : {}),
          ...(patch.stravaSync !== undefined ? { stravaSync: patch.stravaSync } : {}),
        };
        store.put(updated);
        await promisifyTransaction(tx);
        return updated;
      } catch {
        return null;
      }
    });
  }

  async deleteCompletedActivity(activityId: string): Promise<boolean> {
    if (!this.available || !this.db) return false;

    return this.#enqueue<boolean>(async () => {
      if (!this.db) return false;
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

  async loadPreferences(): Promise<UserPreferencesRecord> {
    const defaults = createDefaultPreferences();
    if (!this.available || !this.db) return defaults;

    return this.#enqueue<UserPreferencesRecord>(async () => {
      if (!this.db) return defaults;
      try {
        const tx = this.db.transaction(STORES.PREFERENCES, 'readonly');
        const saved = await promisifyRequest<Partial<UserPreferencesRecord> | undefined>(
          tx.objectStore(STORES.PREFERENCES).get('feedback_prefs')
        );
        return normalizeStoredPreferences(saved);
      } catch {
        return defaults;
      }
    });
  }

  async savePreferences(prefs: Partial<UserPreferencesRecord>): Promise<boolean> {
    if (!this.available || !this.db) return false;

    return this.#enqueue<boolean>(async () => {
      if (!this.db) return false;
      try {
        const tx = this.db.transaction(STORES.PREFERENCES, 'readwrite');
        tx.objectStore(STORES.PREFERENCES).put({
          ...normalizeStoredPreferences(prefs),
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

