import type { GuideRoutePoint, ImportedGpxRoute } from '@/engines/gpx-importer';
import { toGuideRoute } from '@/lib/route-builder-codec';

export interface ShortRouteCreateResult {
  code: string;
  shortUrl: string;
  deduplicated: boolean;
  storedBytes?: number;
}

const REQUEST_TIMEOUT_MS = 5000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = REQUEST_TIMEOUT_MS
): Promise<Response> {
  if (typeof AbortController === 'undefined') {
    return fetch(url, init);
  }
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(tid);
  }
}

export function extractShortRouteCodeFromSearch(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    const code = params.get('r')?.trim() || '';
    return /^[a-zA-Z0-9]{4,12}$/.test(code) ? code : null;
  } catch {
    return null;
  }
}

export async function createShortRouteLink(
  name: string,
  points: ReadonlyArray<GuideRoutePoint>,
  originUrl: string
): Promise<ShortRouteCreateResult | null> {
  if (points.length < 2) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;

  try {
    const res = await fetchWithTimeout('/api/routes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: name.trim(),
        // Send compact [lat, lng] tuples rounded to 5 decimals to minimize request payload too
        points: points.map((p) => [
          Math.round(p.lat * 1e5) / 1e5,
          Math.round(p.lng * 1e5) / 1e5,
        ]),
      }),
    });
    if (!res.ok) return null;

    const data = (await res.json()) as {
      ok?: boolean;
      code?: string;
      shortPath?: string;
      deduplicated?: boolean;
      storedBytes?: number;
    };
    if (!data?.ok || !data.code || !data.shortPath) return null;

    const origin = new URL(originUrl).origin;
    return {
      code: data.code,
      shortUrl: `${origin}${data.shortPath}`,
      deduplicated: Boolean(data.deduplicated),
      storedBytes: typeof data.storedBytes === 'number' ? data.storedBytes : undefined,
    };
  } catch {
    return null;
  }
}

export async function fetchShortRoute(code: string): Promise<ImportedGpxRoute | null> {
  if (!/^[a-zA-Z0-9]{4,12}$/.test(code)) return null;
  try {
    const res = await fetchWithTimeout(`/api/routes/${encodeURIComponent(code)}`, {
      method: 'GET',
      cache: 'no-store',
    });
    if (!res.ok) return null;

    const data = (await res.json()) as {
      ok?: boolean;
      route?: {
        name?: string;
        points?: Array<{ lat: number; lng: number }>;
      };
    };
    if (!data?.ok || !data.route || !Array.isArray(data.route.points) || data.route.points.length < 2) {
      return null;
    }

    return toGuideRoute(data.route.name || 'Shared Route', data.route.points);
  } catch {
    return null;
  }
}
