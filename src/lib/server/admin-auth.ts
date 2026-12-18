import crypto from 'node:crypto';
import { deriveAes256Key, isSecureCookieEnv, timingSafeEqualStrings } from './strava-crypto';

export const ADMIN_SESSION_COOKIE = 'paceline_ops_session';
export const ADMIN_SESSION_MAX_AGE_SEC = 60 * 60 * 12; // 12 hours

const TOKEN_VERSION = 'v1';
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;

export interface AdminServerConfig {
  pathSlug: string;
  password: string;
  cookieSecret: string;
}

export type AdminConfigResult =
  | { ok: true; config: AdminServerConfig }
  | { ok: false; missing: string[] };

export interface AdminSessionPayload {
  role: 'owner';
  issuedAt: number;
  expiresAt: number;
}

export function getAdminServerConfig(
  env: Record<string, string | undefined> = process.env
): AdminConfigResult {
  const pathSlug = env.ADMIN_PATH_SLUG?.trim() || '';
  const password = env.ADMIN_PASSWORD?.trim() || '';
  const cookieSecret = (env.ADMIN_COOKIE_SECRET || env.STRAVA_COOKIE_SECRET || '').trim();

  const missing: string[] = [];
  if (pathSlug.length < 12) missing.push('ADMIN_PATH_SLUG');
  if (password.length < 12) missing.push('ADMIN_PASSWORD');
  if (cookieSecret.length < 32) missing.push('ADMIN_COOKIE_SECRET');

  if (missing.length > 0) {
    return { ok: false, missing };
  }

  return {
    ok: true,
    config: { pathSlug, password, cookieSecret },
  };
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

/**
 * Constant-time comparison via SHA-256 digest so even length differences
 * do not leak timing information.
 */
export function verifyAdminSlug(
  candidate: string | undefined | null,
  expectedSlug: string
): boolean {
  if (!candidate || !expectedSlug) return false;
  return timingSafeEqualStrings(sha256Hex(candidate.trim()), sha256Hex(expectedSlug.trim()));
}

export function verifyAdminPassword(
  candidate: string | undefined | null,
  expectedPassword: string
): boolean {
  if (!candidate || !expectedPassword) return false;
  return timingSafeEqualStrings(sha256Hex(candidate), sha256Hex(expectedPassword));
}

export function encryptAdminSession(
  secret: string,
  nowEpochSec: number = Math.floor(Date.now() / 1000)
): string {
  const key = deriveAes256Key(secret);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const payload: AdminSessionPayload = {
    role: 'owner',
    issuedAt: nowEpochSec,
    expiresAt: nowEpochSec + ADMIN_SESSION_MAX_AGE_SEC,
  };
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

export function decryptAdminSession(
  cookieValue: string | undefined | null,
  secret: string,
  nowEpochSec: number = Math.floor(Date.now() / 1000)
): AdminSessionPayload | null {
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
    const parsed = JSON.parse(decrypted.toString('utf8')) as Partial<AdminSessionPayload>;
    if (
      parsed.role !== 'owner' ||
      typeof parsed.issuedAt !== 'number' ||
      typeof parsed.expiresAt !== 'number' ||
      !Number.isFinite(parsed.expiresAt) ||
      parsed.expiresAt <= nowEpochSec
    ) {
      return null;
    }
    return {
      role: 'owner',
      issuedAt: parsed.issuedAt,
      expiresAt: parsed.expiresAt,
    };
  } catch {
    return null;
  }
}

export function buildAdminSessionCookieOptions() {
  return {
    httpOnly: true,
    secure: isSecureCookieEnv(),
    sameSite: 'strict' as const,
    path: '/',
    maxAge: ADMIN_SESSION_MAX_AGE_SEC,
  };
}

export function buildClearAdminCookieOptions() {
  return {
    httpOnly: true,
    secure: isSecureCookieEnv(),
    sameSite: 'strict' as const,
    path: '/',
    maxAge: 0,
  };
}
