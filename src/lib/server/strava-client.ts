import type { StravaSessionPayload } from './strava-crypto';
import { stripControlChars } from './request-security';

export const STRAVA_OAUTH_AUTHORIZE_URL = 'https://www.strava.com/oauth/authorize';
export const STRAVA_OAUTH_TOKEN_URL = 'https://www.strava.com/oauth/token';
export const STRAVA_OAUTH_REVOKE_URL = 'https://www.strava.com/oauth/revoke';
export const STRAVA_OAUTH_DEAUTHORIZE_URL = 'https://www.strava.com/oauth/deauthorize';
export const STRAVA_UPLOADS_URL = 'https://www.strava.com/api/v3/uploads';

export const STRAVA_REQUIRED_SCOPE = 'activity:write';
export const STRAVA_REFRESH_BUFFER_SEC = 300; // Refresh 5 minutes before expiry
export const MAX_UPLOAD_PAYLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

const STRAVA_FETCH_TIMEOUT_MS = 12_000;
const STRAVA_UPLOAD_TIMEOUT_MS = 25_000;

function makeTimeoutSignal(ms: number): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(ms)
    : undefined;
}

export type StravaErrorCode =
  | 'NOT_CONFIGURED'
  | 'NOT_CONNECTED'
  | 'RECONNECT_REQUIRED'
  | 'RATE_LIMITED'
  | 'ATHLETE_LIMIT_REACHED'
  | 'INVALID_PAYLOAD'
  | 'TOKEN_EXCHANGE_FAILED'
  | 'TOKEN_REFRESH_FAILED'
  | 'UPLOAD_FAILED'
  | 'STATUS_CHECK_FAILED';

export function isStravaCapacityFull(
  env: Record<string, string | undefined> = process.env
): boolean {
  const raw = env.STRAVA_CAPACITY_FULL?.trim().toLowerCase();
  return raw === 'true' || raw === '1';
}

export interface StravaServerConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  cookieSecret: string;
}

export type StravaConfigResult =
  | { ok: true; config: StravaServerConfig }
  | { ok: false; missing: string[] };

export function getStravaServerConfig(
  env: Record<string, string | undefined> = process.env
): StravaConfigResult {
  const clientId = env.STRAVA_CLIENT_ID?.trim() || '';
  const clientSecret = env.STRAVA_CLIENT_SECRET?.trim() || '';
  const redirectUri = env.STRAVA_REDIRECT_URI?.trim() || '';
  const cookieSecret = env.STRAVA_COOKIE_SECRET?.trim() || '';

  const missing: string[] = [];
  if (!clientId) missing.push('STRAVA_CLIENT_ID');
  if (!clientSecret) missing.push('STRAVA_CLIENT_SECRET');
  if (!redirectUri) missing.push('STRAVA_REDIRECT_URI');
  if (cookieSecret.length < 32) missing.push('STRAVA_COOKIE_SECRET');

  if (missing.length > 0) {
    return { ok: false, missing };
  }

  return {
    ok: true,
    config: { clientId, clientSecret, redirectUri, cookieSecret },
  };
}

export function buildStravaAuthorizeUrl(config: StravaServerConfig, state: string): string {
  const url = new URL(STRAVA_OAUTH_AUTHORIZE_URL);
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('redirect_uri', config.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('approval_prompt', 'auto');
  url.searchParams.set('scope', STRAVA_REQUIRED_SCOPE);
  url.searchParams.set('state', state);
  return url.toString();
}

interface StravaTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_at?: number;
  athlete?: {
    id?: number;
    firstname?: string;
    lastname?: string;
  };
}

function formatAthleteName(athlete?: StravaTokenResponse['athlete']): string | null {
  if (!athlete) return null;
  const full = [athlete.firstname, athlete.lastname]
    .map((part) => (typeof part === 'string' ? part.trim() : ''))
    .filter(Boolean)
    .join(' ');
  return full ? full.slice(0, 80) : null;
}

export async function exchangeStravaAuthCode(
  config: StravaServerConfig,
  code: string,
  grantedScope: string = STRAVA_REQUIRED_SCOPE,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: true; session: StravaSessionPayload } | { ok: false; code: StravaErrorCode; message: string }> {
  const body = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    code,
    grant_type: 'authorization_code',
  });

  try {
    const res = await fetchImpl(STRAVA_OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      cache: 'no-store',
      signal: makeTimeoutSignal(STRAVA_FETCH_TIMEOUT_MS),
    });

    if (res.status === 429) {
      return { ok: false, code: 'RATE_LIMITED', message: 'Strava API rate limit reached. Try again later.' };
    }
    if (res.status === 403) {
      return {
        ok: false,
        code: 'ATHLETE_LIMIT_REACHED',
        message: 'Strava connected athlete capacity is temporarily full.',
      };
    }
    if (!res.ok) {
      return { ok: false, code: 'TOKEN_EXCHANGE_FAILED', message: 'Failed to exchange Strava authorization code.' };
    }

    const data = (await res.json()) as StravaTokenResponse;
    if (
      !data.access_token ||
      !data.refresh_token ||
      typeof data.expires_at !== 'number' ||
      !Number.isFinite(data.expires_at) ||
      typeof data.athlete?.id !== 'number'
    ) {
      return { ok: false, code: 'TOKEN_EXCHANGE_FAILED', message: 'Incomplete token payload from Strava.' };
    }

    return {
      ok: true,
      session: {
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        expiresAt: Math.floor(data.expires_at),
        athleteId: data.athlete.id,
        athleteName: formatAthleteName(data.athlete),
        scope: grantedScope || STRAVA_REQUIRED_SCOPE,
      },
    };
  } catch {
    return { ok: false, code: 'TOKEN_EXCHANGE_FAILED', message: 'Network error while contacting Strava OAuth.' };
  }
}

export async function ensureFreshStravaSession(
  config: StravaServerConfig,
  session: StravaSessionPayload,
  nowEpochSec: number = Math.floor(Date.now() / 1000),
  fetchImpl: typeof fetch = fetch
): Promise<
  | { ok: true; session: StravaSessionPayload; refreshed: boolean }
  | { ok: false; code: StravaErrorCode; message: string }
> {
  if (session.expiresAt - STRAVA_REFRESH_BUFFER_SEC > nowEpochSec) {
    return { ok: true, session, refreshed: false };
  }

  const body = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    grant_type: 'refresh_token',
    refresh_token: session.refreshToken,
  });

  try {
    const res = await fetchImpl(STRAVA_OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      cache: 'no-store',
      signal: makeTimeoutSignal(STRAVA_FETCH_TIMEOUT_MS),
    });

    if (res.status === 429) {
      return { ok: false, code: 'RATE_LIMITED', message: 'Strava API rate limit reached.' };
    }
    if (res.status === 400 || res.status === 401) {
      return {
        ok: false,
        code: 'RECONNECT_REQUIRED',
        message: 'Strava authorization expired or revoked. Please reconnect Strava.',
      };
    }
    if (!res.ok) {
      return { ok: false, code: 'TOKEN_REFRESH_FAILED', message: 'Failed to refresh Strava access token.' };
    }

    const data = (await res.json()) as StravaTokenResponse;
    if (
      !data.access_token ||
      typeof data.expires_at !== 'number' ||
      !Number.isFinite(data.expires_at)
    ) {
      return { ok: false, code: 'TOKEN_REFRESH_FAILED', message: 'Incomplete refresh response from Strava.' };
    }

    return {
      ok: true,
      refreshed: true,
      session: {
        ...session,
        accessToken: data.access_token,
        // Always persist rotated refresh_token if Strava returns a new one
        refreshToken: data.refresh_token || session.refreshToken,
        expiresAt: Math.floor(data.expires_at),
      },
    };
  } catch {
    return { ok: false, code: 'TOKEN_REFRESH_FAILED', message: 'Network error while refreshing Strava token.' };
  }
}

export interface ValidatedStravaUploadInput {
  activityId: string;
  externalId: string;
  dataType: 'tcx' | 'gpx';
  payload: string;
  name: string;
  description: string;
  activityType: 'run' | 'walk';
}

export function validateStravaUploadInput(
  raw: unknown
): { ok: true; value: ValidatedStravaUploadInput } | { ok: false; message: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, message: 'Invalid JSON request body.' };
  }
  const input = raw as Record<string, unknown>;

  const activityId = typeof input.activityId === 'string' ? input.activityId.trim() : '';
  if (!activityId || activityId.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(activityId)) {
    return { ok: false, message: 'Invalid activityId.' };
  }

  const dataType = input.dataType === 'gpx' ? 'gpx' : input.dataType === 'tcx' ? 'tcx' : null;
  if (!dataType) {
    return { ok: false, message: 'dataType must be "tcx" or "gpx".' };
  }

  const payload = typeof input.payload === 'string' ? input.payload : '';
  if (!payload.trim()) {
    return { ok: false, message: 'Upload payload cannot be empty.' };
  }
  const byteLength = Buffer.byteLength(payload, 'utf8');
  if (byteLength > MAX_UPLOAD_PAYLOAD_BYTES) {
    return { ok: false, message: 'Upload payload exceeds 10 MB limit.' };
  }

  if (dataType === 'tcx' && !payload.includes('<TrainingCenterDatabase')) {
    return { ok: false, message: 'Payload is not a valid TCX document.' };
  }
  if (dataType === 'gpx' && !payload.includes('<gpx')) {
    return { ok: false, message: 'Payload is not a valid GPX document.' };
  }

  const cleanName = typeof input.name === 'string' ? stripControlChars(input.name) : '';
  const name = cleanName ? cleanName.slice(0, 100) : 'PACELINE Run';
  const description =
    typeof input.description === 'string'
      ? input.description.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').trim().slice(0, 1000)
      : '';
  const activityType = input.activityType === 'walk' ? 'walk' : 'run';

  return {
    ok: true,
    value: {
      activityId,
      externalId: `paceline_${activityId}`,
      dataType,
      payload,
      name,
      description,
      activityType,
    },
  };
}

export function parseStravaDuplicateError(errorText: string | null | undefined): {
  isDuplicate: boolean;
  existingActivityId: number | null;
} {
  if (!errorText || typeof errorText !== 'string') {
    return { isDuplicate: false, existingActivityId: null };
  }
  const lower = errorText.toLowerCase();
  if (!lower.includes('duplicate')) {
    return { isDuplicate: false, existingActivityId: null };
  }
  const match = errorText.match(/duplicate of activity\s+(\d+)/i);
  const parsedId = match ? Number(match[1]) : null;
  return {
    isDuplicate: true,
    existingActivityId: parsedId && Number.isSafeInteger(parsedId) ? parsedId : null,
  };
}

interface StravaUploadApiResponse {
  id?: number;
  external_id?: string | null;
  error?: string | null;
  status?: string | null;
  activity_id?: number | null;
}

export interface StravaUploadNormalizedResult {
  uploadId: number;
  state: 'processing' | 'ready' | 'duplicate' | 'error';
  activityId: number | null;
  error: string | null;
  rawStatus: string | null;
}

function normalizeStravaUploadResponse(data: StravaUploadApiResponse): StravaUploadNormalizedResult {
  const uploadId = typeof data.id === 'number' && Number.isSafeInteger(data.id) ? data.id : 0;
  const activityId =
    typeof data.activity_id === 'number' && Number.isSafeInteger(data.activity_id)
      ? data.activity_id
      : null;
  const error = typeof data.error === 'string' && data.error.trim() ? data.error.trim() : null;
  const rawStatus = typeof data.status === 'string' ? data.status : null;

  if (activityId) {
    return { uploadId, state: 'ready', activityId, error: null, rawStatus };
  }
  if (error) {
    const dup = parseStravaDuplicateError(error);
    if (dup.isDuplicate) {
      return {
        uploadId,
        state: 'duplicate',
        activityId: dup.existingActivityId,
        error,
        rawStatus,
      };
    }
    return { uploadId, state: 'error', activityId: null, error, rawStatus };
  }
  return { uploadId, state: 'processing', activityId: null, error: null, rawStatus };
}

export async function uploadActivityToStrava(
  accessToken: string,
  input: ValidatedStravaUploadInput,
  fetchImpl: typeof fetch = fetch
): Promise<
  | { ok: true; upload: StravaUploadNormalizedResult }
  | { ok: false; code: StravaErrorCode; message: string; httpStatus: number }
> {
  const form = new FormData();
  const mimeType = input.dataType === 'gpx' ? 'application/gpx+xml' : 'application/xml';
  const fileBlob = new Blob([input.payload], { type: mimeType });
  form.append('file', fileBlob, `${input.externalId}.${input.dataType}`);
  form.append('data_type', input.dataType);
  form.append('external_id', input.externalId);
  form.append('activity_type', input.activityType);
  form.append('name', input.name);
  if (input.description) {
    form.append('description', input.description);
  }

  try {
    const res = await fetchImpl(STRAVA_UPLOADS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: form,
      cache: 'no-store',
      signal: makeTimeoutSignal(STRAVA_UPLOAD_TIMEOUT_MS),
    });

    if (res.status === 401) {
      return {
        ok: false,
        code: 'RECONNECT_REQUIRED',
        message: 'Strava session is no longer valid. Please reconnect Strava.',
        httpStatus: 401,
      };
    }
    if (res.status === 429) {
      return {
        ok: false,
        code: 'RATE_LIMITED',
        message: 'Strava upload rate limit reached. Please retry in a few minutes.',
        httpStatus: 429,
      };
    }

    const data = (await res.json().catch(() => null)) as StravaUploadApiResponse | null;
    if (!res.ok) {
      if (data && data.error) {
        const normalized = normalizeStravaUploadResponse(data);
        if (normalized.state === 'duplicate') {
          return { ok: true, upload: normalized };
        }
        return {
          ok: false,
          code: 'UPLOAD_FAILED',
          message: data.error,
          httpStatus: res.status >= 400 && res.status < 600 ? res.status : 502,
        };
      }
      return {
        ok: false,
        code: 'UPLOAD_FAILED',
        message: `Strava upload failed with HTTP ${res.status}.`,
        httpStatus: res.status >= 400 && res.status < 600 ? res.status : 502,
      };
    }

    if (!data || typeof data.id !== 'number') {
      return {
        ok: false,
        code: 'UPLOAD_FAILED',
        message: 'Unexpected upload response from Strava.',
        httpStatus: 502,
      };
    }

    return { ok: true, upload: normalizeStravaUploadResponse(data) };
  } catch {
    return {
      ok: false,
      code: 'UPLOAD_FAILED',
      message: 'Network error while uploading to Strava.',
      httpStatus: 502,
    };
  }
}

export async function fetchStravaUploadStatus(
  accessToken: string,
  uploadId: number,
  fetchImpl: typeof fetch = fetch
): Promise<
  | { ok: true; upload: StravaUploadNormalizedResult }
  | { ok: false; code: StravaErrorCode; message: string; httpStatus: number }
> {
  try {
    const res = await fetchImpl(`${STRAVA_UPLOADS_URL}/${uploadId}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      cache: 'no-store',
      signal: makeTimeoutSignal(STRAVA_FETCH_TIMEOUT_MS),
    });

    if (res.status === 401) {
      return {
        ok: false,
        code: 'RECONNECT_REQUIRED',
        message: 'Strava session is no longer valid. Please reconnect Strava.',
        httpStatus: 401,
      };
    }
    if (res.status === 429) {
      return {
        ok: false,
        code: 'RATE_LIMITED',
        message: 'Strava API rate limit reached. Please retry shortly.',
        httpStatus: 429,
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        code: 'STATUS_CHECK_FAILED',
        message: `Strava upload status check failed with HTTP ${res.status}.`,
        httpStatus: res.status >= 400 && res.status < 600 ? res.status : 502,
      };
    }

    const data = (await res.json()) as StravaUploadApiResponse;
    return { ok: true, upload: normalizeStravaUploadResponse(data) };
  } catch {
    return {
      ok: false,
      code: 'STATUS_CHECK_FAILED',
      message: 'Network error while checking Strava upload status.',
      httpStatus: 502,
    };
  }
}

export async function deauthorizeStravaToken(
  accessToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<boolean> {
  try {
    const body = new URLSearchParams({ access_token: accessToken });
    const res = await fetchImpl(STRAVA_OAUTH_DEAUTHORIZE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      cache: 'no-store',
      signal: makeTimeoutSignal(STRAVA_FETCH_TIMEOUT_MS),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Revokes an athlete's Strava authorization reliably even if the short-lived access token
 * has expired (>6h old). Uses Strava's recommended POST /oauth/revoke (HTTP Basic Auth)
 * with refresh_token first, falling back to refresh + legacy /oauth/deauthorize if needed.
 */
export async function revokeStravaSession(
  config: StravaServerConfig,
  session: StravaSessionPayload,
  nowEpochSec: number = Math.floor(Date.now() / 1000),
  fetchImpl: typeof fetch = fetch
): Promise<{ revoked: boolean; method: 'revoke' | 'deauthorize' | 'already_invalid' | 'failed' }> {
  const basicAuth = Buffer.from(`${config.clientId}:${config.clientSecret}`, 'utf8').toString('base64');

  try {
    const body = new URLSearchParams({
      token: session.refreshToken,
      token_type_hint: 'refresh_token',
    });
    const res = await fetchImpl(STRAVA_OAUTH_REVOKE_URL, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
      cache: 'no-store',
      signal: makeTimeoutSignal(STRAVA_FETCH_TIMEOUT_MS),
    });
    if (res.ok) {
      return { revoked: true, method: 'revoke' };
    }
  } catch {
    // Fall through to refresh + legacy deauthorize fallback
  }

  const fresh = await ensureFreshStravaSession(config, session, nowEpochSec, fetchImpl);
  if (!fresh.ok) {
    if (fresh.code === 'RECONNECT_REQUIRED') {
      return { revoked: true, method: 'already_invalid' };
    }
    return { revoked: false, method: 'failed' };
  }

  const ok = await deauthorizeStravaToken(fresh.session.accessToken, fetchImpl);
  return { revoked: ok, method: ok ? 'deauthorize' : 'failed' };
}
