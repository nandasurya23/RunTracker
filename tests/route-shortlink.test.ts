import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import {
  SHORT_CODE_REGEX,
  computeGeoBoundingBox,
  decodePointsFromBinary,
  encodePointsToBinary,
  generateShortCode,
  validateCreateSharedRouteInput,
} from '@/lib/server/route-shortlink';
import {
  assertSameOrigin,
  extractTrustedClientIp,
  readBoundedJsonBody,
  stripControlChars,
} from '@/lib/server/request-security';
import { SlidingWindowRateLimiter } from '@/lib/server/rate-limit';
import { extractShortRouteCodeFromSearch } from '@/lib/route-shortlink-client';

describe('route-shortlink binary codec & storage efficiency', () => {
  it('round-trips coordinates within 1e-5 degree precision (~1.1m)', () => {
    const pts = [
      { lat: -6.21848, lng: 106.80256 },
      { lat: -6.21912, lng: 106.80341 },
      { lat: -6.22005, lng: 106.80412 },
      { lat: -6.21848, lng: 106.80256 },
    ];
    const bin = encodePointsToBinary(pts);
    const decoded = decodePointsFromBinary(bin);

    expect(decoded).not.toBeNull();
    expect(decoded).toHaveLength(pts.length);
    for (let i = 0; i < pts.length; i += 1) {
      expect(decoded![i].lat).toBeCloseTo(pts[i].lat, 5);
      expect(decoded![i].lng).toBeCloseTo(pts[i].lng, 5);
    }
  });

  it('keeps a realistic 600-point 10K curved route under 2.5 KB in binary storage', () => {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < 600; i += 1) {
      const angle = (i / 600) * Math.PI * 2;
      // ~1.6 km radius loop (≈ 10 km circumference) with slight road curvature
      const lat = -6.218 + Math.sin(angle) * 0.014 + Math.sin(angle * 7) * 0.0002;
      const lng = 106.802 + Math.cos(angle) * 0.014 + Math.cos(angle * 5) * 0.0002;
      pts.push([lat, lng]);
    }

    const res = validateCreateSharedRouteInput({
      name: 'GBK 10K Morning Loop',
      points: pts,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.pointsBin.length).toBeLessThan(2500);
    expect(res.value.distanceMeters).toBeGreaterThan(9_000);
    expect(res.value.distanceMeters).toBeLessThan(11_000);
    expect(res.value.contentHash).toHaveLength(64);
  });

  it('produces identical content_hash for identical GPX geometry even with different names', () => {
    const pts = [
      { lat: -6.218, lng: 106.802 },
      { lat: -6.219, lng: 106.803 },
      { lat: -6.22, lng: 106.804 },
    ];
    const a = validateCreateSharedRouteInput({ name: 'GBK Loop', points: pts });
    const b = validateCreateSharedRouteInput({ name: 'Lari Pagi Senayan', points: pts, isPublic: true });

    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.value.contentHash).toBe(b.value.contentHash);
    expect(a.value.isPublic).toBe(false);
    expect(b.value.isPublic).toBe(true);
  });

  it('computes accurate geo bounding box for 10 km radius without loading global routes', () => {
    const box = computeGeoBoundingBox(-6.2185, 106.8025, 10);
    expect(box.maxLat - box.minLat).toBeCloseTo(20 / 111.32, 3);
    expect(box.minLat).toBeLessThan(-6.2185);
    expect(box.maxLat).toBeGreaterThan(-6.2185);
    expect(box.minLng).toBeLessThan(106.8025);
    expect(box.maxLng).toBeGreaterThan(106.8025);
  });

  it('rejects invalid payloads and out-of-bounds coordinates', () => {
    expect(validateCreateSharedRouteInput(null).ok).toBe(false);
    expect(validateCreateSharedRouteInput({ name: 'Too short', points: [[0, 0]] }).ok).toBe(false);
    expect(
      validateCreateSharedRouteInput({
        name: 'Bad coord',
        points: [
          [95, 106.8],
          [-6.2, 106.8],
        ],
      }).ok
    ).toBe(false);
  });

  it('generates URL-safe short codes matching SHORT_CODE_REGEX', () => {
    for (let i = 0; i < 20; i += 1) {
      const code = generateShortCode();
      expect(code).toMatch(SHORT_CODE_REGEX);
      expect(code).toHaveLength(7);
    }
  });
});

describe('SlidingWindowRateLimiter & client search parser', () => {
  it('enforces max requests per window and resets after window elapses', () => {
    const limiter = new SlidingWindowRateLimiter(3, 10_000);
    expect(limiter.check('1.2.3.4', 1000).allowed).toBe(true);
    expect(limiter.check('1.2.3.4', 2000).allowed).toBe(true);
    expect(limiter.check('1.2.3.4', 3000).allowed).toBe(true);
    const blocked = limiter.check('1.2.3.4', 4000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);

    // After 10s window passes from first request (1000 + 10000 = 11000)
    expect(limiter.check('1.2.3.4', 11_001).allowed).toBe(true);
  });

  it('extracts valid ?r= short codes and rejects invalid ones', () => {
    expect(extractShortRouteCodeFromSearch('?r=aB3xK9m')).toBe('aB3xK9m');
    expect(extractShortRouteCodeFromSearch('?foo=1&r=Route99')).toBe('Route99');
    expect(extractShortRouteCodeFromSearch('?r=ab')).toBeNull();
    expect(extractShortRouteCodeFromSearch('?r=bad-code!')).toBeNull();
    expect(extractShortRouteCodeFromSearch('?route=GBK&d=abc')).toBeNull();
  });
});

describe('backend request-security & abuse guards', () => {
  it('blocks cross-origin POST requests and missing JSON content-type', () => {
    const crossOriginReq = new NextRequest('https://paceline.app/api/routes', {
      method: 'POST',
      headers: {
        host: 'paceline.app',
        origin: 'https://evil.example',
        'content-type': 'application/json',
      },
    });
    const r1 = assertSameOrigin(crossOriginReq, { requireJsonContentType: true });
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.response.status).toBe(403);

    const crossSiteFetchReq = new NextRequest('https://paceline.app/api/routes', {
      method: 'POST',
      headers: {
        host: 'paceline.app',
        'sec-fetch-site': 'cross-site',
        'content-type': 'application/json',
      },
    });
    const r2 = assertSameOrigin(crossSiteFetchReq, { requireJsonContentType: true });
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.response.status).toBe(403);

    const wrongMimeReq = new NextRequest('https://paceline.app/api/routes', {
      method: 'POST',
      headers: {
        host: 'paceline.app',
        origin: 'https://paceline.app',
        'content-type': 'text/plain',
      },
    });
    const r3 = assertSameOrigin(wrongMimeReq, { requireJsonContentType: true });
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.response.status).toBe(415);

    const validReq = new NextRequest('https://paceline.app/api/routes', {
      method: 'POST',
      headers: {
        host: 'paceline.app',
        origin: 'https://paceline.app',
        'sec-fetch-site': 'same-origin',
        'content-type': 'application/json',
      },
    });
    expect(assertSameOrigin(validReq, { requireJsonContentType: true }).ok).toBe(true);
  });

  it('rejects oversized request bodies before JSON.parse', async () => {
    const bigBody = JSON.stringify({ data: 'x'.repeat(2000) });
    const req = new NextRequest('https://paceline.app/api/routes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: bigBody,
    });
    const res = await readBoundedJsonBody(req, 512);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.response.status).toBe(413);
  });

  it('prefers trusted platform IP headers over spoofable x-forwarded-for', () => {
    const h = new Headers({
      'x-forwarded-for': '9.9.9.9, 8.8.8.8',
      'x-vercel-forwarded-for': '1.2.3.4',
    });
    expect(extractTrustedClientIp(h)).toBe('1.2.3.4');
  });

  it('rejects degenerate routes shorter than 10 meters and strips control chars from name', () => {
    const tiny = validateCreateSharedRouteInput({
      name: 'Spam\x00\x07Route',
      points: [
        [-6.218, 106.802],
        [-6.218, 106.802],
      ],
    });
    expect(tiny.ok).toBe(false);
    expect(stripControlChars('GBK\x00\n\tLoop\x1F')).toBe('GBKLoop');
  });
});
