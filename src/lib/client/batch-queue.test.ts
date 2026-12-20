import { describe, expect, it, vi } from 'vitest';
import {
  clearClientScoreCache,
  findDuplicateMatch,
  runConcurrentBatchQueue,
} from '@/lib/client/batch-queue';
import type { ParseResult } from '@/lib/schemas';

function makeParse(overrides: Partial<ParseResult> = {}): ParseResult {
  return {
    text: 'Nadia Haddad — Built production TypeScript and LLM automations across 18 clients.'.repeat(
      6,
    ),
    truncated: false,
    pages: 1,
    kind: 'pdf',
    quality: { level: 'ok', flags: [] },
    sanitizer: { removedChars: 0, directiveHits: 0 },
    dedupe: {
      emailKey: 'nadia@example.com',
      phoneKey: '4155550142',
      textHash: 'hash_nadia_01',
    },
    ...overrides,
  };
}

describe('client batch queue & dedup (T3)', () => {
  it('detects duplicates by emailKey, phoneKey, or non-empty textHash before scoring', () => {
    const existing = [
      {
        id: 'cand_1',
        filename: '01-strong-builder.pdf',
        parse: makeParse(),
      },
    ];

    const sameEmailDiffHash = makeParse({
      dedupe: {
        emailKey: 'nadia@example.com',
        phoneKey: null,
        textHash: 'different_hash',
      },
    });

    expect(findDuplicateMatch(existing, sameEmailDiffHash)).toEqual({
      id: 'cand_1',
      filename: '01-strong-builder.pdf',
    });

    const distinct = makeParse({
      dedupe: {
        emailKey: 'devon@example.com',
        phoneKey: '3125550188',
        textHash: 'hash_devon_02',
      },
    });
    expect(findDuplicateMatch(existing, distinct)).toBeNull();
  });

  it('caps active concurrency at 2 workers, honors Retry-After on 429, and isolates single-item failures without aborting the batch', async () => {
    let inFlight = 0;
    let maxObservedInFlight = 0;
    const sleepCalls: number[] = [];

    const mockSleep = vi.fn(async (ms: number) => {
      sleepCalls.push(ms);
    });

    const attemptsById = new Map<string, number>();

    const outcomes = await runConcurrentBatchQueue({
      items: ['a', 'b', 'c', 'd'],
      concurrency: 2,
      retryDelaysMs: [1000, 3000],
      sleepFn: mockSleep,
      worker: async (item) => {
        inFlight += 1;
        maxObservedInFlight = Math.max(maxObservedInFlight, inFlight);
        const attempt = (attemptsById.get(item) ?? 0) + 1;
        attemptsById.set(item, attempt);

        await Promise.resolve();

        try {
          // Item 'b' returns 429 with Retry-After=6 on attempt 1, then succeeds on attempt 2
          if (item === 'b' && attempt === 1) {
            return {
              ok: false as const,
              code: 'rate_limited' as const,
              message: '429 rate limit',
              retryable: true,
              retryAfterSeconds: 6,
            };
          }
          // Item 'c' fails all 3 attempts with retryable upstream_error -> must NOT abort 'd'!
          if (item === 'c') {
            return {
              ok: false as const,
              code: 'upstream_error' as const,
              message: '503 upstream failure',
              retryable: true,
            };
          }
          return {
            ok: true as const,
            value: `scored:${item}`,
          };
        } finally {
          inFlight -= 1;
        }
      },
    });

    expect(maxObservedInFlight).toBeLessThanOrEqual(2);
    expect(outcomes.get('a')).toEqual({
      ok: true,
      value: 'scored:a',
      attempts: 1,
    });
    expect(outcomes.get('b')).toEqual({
      ok: true,
      value: 'scored:b',
      attempts: 2,
    });
    expect(outcomes.get('c')?.ok).toBe(false);
    expect(outcomes.get('c')?.attempts).toBe(3);
    expect(outcomes.get('d')).toEqual({
      ok: true,
      value: 'scored:d',
      attempts: 1,
    });

    // Item 'b' honored Retry-After=6s (6000ms > 1000ms base delay); Item 'c' used 1000ms and 3000ms
    expect(sleepCalls).toContain(6000);
    expect(sleepCalls).toContain(1000);
    expect(sleepCalls).toContain(3000);
  });

  it('removes only proofline-score-cache-v1:* keys via clearClientScoreCache', () => {
    const backing = new Map<string, string>([
      ['proofline-score-cache-v1:abc', '{"ok":true}'],
      ['proofline-score-cache-v1:def', '{"ok":true}'],
      ['other-app-key', 'keep-me'],
    ]);
    const fakeStorage = {
      get length() {
        return backing.size;
      },
      key: (i: number) => Array.from(backing.keys())[i] ?? null,
      removeItem: (k: string) => {
        backing.delete(k);
      },
    };
    vi.stubGlobal('window', { localStorage: fakeStorage });
    try {
      const removed = clearClientScoreCache();
      expect(removed).toBe(2);
      expect(Array.from(backing.keys())).toEqual(['other-app-key']);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
