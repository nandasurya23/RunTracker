import { ACTIVITY_MODES } from '@/engines/interval-presets';
import type { SavedActivityRecord, StravaSyncMeta } from '@/engines/workout-types';
import { buildTcxXml } from '@/engines/tcx-exporter';

export interface StravaConnectionStatus {
  configured: boolean;
  connected: boolean;
  capacityFull?: boolean;
  capacityNoticeId?: string;
  capacityNoticeEn?: string;
  athleteName?: string | null;
  scope?: string;
}

export interface StravaSyncOutcome {
  ok: boolean;
  meta: StravaSyncMeta;
  reconnectRequired?: boolean;
  rateLimited?: boolean;
}

const POLL_DELAYS_MS = [2000, 3000, 4000, 5000, 5000];

export function getStravaConnectUrl(): string {
  return '/api/strava/auth';
}

export function getStravaActivityUrl(activityId: number): string {
  return `https://www.strava.com/activities/${activityId}`;
}

export function hasGpsRoutePoints(activity: Pick<SavedActivityRecord, 'segments'> | null | undefined): boolean {
  if (!activity || !Array.isArray(activity.segments)) return false;
  let total = 0;
  for (const seg of activity.segments) {
    if (Array.isArray(seg?.points)) {
      total += seg.points.length;
      if (total >= 2) return true;
    }
  }
  return false;
}

export async function fetchStravaStatus(): Promise<StravaConnectionStatus> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { configured: true, connected: false };
  }
  try {
    const res = await fetch('/api/strava/status', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!res.ok) return { configured: false, connected: false };
    const data = (await res.json()) as Partial<StravaConnectionStatus>;
    return {
      configured: Boolean(data.configured),
      connected: Boolean(data.connected),
      capacityFull: Boolean(data.capacityFull),
      capacityNoticeId: typeof data.capacityNoticeId === 'string' ? data.capacityNoticeId : undefined,
      capacityNoticeEn: typeof data.capacityNoticeEn === 'string' ? data.capacityNoticeEn : undefined,
      athleteName: typeof data.athleteName === 'string' ? data.athleteName : null,
      scope: typeof data.scope === 'string' ? data.scope : undefined,
    };
  } catch {
    return { configured: false, connected: false };
  }
}

export async function disconnectStrava(): Promise<boolean> {
  try {
    const res = await fetch('/api/strava/disconnect', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
    });
    return res.ok;
  } catch {
    return false;
  }
}

function buildStravaActivityTitle(activity: SavedActivityRecord): string {
  const distKm = ((activity.distanceMeters || 0) / 1000).toFixed(2);
  const modeLabel =
    activity.activityMode === ACTIVITY_MODES.WALK
      ? 'Walk'
      : activity.activityMode === ACTIVITY_MODES.RUN_WALK
        ? 'Run-Walk'
        : activity.activityMode === ACTIVITY_MODES.INTERVAL
          ? 'Interval Run'
          : activity.activityMode === ACTIVITY_MODES.TEMPO
            ? 'Tempo Run'
            : 'Run';
  return `PACELINE ${modeLabel} · ${distKm} km`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface UploadApiResponse {
  ok?: boolean;
  code?: string;
  message?: string;
  upload?: {
    uploadId: number;
    state: 'processing' | 'ready' | 'duplicate' | 'error';
    activityId: number | null;
    error: string | null;
  };
}

export async function pollStravaUploadStatus(
  uploadId: number,
  delaysMs: ReadonlyArray<number> = [0, 2500, 4000]
): Promise<StravaSyncOutcome> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      meta: {
        status: 'uploading',
        uploadId,
        lastError: 'Device is offline. Tap to check Strava status when online.',
      },
    };
  }

  try {
    for (const delayMs of delaysMs) {
      if (delayMs > 0) await sleep(delayMs);
      const pollRes = await fetch(`/api/strava/uploads/${uploadId}`, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const pollData = (await pollRes.json().catch(() => ({}))) as UploadApiResponse;
      if (!pollRes.ok || !pollData.ok || !pollData.upload) {
        const code = pollData.code || '';
        if (code === 'RECONNECT_REQUIRED' || code === 'NOT_CONNECTED' || pollRes.status === 401) {
          return {
            ok: false,
            reconnectRequired: true,
            meta: {
              status: 'failed',
              uploadId,
              lastError: pollData.message || 'Strava session expired. Please reconnect.',
            },
          };
        }
        if (code === 'RATE_LIMITED' || pollRes.status === 429) {
          return {
            ok: false,
            rateLimited: true,
            meta: {
              status: 'uploading',
              uploadId,
              lastError: 'Uploaded to Strava; status check delayed by rate limit.',
            },
          };
        }
        return {
          ok: false,
          meta: {
            status: 'uploading',
            uploadId,
            lastError: pollData.message || `Could not check Strava status (HTTP ${pollRes.status}).`,
          },
        };
      }

      const current = pollData.upload;
      if (current.state === 'ready' || current.state === 'duplicate') {
        return {
          ok: true,
          meta: {
            status: 'synced',
            uploadId: current.uploadId || uploadId,
            activityId: current.activityId,
            syncedAtMs: Date.now(),
            lastError: null,
          },
        };
      }
      if (current.state === 'error') {
        return {
          ok: false,
          meta: {
            status: 'failed',
            uploadId: current.uploadId || uploadId,
            lastError: current.error || 'Strava could not process this activity.',
          },
        };
      }
    }

    return {
      ok: true,
      meta: {
        status: 'uploading',
        uploadId,
        lastError: null,
      },
    };
  } catch {
    return {
      ok: false,
      meta: {
        status: 'uploading',
        uploadId,
        lastError: 'Network error while checking Strava upload status.',
      },
    };
  }
}

export async function syncActivityToStrava(
  activity: SavedActivityRecord,
  options?: { trimPrivacyMeters?: number }
): Promise<StravaSyncOutcome> {
  if (!hasGpsRoutePoints(activity)) {
    return {
      ok: false,
      meta: {
        status: 'failed',
        lastError: 'No GPS track points available to upload.',
      },
    };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      meta: {
        status: 'failed',
        lastError: 'Device is offline. Retry when connected.',
      },
    };
  }

  const tcxPayload = buildTcxXml(
    {
      ...activity,
      startedAtMs: activity.startedAtMs ?? Date.now(),
    },
    options?.trimPrivacyMeters ? { trimPrivacyMeters: options.trimPrivacyMeters } : undefined
  );

  try {
    const uploadRes = await fetch('/api/strava/upload', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        activityId: activity.id,
        dataType: 'tcx',
        payload: tcxPayload,
        name: buildStravaActivityTitle(activity),
        description: activity.notes || '',
        activityType: activity.activityMode === ACTIVITY_MODES.WALK ? 'walk' : 'run',
      }),
    });

    const uploadData = (await uploadRes.json().catch(() => ({}))) as UploadApiResponse;
    if (!uploadRes.ok || !uploadData.ok || !uploadData.upload) {
      const code = uploadData.code || '';
      return {
        ok: false,
        reconnectRequired: code === 'RECONNECT_REQUIRED' || code === 'NOT_CONNECTED' || uploadRes.status === 401,
        rateLimited: code === 'RATE_LIMITED' || uploadRes.status === 429,
        meta: {
          status: 'failed',
          lastError: uploadData.message || `Upload failed (HTTP ${uploadRes.status}).`,
        },
      };
    }

    const initial = uploadData.upload;
    if (initial.state === 'ready' || initial.state === 'duplicate') {
      return {
        ok: true,
        meta: {
          status: 'synced',
          uploadId: initial.uploadId,
          activityId: initial.activityId,
          syncedAtMs: Date.now(),
          lastError: null,
        },
      };
    }

    if (initial.state === 'error') {
      return {
        ok: false,
        meta: {
          status: 'failed',
          uploadId: initial.uploadId,
          lastError: initial.error || 'Strava could not process this activity.',
        },
      };
    }

    return await pollStravaUploadStatus(initial.uploadId, POLL_DELAYS_MS);
  } catch {
    return {
      ok: false,
      meta: {
        status: 'failed',
        lastError: 'Network error while syncing with Strava.',
      },
    };
  }
}
