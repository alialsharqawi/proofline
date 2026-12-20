import { buildLlmCacheKey } from '@/lib/llm/cache';
import { ENTAIL_PROMPT_VERSION } from '@/lib/llm/prompts/entail';
import { SCORE_PROMPT_VERSION } from '@/lib/llm/prompts/score';
import {
  ScoreResponseDataSchema,
  type ApiErrorCode,
  type ParseResult,
  type ScoreResponseData,
  type TraceStage,
} from '@/lib/schemas';
import { sanitizeDocumentText } from '@/lib/security/sanitize';

export const MAX_SESSION_CANDIDATES = 20;
export const DEFAULT_BATCH_CONCURRENCY = 2;
export const DEFAULT_RETRY_DELAYS_MS = [1_000, 3_000] as const;

const CLIENT_SCORE_CACHE_PREFIX = 'proofline-score-cache-v1:';

export type ExistingParsedCandidate = {
  id: string;
  filename: string;
  parse: ParseResult | null;
};

export function findDuplicateMatch(
  existing: ReadonlyArray<ExistingParsedCandidate>,
  candidateParse: ParseResult,
  ignoreCandidateId?: string,
): { id: string; filename: string } | null {
  if (candidateParse.quality.level === 'fail') {
    return null;
  }

  for (const prevRecord of existing) {
    if (prevRecord.id === ignoreCandidateId) continue;
    const prevParse = prevRecord.parse;
    if (!prevParse || prevParse.quality.level === 'fail') continue;

    const prev = prevParse.dedupe;
    const next = candidateParse.dedupe;

    if (prev.emailKey && next.emailKey && prev.emailKey === next.emailKey) {
      return { id: prevRecord.id, filename: prevRecord.filename };
    }
    if (prev.phoneKey && next.phoneKey && prev.phoneKey === next.phoneKey) {
      return { id: prevRecord.id, filename: prevRecord.filename };
    }
    if (
      candidateParse.text.trim().length > 0 &&
      prev.textHash === next.textHash
    ) {
      return { id: prevRecord.id, filename: prevRecord.filename };
    }
  }

  return null;
}

const SCORE_COMBINED_PROMPT_VERSION = `${SCORE_PROMPT_VERSION}+${ENTAIL_PROMPT_VERSION}`;

export function buildClientScoreCacheKey(params: {
  fastModelId: string;
  scorecardHash: string;
  rawText: string;
  parseQuality: 'ok' | 'warn' | 'fail';
  asOf: string | null;
}): string {
  const effectiveText = sanitizeDocumentText(params.rawText).text.slice(
    0,
    30_000,
  );
  const digest = buildLlmCacheKey({
    route: 'score',
    model: params.fastModelId,
    promptVersion: SCORE_COMBINED_PROMPT_VERSION,
    input: {
      scorecardHash: params.scorecardHash,
      text: effectiveText,
      parseQuality: params.parseQuality,
      asOf: params.asOf,
    },
  });
  return `${CLIENT_SCORE_CACHE_PREFIX}${digest}`;
}

export function readClientScoreCache(key: string): ScoreResponseData | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = ScoreResponseDataSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function writeClientScoreCache(
  key: string,
  data: ScoreResponseData,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // Non-fatal if browser storage quota is tight; main store handles user warning.
  }
}

export function clearClientScoreCache(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(CLIENT_SCORE_CACHE_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
    return keysToRemove.length;
  } catch {
    return 0;
  }
}

export function buildClientCacheHitTrace(modelId: string | null): TraceStage {
  return {
    stage: 'score',
    model: modelId,
    latencyMs: 0,
    inputTokens: null,
    outputTokens: null,
    estCostUsd: null,
    cache: 'hit',
    promptVersion: SCORE_COMBINED_PROMPT_VERSION,
  };
}

export type BatchWorkerStepResult<TValue> =
  | {
      ok: true;
      value: TValue;
    }
  | {
      ok: false;
      code: ApiErrorCode | 'network_error';
      message: string;
      retryable: boolean;
      retryAfterSeconds?: number;
    };

export type BatchItemFinalOutcome<TValue> =
  | {
      ok: true;
      value: TValue;
      attempts: number;
    }
  | {
      ok: false;
      code: ApiErrorCode | 'network_error';
      message: string;
      retryable: boolean;
      attempts: number;
    };

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Runs a bounded-concurrency client batch queue (default 2 parallel workers)
 * with per-item retries (1s, 3s, or `Retry-After` on HTTP 429) and early pause
 * on global `budget_exhausted` / `llm_unconfigured` errors.
 */
export async function runConcurrentBatchQueue<TItem, TValue>(params: {
  items: ReadonlyArray<TItem>;
  concurrency?: number;
  retryDelaysMs?: ReadonlyArray<number>;
  sleepFn?: (ms: number) => Promise<void>;
  onAttemptStart?: (item: TItem, attempt: number) => void;
  onItemComplete?: (
    item: TItem,
    outcome: BatchItemFinalOutcome<TValue>,
  ) => void;
  worker: (
    item: TItem,
    attempt: number,
  ) => Promise<BatchWorkerStepResult<TValue>>;
}): Promise<Map<TItem, BatchItemFinalOutcome<TValue>>> {
  const concurrency = Math.max(
    1,
    Math.min(4, params.concurrency ?? DEFAULT_BATCH_CONCURRENCY),
  );
  const retryDelaysMs = params.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  const sleep = params.sleepFn ?? defaultSleep;

  const outcomes = new Map<TItem, BatchItemFinalOutcome<TValue>>();
  let cursor = 0;
  let globalHaltedReason: {
    code: ApiErrorCode;
    message: string;
  } | null = null;

  async function processSingleItem(item: TItem): Promise<void> {
    if (globalHaltedReason) {
      const haltedOutcome: BatchItemFinalOutcome<TValue> = {
        ok: false,
        code: globalHaltedReason.code,
        message: globalHaltedReason.message,
        retryable: false,
        attempts: 0,
      };
      outcomes.set(item, haltedOutcome);
      params.onItemComplete?.(item, haltedOutcome);
      return;
    }

    const maxAttempts = retryDelaysMs.length + 1;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      params.onAttemptStart?.(item, attempt);

      let stepRes: BatchWorkerStepResult<TValue>;
      try {
        stepRes = await params.worker(item, attempt);
      } catch {
        stepRes = {
          ok: false,
          code: 'network_error',
          message: 'Network error while contacting scoring endpoint.',
          retryable: true,
        };
      }

      if (stepRes.ok) {
        const finalOk: BatchItemFinalOutcome<TValue> = {
          ok: true,
          value: stepRes.value,
          attempts: attempt,
        };
        outcomes.set(item, finalOk);
        params.onItemComplete?.(item, finalOk);
        return;
      }

      // Global quota / unconfigured errors pause remaining items rather than retrying endlessly (spec §9).
      if (
        stepRes.code === 'budget_exhausted' ||
        stepRes.code === 'llm_unconfigured'
      ) {
        globalHaltedReason = {
          code: stepRes.code,
          message: stepRes.message,
        };
        const halted: BatchItemFinalOutcome<TValue> = {
          ok: false,
          code: stepRes.code,
          message: stepRes.message,
          retryable: false,
          attempts: attempt,
        };
        outcomes.set(item, halted);
        params.onItemComplete?.(item, halted);
        return;
      }

      const canRetry = stepRes.retryable && attempt < maxAttempts;
      if (!canRetry) {
        const finalErr: BatchItemFinalOutcome<TValue> = {
          ok: false,
          code: stepRes.code,
          message: stepRes.message,
          retryable: stepRes.retryable,
          attempts: attempt,
        };
        outcomes.set(item, finalErr);
        params.onItemComplete?.(item, finalErr);
        return;
      }

      const baseDelayMs = retryDelaysMs[attempt - 1] ?? 3_000;
      const headerDelayMs =
        stepRes.retryAfterSeconds !== undefined
          ? Math.min(60_000, Math.max(1_000, stepRes.retryAfterSeconds * 1_000))
          : 0;
      const waitMs = Math.max(baseDelayMs, headerDelayMs);
      await sleep(waitMs);
    }
  }

  async function runWorkerLoop(): Promise<void> {
    while (cursor < params.items.length) {
      const nextIndex = cursor;
      cursor += 1;
      const item = params.items[nextIndex]!;
      await processSingleItem(item);
    }
  }

  const workerCount = Math.min(concurrency, params.items.length);
  await Promise.all(
    Array.from({ length: workerCount }, () => runWorkerLoop()),
  );

  return outcomes;
}
