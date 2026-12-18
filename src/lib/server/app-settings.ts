import type { Pool } from 'pg';
import { getDbPool } from './db';
import { stripControlChars } from './request-security';
import { isStravaCapacityFull } from './strava-client';

export const RUNTIME_FLAGS_KEY = 'runtime_flags';
const CACHE_TTL_MS = 10_000;

export interface RuntimeAppSettings {
  stravaCapacityFull: boolean;
  stravaNoticeId: string;
  stravaNoticeEn: string;
  announcementEnabled: boolean;
  announcementId: string;
  announcementEn: string;
  updatedAt: string | null;
}

export const DEFAULT_RUNTIME_SETTINGS: RuntimeAppSettings = {
  stravaCapacityFull: false,
  stravaNoticeId: '',
  stravaNoticeEn: '',
  announcementEnabled: false,
  announcementId: '',
  announcementEn: '',
  updatedAt: null,
};

let cachedSettings: { value: RuntimeAppSettings; expiresAtMs: number } | null = null;

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return stripControlChars(raw).slice(0, maxLen);
}

export function parseRuntimeAppSettings(
  raw: unknown,
  updatedAt: string | null = null
): RuntimeAppSettings {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    stravaCapacityFull: Boolean(obj.stravaCapacityFull),
    stravaNoticeId: sanitizeText(obj.stravaNoticeId, 240),
    stravaNoticeEn: sanitizeText(obj.stravaNoticeEn, 240),
    announcementEnabled: Boolean(obj.announcementEnabled),
    announcementId: sanitizeText(obj.announcementId, 220),
    announcementEn: sanitizeText(obj.announcementEn, 220),
    updatedAt,
  };
}

export function invalidateRuntimeSettingsCache(): void {
  cachedSettings = null;
}

export async function getRuntimeAppSettings(
  options: { bypassCache?: boolean; pool?: Pool | null } = {}
): Promise<RuntimeAppSettings> {
  const now = Date.now();
  if (!options.bypassCache && cachedSettings && cachedSettings.expiresAtMs > now) {
    return cachedSettings.value;
  }

  const envFallback: RuntimeAppSettings = {
    ...DEFAULT_RUNTIME_SETTINGS,
    stravaCapacityFull: isStravaCapacityFull(),
  };

  const pool = options.pool !== undefined ? options.pool : getDbPool();
  if (!pool) {
    return envFallback;
  }

  try {
    const res = await pool.query<{ value_json: unknown; updated_at: Date | string }>(
      `SELECT value_json, updated_at FROM public.app_settings WHERE key = $1 LIMIT 1`,
      [RUNTIME_FLAGS_KEY]
    );
    const row = res.rows[0];
    if (!row) {
      cachedSettings = { value: envFallback, expiresAtMs: now + CACHE_TTL_MS };
      return envFallback;
    }

    const updatedAt =
      row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : typeof row.updated_at === 'string'
          ? row.updated_at
          : null;
    const parsed = parseRuntimeAppSettings(row.value_json, updatedAt);
    // Env STRAVA_CAPACITY_FULL=true acts as an explicit override if set
    const merged: RuntimeAppSettings = {
      ...parsed,
      stravaCapacityFull: parsed.stravaCapacityFull || isStravaCapacityFull(),
    };
    cachedSettings = { value: merged, expiresAtMs: now + CACHE_TTL_MS };
    return merged;
  } catch {
    // Graceful fallback if table 003_app_settings.sql hasn't been migrated yet or DB is briefly unavailable
    return envFallback;
  }
}

export async function saveRuntimeAppSettings(
  input: Omit<RuntimeAppSettings, 'updatedAt'>,
  poolOverride?: Pool | null
): Promise<{ ok: true; settings: RuntimeAppSettings } | { ok: false; message: string }> {
  const pool = poolOverride !== undefined ? poolOverride : getDbPool();
  if (!pool) {
    return { ok: false, message: 'Database is not configured (DATABASE_URL missing).' };
  }

  const clean = parseRuntimeAppSettings(input, null);
  const payload = {
    stravaCapacityFull: clean.stravaCapacityFull,
    stravaNoticeId: clean.stravaNoticeId,
    stravaNoticeEn: clean.stravaNoticeEn,
    announcementEnabled: clean.announcementEnabled,
    announcementId: clean.announcementId,
    announcementEn: clean.announcementEn,
  };

  try {
    const res = await pool.query<{ value_json: unknown; updated_at: Date | string }>(
      `INSERT INTO public.app_settings (key, value_json, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (key)
       DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()
       RETURNING value_json, updated_at`,
      [RUNTIME_FLAGS_KEY, JSON.stringify(payload)]
    );
    const row = res.rows[0];
    const updatedAt =
      row?.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : typeof row?.updated_at === 'string'
          ? row.updated_at
          : new Date().toISOString();
    const saved = parseRuntimeAppSettings(row?.value_json ?? payload, updatedAt);
    invalidateRuntimeSettingsCache();
    return { ok: true, settings: saved };
  } catch (err) {
    const msg = err instanceof Error && err.message.includes('app_settings')
      ? 'Table public.app_settings not found. Run db/migrations/003_app_settings.sql first.'
      : 'Failed to save runtime settings to database.';
    return { ok: false, message: msg };
  }
}
