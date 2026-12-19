import { normalizePosting } from '@/lib/engine/posting';
import { getEnv, type AppEnv } from '@/lib/env';
import { buildLlmCacheKey, LruCache } from '@/lib/llm/cache';
import {
  buildPostingUserPrompt,
  POSTING_PROMPT_VERSION,
  POSTING_SYSTEM_INSTRUCTIONS,
} from '@/lib/llm/prompts/posting';
import { generateStructuredObject } from '@/lib/llm/structured';
import {
  PostingLLMOutputSchema,
  type ApiErrorCode,
  type Posting,
  type PostingRequest,
  type TraceStage,
} from '@/lib/schemas';

const POSTING_WALL_TIME_MS = 52_000;

type CachedPosting = {
  data: Posting;
  model: string;
  fallbackReason?: string;
};

const postingCache = new LruCache<CachedPosting>(500);

export function resetPostingCache(): void {
  postingCache.clear();
}

export type PostingPipelineResult =
  | { ok: true; data: Posting; trace: TraceStage[] }
  | {
      ok: false;
      code: ApiErrorCode;
      message: string;
      status: number;
      retryable: boolean;
      retryAfterSeconds?: number;
    };

export async function runPostingPipeline(params: {
  input: PostingRequest;
  env?: AppEnv;
}): Promise<PostingPipelineResult> {
  const { jd, scorecard, region, diagnostics, currentPosting, intakeConflicts } =
    params.input;
  const env = params.env ?? getEnv();
  const isRewrite = diagnostics !== null && diagnostics.poolSize > 0;

  // Include mode, diagnostics fingerprint, currentPosting fingerprint, and intakeConflicts
  // so Diagnose & Rewrite can never collide with a stale baseline cache entry.
  const cacheKey = buildLlmCacheKey({
    route: 'posting',
    model: env.strongModel,
    promptVersion: POSTING_PROMPT_VERSION,
    input: {
      scorecardHash: scorecard.hash,
      region,
      mode: isRewrite ? 'rewrite' : 'baseline',
      jd,
      diagnostics: diagnostics ?? null,
      currentPosting: currentPosting ?? null,
      intakeConflicts: intakeConflicts ?? null,
    },
  });

  const cached = postingCache.get(cacheKey);
  if (cached) {
    const trace: TraceStage = {
      stage: 'posting',
      model: cached.model,
      latencyMs: 0,
      inputTokens: null,
      outputTokens: null,
      estCostUsd: null,
      cache: 'hit',
      promptVersion: POSTING_PROMPT_VERSION,
      ...(cached.fallbackReason ? { fallbackReason: cached.fallbackReason } : {}),
    };
    return { ok: true, data: cached.data, trace: [trace] };
  }

  const deadlineAtMs = performance.now() + POSTING_WALL_TIME_MS;
  const basePrompt = buildPostingUserPrompt({
    jd,
    scorecard,
    region,
    diagnostics,
    currentPosting,
    intakeConflicts,
  });

  const firstAttempt = await generateStructuredObject({
    tier: 'strong',
    stage: 'posting',
    schema: PostingLLMOutputSchema,
    schemaName: 'job_posting_studio_output',
    instructions: POSTING_SYSTEM_INSTRUCTIONS,
    prompt: basePrompt,
    promptVersion: POSTING_PROMPT_VERSION,
    deadlineAtMs,
    env,
  });

  if (!firstAttempt.ok) {
    return firstAttempt;
  }

  let normalized = normalizePosting(firstAttempt.output, {
    scorecard,
    region,
    diagnostics,
  });
  const traces: TraceStage[] = [firstAttempt.trace];
  let modelUsed = firstAttempt.modelUsed;
  let fallbackReason = firstAttempt.fallbackReason;

  // In rewrite mode (diagnostics !== null && poolSize > 0), enforce >= 1 validated changelog item.
  // Retry once with explicit valid keys before returning schema_invalid (502, retryable: true).
  if (isRewrite && normalized.changelog.length === 0) {
    const validKeys = Object.keys(diagnostics.metrics);
    const retryPrompt = buildPostingUserPrompt({
      jd,
      scorecard,
      region,
      diagnostics,
      currentPosting,
      intakeConflicts,
      retryValidKeys: validKeys,
    });

    const retryAttempt = await generateStructuredObject({
      tier: 'strong',
      stage: 'posting',
      schema: PostingLLMOutputSchema,
      schemaName: 'job_posting_studio_output',
      instructions: POSTING_SYSTEM_INSTRUCTIONS,
      prompt: `${retryPrompt}\n\nCORRECTION: Your previous changelog did not contain any valid diagnosticKey from metrics. Return at least 1 changelog item using an exact key from: ${validKeys.join(', ')}.`,
      promptVersion: POSTING_PROMPT_VERSION,
      deadlineAtMs,
      env,
    });

    if (!retryAttempt.ok) {
      return retryAttempt;
    }

    traces.push(retryAttempt.trace);
    modelUsed = retryAttempt.modelUsed;
    fallbackReason = retryAttempt.fallbackReason;
    normalized = normalizePosting(retryAttempt.output, {
      scorecard,
      region,
      diagnostics,
    });

    if (normalized.changelog.length === 0) {
      return {
        ok: false,
        code: 'schema_invalid',
        message:
          'Rewrite did not produce any validated diagnostic changelog entries. Please retry.',
        status: 502,
        retryable: true,
      };
    }
  }

  postingCache.set(cacheKey, {
    data: normalized,
    model: modelUsed,
    ...(fallbackReason ? { fallbackReason } : {}),
  });

  return { ok: true, data: normalized, trace: traces };
}
