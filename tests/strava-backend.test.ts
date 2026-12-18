import { describe, expect, it } from 'vitest';
import {
  decryptStravaSession,
  encryptStravaSession,
  generateOAuthState,
  timingSafeEqualStrings,
  type StravaSessionPayload,
} from '@/lib/server/strava-crypto';
import {
  MAX_UPLOAD_PAYLOAD_BYTES,
  buildStravaAuthorizeUrl,
  ensureFreshStravaSession,
  exchangeStravaAuthCode,
  fetchStravaUploadStatus,
  getStravaServerConfig,
  isStravaCapacityFull,
  parseStravaDuplicateError,
  revokeStravaSession,
  uploadActivityToStrava,
  validateStravaUploadInput,
  type StravaServerConfig,
} from '@/lib/server/strava-client';

const TEST_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const OTHER_SECRET = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

const TEST_CONFIG: StravaServerConfig = {
  clientId: '12345',
  clientSecret: 'super_secret_strava_key',
  redirectUri: 'https://paceline.vercel.app/api/strava/callback',
  cookieSecret: TEST_SECRET,
};

const SAMPLE_SESSION: StravaSessionPayload = {
  accessToken: 'acc_token_123',
  refreshToken: 'ref_token_456',
  expiresAt: 1_800_000_000,
  athleteId: 998877,
  athleteName: 'Budi Runner',
  scope: 'read,activity:write',
};

describe('strava-crypto', () => {
  it('encrypts and decrypts a Strava session round-trip', () => {
    const encrypted = encryptStravaSession(SAMPLE_SESSION, TEST_SECRET);
    expect(encrypted.startsWith('v1.')).toBe(true);
    expect(encrypted).not.toContain(SAMPLE_SESSION.accessToken);
    expect(encrypted).not.toContain(SAMPLE_SESSION.refreshToken);

    const decrypted = decryptStravaSession(encrypted, TEST_SECRET);
    expect(decrypted).toEqual(SAMPLE_SESSION);
  });

  it('rejects tampered cookies, wrong secrets, and malformed strings', () => {
    const encrypted = encryptStravaSession(SAMPLE_SESSION, TEST_SECRET);
    const parts = encrypted.split('.');
    const tampered = [parts[0], parts[1], parts[2], `${parts[3].slice(0, -2)}AA`].join('.');

    expect(decryptStravaSession(tampered, TEST_SECRET)).toBeNull();
    expect(decryptStravaSession(encrypted, OTHER_SECRET)).toBeNull();
    expect(decryptStravaSession('invalid-cookie', TEST_SECRET)).toBeNull();
    expect(decryptStravaSession(undefined, TEST_SECRET)).toBeNull();
  });

  it('rejects secrets shorter than 32 characters', () => {
    expect(() => encryptStravaSession(SAMPLE_SESSION, 'too-short')).toThrow();
  });

  it('generates random OAuth state and compares strings safely', () => {
    const a = generateOAuthState();
    const b = generateOAuthState();
    expect(a.length).toBeGreaterThanOrEqual(24);
    expect(a).not.toBe(b);
    expect(timingSafeEqualStrings(a, a)).toBe(true);
    expect(timingSafeEqualStrings(a, b)).toBe(false);
    expect(timingSafeEqualStrings(a, undefined)).toBe(false);
  });
});

describe('strava-client config & OAuth', () => {
  it('validates required server environment variables', () => {
    const missing = getStravaServerConfig({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.missing).toEqual([
        'STRAVA_CLIENT_ID',
        'STRAVA_CLIENT_SECRET',
        'STRAVA_REDIRECT_URI',
        'STRAVA_COOKIE_SECRET',
      ]);
    }

    const valid = getStravaServerConfig({
      STRAVA_CLIENT_ID: TEST_CONFIG.clientId,
      STRAVA_CLIENT_SECRET: TEST_CONFIG.clientSecret,
      STRAVA_REDIRECT_URI: TEST_CONFIG.redirectUri,
      STRAVA_COOKIE_SECRET: TEST_CONFIG.cookieSecret,
    });
    expect(valid).toEqual({ ok: true, config: TEST_CONFIG });
  });

  it('builds a valid Strava authorize URL with activity:write scope', () => {
    const url = new URL(buildStravaAuthorizeUrl(TEST_CONFIG, 'csrf_state_xyz'));
    expect(url.origin + url.pathname).toBe('https://www.strava.com/oauth/authorize');
    expect(url.searchParams.get('client_id')).toBe('12345');
    expect(url.searchParams.get('redirect_uri')).toBe(TEST_CONFIG.redirectUri);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('scope')).toBe('activity:write');
    expect(url.searchParams.get('state')).toBe('csrf_state_xyz');
  });

  it('exchanges authorization code for Strava session tokens', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          access_token: 'new_acc',
          refresh_token: 'new_ref',
          expires_at: 1_900_000_000,
          athlete: { id: 42, firstname: 'Siti', lastname: 'Lari' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    const res = await exchangeStravaAuthCode(TEST_CONFIG, 'auth_code_1', 'read,activity:write', mockFetch);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.session.accessToken).toBe('new_acc');
      expect(res.session.refreshToken).toBe('new_ref');
      expect(res.session.athleteId).toBe(42);
      expect(res.session.athleteName).toBe('Siti Lari');
    }
  });

  it('skips token refresh when session is still fresh and rotates refresh token when expiring', async () => {
    let called = false;
    const mockFetch: typeof fetch = async () => {
      called = true;
      return new Response(
        JSON.stringify({
          access_token: 'refreshed_acc',
          refresh_token: 'rotated_ref',
          expires_at: 1_800_021_600,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const freshRes = await ensureFreshStravaSession(
      TEST_CONFIG,
      SAMPLE_SESSION,
      SAMPLE_SESSION.expiresAt - 600,
      mockFetch
    );
    expect(freshRes.ok).toBe(true);
    if (freshRes.ok) {
      expect(freshRes.refreshed).toBe(false);
    }
    expect(called).toBe(false);

    const expiringRes = await ensureFreshStravaSession(
      TEST_CONFIG,
      SAMPLE_SESSION,
      SAMPLE_SESSION.expiresAt - 100,
      mockFetch
    );
    expect(expiringRes.ok).toBe(true);
    if (expiringRes.ok) {
      expect(expiringRes.refreshed).toBe(true);
      expect(expiringRes.session.accessToken).toBe('refreshed_acc');
      expect(expiringRes.session.refreshToken).toBe('rotated_ref');
    }
    expect(called).toBe(true);
  });

  it('maps 401 refresh failure to RECONNECT_REQUIRED', async () => {
    const mockFetch: typeof fetch = async () => new Response('Unauthorized', { status: 401 });
    const res = await ensureFreshStravaSession(
      TEST_CONFIG,
      SAMPLE_SESSION,
      SAMPLE_SESSION.expiresAt + 10,
      mockFetch
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('RECONNECT_REQUIRED');
    }
  });
});

describe('strava-client upload validation & status normalization', () => {
  it('validates TCX/GPX upload payloads and rejects invalid or oversized inputs', () => {
    const validTcx = validateStravaUploadInput({
      activityId: 'run-uuid-123',
      dataType: 'tcx',
      payload: '<?xml version="1.0"?><TrainingCenterDatabase></TrainingCenterDatabase>',
      name: 'Morning Run',
      activityType: 'run',
    });
    expect(validTcx.ok).toBe(true);
    if (validTcx.ok) {
      expect(validTcx.value.externalId).toBe('paceline_run-uuid-123');
    }

    const badId = validateStravaUploadInput({
      activityId: '../bad/id',
      dataType: 'tcx',
      payload: '<TrainingCenterDatabase />',
    });
    expect(badId.ok).toBe(false);

    const badXml = validateStravaUploadInput({
      activityId: 'valid-1',
      dataType: 'gpx',
      payload: '<not-gpx />',
    });
    expect(badXml.ok).toBe(false);

    const oversized = validateStravaUploadInput({
      activityId: 'valid-2',
      dataType: 'gpx',
      payload: `<gpx>${'x'.repeat(MAX_UPLOAD_PAYLOAD_BYTES)}</gpx>`,
    });
    expect(oversized.ok).toBe(false);
  });

  it('detects Strava duplicate errors and extracts existing activity ID', () => {
    const dup = parseStravaDuplicateError('paceline_123.tcx duplicate of activity 987654321');
    expect(dup).toEqual({ isDuplicate: true, existingActivityId: 987654321 });

    const other = parseStravaDuplicateError('Malformed XML file');
    expect(other).toEqual({ isDuplicate: false, existingActivityId: null });
  });

  it('handles upload creation, status polling ready/duplicate, and rate limit', async () => {
    const validInput = validateStravaUploadInput({
      activityId: 'abc-123',
      dataType: 'tcx',
      payload: '<TrainingCenterDatabase></TrainingCenterDatabase>',
      name: 'Tempo 5K',
    });
    if (!validInput.ok) throw new Error('Expected valid input');

    const uploadRes = await uploadActivityToStrava(
      'acc_token',
      validInput.value,
      async () =>
        new Response(
          JSON.stringify({ id: 555, status: 'Your activity is still being processed.', error: null, activity_id: null }),
          { status: 201 }
        )
    );
    expect(uploadRes.ok).toBe(true);
    if (uploadRes.ok) {
      expect(uploadRes.upload).toMatchObject({ uploadId: 555, state: 'processing', activityId: null });
    }

    const readyRes = await fetchStravaUploadStatus('acc_token', 555, async () =>
      new Response(
        JSON.stringify({ id: 555, status: 'Your activity is ready.', error: null, activity_id: 12345678 }),
        { status: 200 }
      )
    );
    expect(readyRes.ok).toBe(true);
    if (readyRes.ok) {
      expect(readyRes.upload).toMatchObject({ uploadId: 555, state: 'ready', activityId: 12345678 });
    }

    const dupRes = await fetchStravaUploadStatus('acc_token', 555, async () =>
      new Response(
        JSON.stringify({ id: 555, error: 'paceline_abc-123.tcx duplicate of activity 12345678', activity_id: null }),
        { status: 200 }
      )
    );
    expect(dupRes.ok).toBe(true);
    if (dupRes.ok) {
      expect(dupRes.upload).toMatchObject({ state: 'duplicate', activityId: 12345678 });
    }

    const rateLimited = await fetchStravaUploadStatus('acc_token', 555, async () =>
      new Response('Too Many Requests', { status: 429 })
    );
    expect(rateLimited.ok).toBe(false);
    if (!rateLimited.ok) {
      expect(rateLimited.code).toBe('RATE_LIMITED');
    }
  });

  it('revokes Strava session via /oauth/revoke with Basic auth and falls back to refresh + deauthorize when needed', async () => {
    const calls: Array<{ url: string; auth?: string | null; body?: string }> = [];
    const primaryMock: typeof fetch = async (input, init) => {
      const headers = new Headers(init?.headers);
      calls.push({
        url: String(input),
        auth: headers.get('Authorization'),
        body: typeof init?.body === 'string' ? init.body : undefined,
      });
      return new Response(null, { status: 200 });
    };

    const resPrimary = await revokeStravaSession(
      TEST_CONFIG,
      SAMPLE_SESSION,
      SAMPLE_SESSION.expiresAt + 3600, // expired access token
      primaryMock
    );
    expect(resPrimary).toEqual({ revoked: true, method: 'revoke' });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://www.strava.com/oauth/revoke');
    expect(calls[0].auth).toBe(
      `Basic ${Buffer.from(`${TEST_CONFIG.clientId}:${TEST_CONFIG.clientSecret}`).toString('base64')}`
    );
    expect(calls[0].body).toContain('token=ref_token_456');
    expect(calls[0].body).toContain('token_type_hint=refresh_token');

    // Fallback path: /oauth/revoke returns 500 -> refresh expired token -> /oauth/deauthorize
    const fallbackCalls: string[] = [];
    const fallbackMock: typeof fetch = async (input) => {
      const url = String(input);
      fallbackCalls.push(url);
      if (url.endsWith('/oauth/revoke')) {
        return new Response('Server Error', { status: 500 });
      }
      if (url.endsWith('/oauth/token')) {
        return new Response(
          JSON.stringify({
            access_token: 'fresh_acc_for_deauth',
            refresh_token: 'fresh_ref',
            expires_at: SAMPLE_SESSION.expiresAt + 21_600,
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ access_token: 'fresh_acc_for_deauth' }), { status: 200 });
    };

    const resFallback = await revokeStravaSession(
      TEST_CONFIG,
      SAMPLE_SESSION,
      SAMPLE_SESSION.expiresAt + 3600,
      fallbackMock
    );
    expect(resFallback).toEqual({ revoked: true, method: 'deauthorize' });
    expect(fallbackCalls).toEqual([
      'https://www.strava.com/oauth/revoke',
      'https://www.strava.com/oauth/token',
      'https://www.strava.com/oauth/deauthorize',
    ]);
  });

  it('detects Strava 403 connected athlete limit and parses STRAVA_CAPACITY_FULL flag', async () => {
    expect(isStravaCapacityFull({})).toBe(false);
    expect(isStravaCapacityFull({ STRAVA_CAPACITY_FULL: 'false' })).toBe(false);
    expect(isStravaCapacityFull({ STRAVA_CAPACITY_FULL: 'true' })).toBe(true);
    expect(isStravaCapacityFull({ STRAVA_CAPACITY_FULL: '1' })).toBe(true);

    const limitRes = await exchangeStravaAuthCode(
      TEST_CONFIG,
      'auth_code_limit',
      'activity:write',
      async () =>
        new Response(JSON.stringify({ message: 'Limit of connected athletes exceeded' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        })
    );
    expect(limitRes.ok).toBe(false);
    if (!limitRes.ok) {
      expect(limitRes.code).toBe('ATHLETE_LIMIT_REACHED');
    }
  });
});
