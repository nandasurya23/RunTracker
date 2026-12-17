import { NextRequest, NextResponse } from 'next/server';

export interface SameOriginCheckResult {
  ok: true;
}

export interface SameOriginCheckFailure {
  ok: false;
  response: NextResponse;
}

/**
 * Defense-in-depth CSRF / cross-origin guard for state-mutating POST endpoints.
 * Verifies Sec-Fetch-Site and Origin/Referer against the request host.
 */
export function assertSameOrigin(
  request: NextRequest,
  options: { requireJsonContentType?: boolean } = {}
): SameOriginCheckResult | SameOriginCheckFailure {
  const secFetchSite = request.headers.get('sec-fetch-site')?.trim().toLowerCase();
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, code: 'FORBIDDEN_ORIGIN', message: 'Cross-origin requests are not allowed.' },
        { status: 403 }
      ),
    };
  }

  const host = (
    request.headers.get('x-forwarded-host') ||
    request.headers.get('host') ||
    ''
  )
    .split(',')[0]
    .trim()
    .toLowerCase();

  const origin = request.headers.get('origin')?.trim();
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (!host || originHost !== host) {
        return {
          ok: false,
          response: NextResponse.json(
            { ok: false, code: 'FORBIDDEN_ORIGIN', message: 'Origin mismatch.' },
            { status: 403 }
          ),
        };
      }
    } catch {
      return {
        ok: false,
        response: NextResponse.json(
          { ok: false, code: 'FORBIDDEN_ORIGIN', message: 'Invalid Origin header.' },
          { status: 403 }
        ),
      };
    }
  } else {
    // When Origin is absent, fall back to Referer if present
    const referer = request.headers.get('referer')?.trim();
    if (referer) {
      try {
        const refHost = new URL(referer).host.toLowerCase();
        if (!host || refHost !== host) {
          return {
            ok: false,
            response: NextResponse.json(
              { ok: false, code: 'FORBIDDEN_ORIGIN', message: 'Referer mismatch.' },
              { status: 403 }
            ),
          };
        }
      } catch {
        return {
          ok: false,
          response: NextResponse.json(
            { ok: false, code: 'FORBIDDEN_ORIGIN', message: 'Invalid Referer header.' },
            { status: 403 }
          ),
        };
      }
    }
  }

  if (options.requireJsonContentType) {
    const contentType = request.headers.get('content-type')?.toLowerCase() || '';
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            ok: false,
            code: 'UNSUPPORTED_MEDIA_TYPE',
            message: 'Content-Type must be application/json.',
          },
          { status: 415 }
        ),
      };
    }
  }

  return { ok: true };
}

/**
 * Reads and parses a JSON request body while strictly bounding raw byte length
 * BEFORE JSON.parse() to prevent memory exhaustion / OOM attacks.
 */
export async function readBoundedJsonBody(
  request: NextRequest,
  maxBytes: number
): Promise<{ ok: true; data: unknown } | { ok: false; response: NextResponse }> {
  const contentLength = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, code: 'PAYLOAD_TOO_LARGE', message: 'Request payload is too large.' },
        { status: 413 }
      ),
    };
  }

  try {
    const rawText = await request.text();
    if (Buffer.byteLength(rawText, 'utf8') > maxBytes) {
      return {
        ok: false,
        response: NextResponse.json(
          { ok: false, code: 'PAYLOAD_TOO_LARGE', message: 'Request payload is too large.' },
          { status: 413 }
        ),
      };
    }
    const data: unknown = JSON.parse(rawText);
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, code: 'INVALID_PAYLOAD', message: 'Malformed JSON body.' },
        { status: 400 }
      ),
    };
  }
}

/**
 * Extracts client IP preferring trusted platform/proxy headers (Vercel, Cloudflare, Nginx)
 * before falling back to X-Forwarded-For to reduce IP spoofing against rate limiters.
 */
export function extractTrustedClientIp(headers: Headers): string {
  const vercelIp = headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim();
  if (vercelIp) return vercelIp.slice(0, 64);

  const cfIp = headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp.slice(0, 64);

  const realIp = headers.get('x-real-ip')?.trim();
  if (realIp) return realIp.slice(0, 64);

  const forwarded = headers.get('x-forwarded-for');
  if (forwarded) {
    const parts = forwarded
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    const chosen = parts[0];
    if (chosen) return chosen.slice(0, 64);
  }

  return 'unknown';
}

export function stripControlChars(input: string): string {
  return input.replace(/[\x00-\x1F\x7F]/g, '').replace(/\s+/g, ' ').trim();
}
