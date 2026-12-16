import crypto from 'node:crypto';

export const STRAVA_SESSION_COOKIE = 'paceline_strava';
export const STRAVA_STATE_COOKIE = 'paceline_strava_state';

export const STRAVA_SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 180; // 180 days
export const STRAVA_STATE_MAX_AGE_SEC = 60 * 10; // 10 minutes

const TOKEN_VERSION = 'v1';
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;

export interface StravaSessionPayload {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // Unix epoch seconds
  athleteId: number;
  athleteName: string | null;
  scope: string;
}

export function deriveAes256Key(secret: string): Buffer {
  const trimmed = secret.trim();
  if (trimmed.length < 32) {
    throw new Error('STRAVA_COOKIE_SECRET must be at least 32 characters.');
  }
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  return crypto.createHash('sha256').update(trimmed, 'utf8').digest();
}

export function encryptStravaSession(
  payload: StravaSessionPayload,
  secret: string
): string {
  const key = deriveAes256Key(secret);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    TOKEN_VERSION,
    iv.toString('base64url'),
    authTag.toString('base64url'),
    encrypted.toString('base64url'),
  ].join('.');
}

function isValidSessionPayload(value: unknown): value is StravaSessionPayload {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Partial<StravaSessionPayload>;
  return (
    typeof obj.accessToken === 'string' &&
    obj.accessToken.length > 0 &&
    typeof obj.refreshToken === 'string' &&
    obj.refreshToken.length > 0 &&
    typeof obj.expiresAt === 'number' &&
    Number.isFinite(obj.expiresAt) &&
    obj.expiresAt > 0 &&
    typeof obj.athleteId === 'number' &&
    Number.isInteger(obj.athleteId) &&
    obj.athleteId > 0 &&
    (obj.athleteName === null || typeof obj.athleteName === 'string') &&
    typeof obj.scope === 'string'
  );
}

export function decryptStravaSession(
  cookieValue: string | undefined | null,
  secret: string
): StravaSessionPayload | null {
  if (!cookieValue || typeof cookieValue !== 'string') return null;
  const parts = cookieValue.split('.');
  if (parts.length !== 4 || parts[0] !== TOKEN_VERSION) return null;

  try {
    const key = deriveAes256Key(secret);
    const iv = Buffer.from(parts[1], 'base64url');
    const authTag = Buffer.from(parts[2], 'base64url');
    const ciphertext = Buffer.from(parts[3], 'base64url');

    if (iv.length !== IV_BYTES || authTag.length !== AUTH_TAG_BYTES || ciphertext.length === 0) {
      return null;
    }

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    const parsed: unknown = JSON.parse(decrypted.toString('utf8'));
    return isValidSessionPayload(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function generateOAuthState(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function timingSafeEqualStrings(a: string | undefined | null, b: string | undefined | null): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function isSecureCookieEnv(): boolean {
  return process.env.NODE_ENV === 'production';
}

export function buildSessionCookieOptions() {
  return {
    httpOnly: true,
    secure: isSecureCookieEnv(),
    sameSite: 'lax' as const,
    path: '/api/strava',
    maxAge: STRAVA_SESSION_MAX_AGE_SEC,
  };
}

export function buildStateCookieOptions() {
  return {
    httpOnly: true,
    secure: isSecureCookieEnv(),
    sameSite: 'lax' as const,
    path: '/api/strava',
    maxAge: STRAVA_STATE_MAX_AGE_SEC,
  };
}

export function buildClearCookieOptions() {
  return {
    httpOnly: true,
    secure: isSecureCookieEnv(),
    sameSite: 'lax' as const,
    path: '/api/strava',
    maxAge: 0,
  };
}
