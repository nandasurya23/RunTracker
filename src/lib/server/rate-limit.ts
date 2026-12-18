/**
 * Lightweight in-memory sliding-window rate limiter per client key (IP).
 * Suitable for abuse protection on public route creation endpoints without extra infrastructure.
 */

interface Bucket {
  timestamps: number[];
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

export class SlidingWindowRateLimiter {
  private buckets = new Map<string, Bucket>();
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly maxKeys: number;

  constructor(maxRequests = 20, windowMs = 60_000, maxKeys = 5_000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.maxKeys = maxKeys;
  }

  check(key: string, nowMs: number = Date.now()): RateLimitResult {
    const cutoff = nowMs - this.windowMs;
    let bucket = this.buckets.get(key);

    if (!bucket) {
      if (this.buckets.size >= this.maxKeys) {
        this.#prune(cutoff);
      }
      bucket = { timestamps: [] };
      this.buckets.set(key, bucket);
    }

    // Drop expired entries
    while (bucket.timestamps.length > 0 && bucket.timestamps[0] <= cutoff) {
      bucket.timestamps.shift();
    }

    if (bucket.timestamps.length >= this.maxRequests) {
      const oldestMs = bucket.timestamps[0] ?? nowMs;
      const retryAfterSec = Math.max(1, Math.ceil((oldestMs + this.windowMs - nowMs) / 1000));
      return { allowed: false, remaining: 0, retryAfterSec };
    }

    bucket.timestamps.push(nowMs);
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - bucket.timestamps.length),
      retryAfterSec: 0,
    };
  }

  #prune(cutoff: number): void {
    for (const [k, b] of this.buckets.entries()) {
      while (b.timestamps.length > 0 && b.timestamps[0] <= cutoff) {
        b.timestamps.shift();
      }
      if (b.timestamps.length === 0) {
        this.buckets.delete(k);
      }
    }
    // If still full, evict oldest inserted keys
    if (this.buckets.size >= this.maxKeys) {
      const excess = this.buckets.size - Math.floor(this.maxKeys * 0.8);
      let removed = 0;
      for (const k of this.buckets.keys()) {
        this.buckets.delete(k);
        removed += 1;
        if (removed >= excess) break;
      }
    }
  }
}

export const routeCreateRateLimiter = new SlidingWindowRateLimiter(15, 60_000);
export const routeReadRateLimiter = new SlidingWindowRateLimiter(60, 60_000);
export const routeNearbyRateLimiter = new SlidingWindowRateLimiter(30, 60_000);
export const routeViewCooldownLimiter = new SlidingWindowRateLimiter(1, 5 * 60_000, 10_000);

export const stravaAuthRateLimiter = new SlidingWindowRateLimiter(10, 60_000);
export const stravaUploadRateLimiter = new SlidingWindowRateLimiter(10, 60_000);
export const stravaStatusRateLimiter = new SlidingWindowRateLimiter(30, 60_000);
export const stravaDisconnectRateLimiter = new SlidingWindowRateLimiter(10, 60_000);

export const adminLoginRateLimiter = new SlidingWindowRateLimiter(5, 15 * 60_000);
export const adminApiRateLimiter = new SlidingWindowRateLimiter(60, 60_000);

export { extractTrustedClientIp as extractClientIp } from './request-security';
