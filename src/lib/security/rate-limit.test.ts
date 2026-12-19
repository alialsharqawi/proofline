import { describe, expect, it } from 'vitest';
import {
  extractClientIp,
  InMemoryRateLimiter,
} from '@/lib/security/rate-limit';

describe('InMemoryRateLimiter', () => {
  it('enforces per-IP route limits and resets when the window expires', () => {
    const limiter = new InMemoryRateLimiter();
    const start = 1_700_000_000_000;

    expect(limiter.check('1.2.3.4', 'parse', 2, 10_000, start).allowed).toBe(
      true,
    );
    expect(
      limiter.check('1.2.3.4', 'parse', 2, 10_000, start + 1_000).allowed,
    ).toBe(true);

    const blocked = limiter.check('1.2.3.4', 'parse', 2, 10_000, start + 2_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(8);

    // Different IP is unaffected.
    expect(
      limiter.check('5.6.7.8', 'parse', 2, 10_000, start + 2_000).allowed,
    ).toBe(true);

    // After window expiry, original IP is allowed again.
    expect(
      limiter.check('1.2.3.4', 'parse', 2, 10_000, start + 10_001).allowed,
    ).toBe(true);
  });

  it('sweeps expired keys when map exceeds 5000 entries', () => {
    const limiter = new InMemoryRateLimiter();
    const t0 = 1_700_000_000_000;

    for (let i = 0; i < 5_005; i += 1) {
      limiter.check(`10.0.${Math.floor(i / 256)}.${i % 256}`, 'parse', 10, 1_000, t0);
    }
    expect(limiter.size).toBeGreaterThan(5_000);

    // Trigger check after window expiry -> sweep clears expired keys.
    limiter.check('9.9.9.9', 'parse', 10, 1_000, t0 + 2_000);
    expect(limiter.size).toBe(1);
  });

  it('enforces daily LLM call budget and resets on next UTC day', () => {
    const limiter = new InMemoryRateLimiter();
    const day1 = Date.UTC(2026, 11, 19, 12, 0, 0);
    const day2 = Date.UTC(2026, 11, 20, 0, 1, 0);

    expect(limiter.consumeDailyLlmBudget(2, 3, day1)).toEqual({
      allowed: true,
      used: 2,
      limit: 3,
    });
    expect(limiter.consumeDailyLlmBudget(2, 3, day1)).toEqual({
      allowed: false,
      used: 2,
      limit: 3,
    });
    expect(limiter.consumeDailyLlmBudget(2, 3, day2)).toEqual({
      allowed: true,
      used: 2,
      limit: 3,
    });
  });

  it('extracts the first IP from x-forwarded-for', () => {
    const req = new Request('http://localhost/api/parse', {
      headers: { 'x-forwarded-for': '203.0.113.10, 10.0.0.1' },
    });
    expect(extractClientIp(req)).toBe('203.0.113.10');
  });
});
