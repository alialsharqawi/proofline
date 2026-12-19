import { getEnv } from '@/lib/env';

type WindowEntry = {
  count: number;
  resetAt: number;
};

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
};

export type DailyBudgetResult = {
  allowed: boolean;
  used: number;
  limit: number;
};

const MAX_STORE_KEYS = 5_000;

export class InMemoryRateLimiter {
  private readonly windows = new Map<string, WindowEntry>();
  private dailyDateKey = '';
  private dailyCount = 0;

  check(
    ip: string,
    route: string,
    limit: number,
    windowMs: number,
    now = Date.now(),
    disabled = false,
  ): RateLimitResult {
    if (disabled) {
      return {
        allowed: true,
        remaining: limit,
        resetAt: now + windowMs,
        retryAfterSeconds: 0,
      };
    }

    if (this.windows.size > MAX_STORE_KEYS) {
      this.sweep(now);
    }

    const key = `${ip}:${route}`;
    const existing = this.windows.get(key);

    if (!existing || existing.resetAt <= now) {
      const resetAt = now + windowMs;
      this.windows.set(key, { count: 1, resetAt });
      return {
        allowed: true,
        remaining: Math.max(0, limit - 1),
        resetAt,
        retryAfterSeconds: 0,
      };
    }

    if (existing.count >= limit) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((existing.resetAt - now) / 1000),
      );
      return {
        allowed: false,
        remaining: 0,
        resetAt: existing.resetAt,
        retryAfterSeconds,
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, limit - existing.count),
      resetAt: existing.resetAt,
      retryAfterSeconds: 0,
    };
  }

  consumeDailyLlmBudget(
    calls = 1,
    limit = getEnv().dailyLlmCallBudget,
    now = Date.now(),
  ): DailyBudgetResult {
    const todayKey = new Date(now).toISOString().slice(0, 10);
    if (this.dailyDateKey !== todayKey) {
      this.dailyDateKey = todayKey;
      this.dailyCount = 0;
    }

    if (this.dailyCount + calls > limit) {
      return {
        allowed: false,
        used: this.dailyCount,
        limit,
      };
    }

    this.dailyCount += calls;
    return {
      allowed: true,
      used: this.dailyCount,
      limit,
    };
  }

  sweep(now = Date.now()): void {
    for (const [key, entry] of this.windows) {
      if (entry.resetAt <= now) {
        this.windows.delete(key);
      }
    }

    if (this.windows.size > MAX_STORE_KEYS) {
      const overflow = this.windows.size - MAX_STORE_KEYS;
      let removed = 0;
      for (const key of this.windows.keys()) {
        this.windows.delete(key);
        removed += 1;
        if (removed >= overflow) break;
      }
    }
  }

  get size(): number {
    return this.windows.size;
  }

  reset(): void {
    this.windows.clear();
    this.dailyDateKey = '';
    this.dailyCount = 0;
  }
}

export const rateLimiter = new InMemoryRateLimiter();

export function extractClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first && first.length > 0) {
      return first;
    }
  }
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) {
    return realIp;
  }
  return '127.0.0.1';
}

export function checkRouteRateLimit(
  request: Request,
  route: string,
  limit: number,
  windowMs: number,
): RateLimitResult {
  const env = getEnv();
  const ip = extractClientIp(request);
  return rateLimiter.check(ip, route, limit, windowMs, Date.now(), env.rateLimitDisabled);
}
