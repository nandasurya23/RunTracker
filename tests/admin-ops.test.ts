import { describe, expect, it } from 'vitest';
import {
  ADMIN_SESSION_MAX_AGE_SEC,
  decryptAdminSession,
  encryptAdminSession,
  getAdminServerConfig,
  verifyAdminPassword,
  verifyAdminSlug,
} from '@/lib/server/admin-auth';
import { parseRuntimeAppSettings } from '@/lib/server/app-settings';

const SECRET_32 = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const OTHER_SECRET = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

describe('admin-auth', () => {
  it('validates required admin env variables and falls back to STRAVA_COOKIE_SECRET', () => {
    const missing = getAdminServerConfig({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.missing).toEqual(['ADMIN_PATH_SLUG', 'ADMIN_PASSWORD', 'ADMIN_COOKIE_SECRET']);
    }

    const tooShort = getAdminServerConfig({
      ADMIN_PATH_SLUG: 'short',
      ADMIN_PASSWORD: 'short',
      STRAVA_COOKIE_SECRET: SECRET_32,
    });
    expect(tooShort.ok).toBe(false);

    const valid = getAdminServerConfig({
      ADMIN_PATH_SLUG: 'pl-9x7k2m4q8v1a2b',
      ADMIN_PASSWORD: 'super-strong-owner-passphrase',
      STRAVA_COOKIE_SECRET: SECRET_32,
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.config.cookieSecret).toBe(SECRET_32);
    }
  });

  it('verifies secret slug and passphrase in constant time', () => {
    expect(verifyAdminSlug('pl-9x7k2m4q8v1a2b', 'pl-9x7k2m4q8v1a2b')).toBe(true);
    expect(verifyAdminSlug('admin', 'pl-9x7k2m4q8v1a2b')).toBe(false);
    expect(verifyAdminSlug('', 'pl-9x7k2m4q8v1a2b')).toBe(false);

    expect(verifyAdminPassword('my-owner-secret-123', 'my-owner-secret-123')).toBe(true);
    expect(verifyAdminPassword('wrong-password', 'my-owner-secret-123')).toBe(false);
  });

  it('encrypts, decrypts, and enforces expiry on admin session cookies', () => {
    const now = 1_800_000_000;
    const token = encryptAdminSession(SECRET_32, now);
    expect(token.startsWith('v1.')).toBe(true);

    const valid = decryptAdminSession(token, SECRET_32, now + 60);
    expect(valid).toEqual({
      role: 'owner',
      issuedAt: now,
      expiresAt: now + ADMIN_SESSION_MAX_AGE_SEC,
    });

    // Expired session rejected
    expect(decryptAdminSession(token, SECRET_32, now + ADMIN_SESSION_MAX_AGE_SEC + 1)).toBeNull();
    // Wrong secret rejected
    expect(decryptAdminSession(token, OTHER_SECRET, now + 60)).toBeNull();
    // Tampered token rejected
    expect(decryptAdminSession(`${token.slice(0, -2)}AA`, SECRET_32, now + 60)).toBeNull();
  });
});

describe('app-settings', () => {
  it('sanitizes control characters and enforces max lengths on runtime settings', () => {
    const parsed = parseRuntimeAppSettings(
      {
        stravaCapacityFull: true,
        stravaNoticeId: 'Kuota   penuh\x00sementara',
        stravaNoticeEn: 'A'.repeat(300),
        announcementEnabled: true,
        announcementId: 'Update baru!',
        announcementEn: 'New update!',
      },
      '2026-12-18T05:00:00.000Z'
    );

    expect(parsed.stravaCapacityFull).toBe(true);
    expect(parsed.stravaNoticeId).toBe('Kuota penuhsementara');
    expect(parsed.stravaNoticeEn.length).toBe(240);
    expect(parsed.announcementEnabled).toBe(true);
    expect(parsed.updatedAt).toBe('2026-12-18T05:00:00.000Z');
  });
});
