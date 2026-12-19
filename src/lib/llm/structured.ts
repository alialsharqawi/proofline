import {
  APICallError,
  generateText,
  NoObjectGeneratedError,
  Output,
  RetryError,
} from 'ai';
import type { z } from 'zod';
import { getEnv, type AppEnv } from '@/lib/env';
import {
  getMinimalThinkingProviderOptions,
  getModels,
  LlmUnconfiguredError,
  type ResolvedModels,
} from '@/lib/llm/models';
import type { ApiErrorCode, TraceStage } from '@/lib/schemas';
import { rateLimiter } from '@/lib/security/rate-limit';

export type ModelTier = 'fast' | 'strong';

export type StructuredCallParams<TSchema extends z.ZodType> = {
  tier: ModelTier;
  stage: TraceStage['stage'];
  schema: TSchema;
  schemaName: string;
  instructions: string;
  prompt: string;
  promptVersion: string;
  /**
   * Default false so Intake, Scorecard, Posting, and Entailment preserve default
   * model reasoning on `LLM_STRONG_MODEL`. Set true only for lightweight tasks.
   */
  useMinimalThinking?: boolean;
  /** Primary timeout in ms (default 32s for strong w/ fallback, 42s for fast). */
  timeoutMs?: number;
  /** Fallback timeout in ms when strong falls back to fast (default 18s). */
  fallbackTimeoutMs?: number;
  /** Shared wall-clock deadline (performance.now() timestamp) across multi-pass routes. */
  deadlineAtMs?: number;
  /** Default route wall-clock cap when deadlineAtMs is omitted (default 52s < Vercel 60s). */
  maxWallTimeMs?: number;
  /** Explicit SDK maxRetries override for the primary attempt. */
  maxRetries?: number;
  /** Dependency-injection hooks for unit testing. */
  env?: AppEnv;
  modelsOverride?: ResolvedModels;
  generateTextFn?: typeof generateText;
  skipDailyBudget?: boolean;
};

export type StructuredCallSuccess<T> = {
  ok: true;
  output: T;
  modelUsed: string;
  fallbackReason?: string;
  trace: TraceStage;
};

export type StructuredCallFailure = {
  ok: false;
  code: ApiErrorCode;
  message: string;
  status: number;
  retryable: boolean;
  retryAfterSeconds?: number;
};

export type StructuredCallResult<T> =
  | StructuredCallSuccess<T>
  | StructuredCallFailure;

type ClassifiedLlmError = {
  code: ApiErrorCode;
  status: number;
  retryable: boolean;
  transientForFallback: boolean;
  reason: string;
  message: string;
  retryAfterSeconds?: number;
};

const DEFAULT_MAX_WALL_TIME_MS = 52_000;
const MIN_ATTEMPT_BUDGET_MS = 1_500;

function parseRetryAfterHeader(
  headers: Record<string, string> | undefined,
): number | undefined {
  if (!headers) return undefined;
  const raw =
    headers['retry-after'] ??
    headers['Retry-After'] ??
    Object.entries(headers).find(
      ([k]) => k.toLowerCase() === 'retry-after',
    )?.[1];
  if (!raw) return undefined;
  const seconds = Number.parseInt(raw.trim(), 10);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(120, Math.max(1, seconds));
  }
  return undefined;
}

function unwrapError(err: unknown): unknown {
  if (RetryError.isInstance(err) && err.lastError !== undefined) {
    return unwrapError(err.lastError);
  }
  return err;
}

function isTimeoutOrAbortError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === 'TimeoutError' || err.name === 'AbortError') return true;
  if (err.cause instanceof Error) {
    return (
      err.cause.name === 'TimeoutError' || err.cause.name === 'AbortError'
    );
  }
  return false;
}

export function classifyLlmError(rawErr: unknown): ClassifiedLlmError {
  const err = unwrapError(rawErr);

  if (err instanceof LlmUnconfiguredError) {
    return {
      code: 'llm_unconfigured',
      status: 503,
      retryable: false,
      transientForFallback: false,
      reason: 'llm_unconfigured',
      message: err.message,
    };
  }

  if (NoObjectGeneratedError.isInstance(err)) {
    return {
      code: 'schema_invalid',
      status: 502,
      retryable: true,
      transientForFallback: false,
      reason: 'schema_invalid',
      message: 'The model returned output that did not match the expected structure. Please retry.',
    };
  }

  if (isTimeoutOrAbortError(err)) {
    return {
      code: 'upstream_timeout',
      status: 504,
      retryable: true,
      transientForFallback: true,
      reason: 'upstream_timeout',
      message: 'The AI model timed out while generating a response. Please retry.',
    };
  }

  if (APICallError.isInstance(err)) {
    const status = err.statusCode ?? null;
    if (status === 503) {
      return {
        code: 'upstream_error',
        status: 502,
        retryable: true,
        transientForFallback: true,
        reason: 'http_503_high_demand',
        message: 'Google AI Studio reported temporary high demand (HTTP 503). Please retry.',
      };
    }
    if (status === 429) {
      const retryAfterSeconds = parseRetryAfterHeader(err.responseHeaders);
      return {
        code: 'rate_limited',
        status: 429,
        retryable: true,
        transientForFallback: true,
        reason: 'http_429_rate_limit',
        message: 'Google AI Studio rate or quota limit reached (HTTP 429). Please wait and retry.',
        ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
      };
    }
    if (status === 401 || status === 403) {
      return {
        code: 'upstream_error',
        status: 502,
        retryable: false,
        transientForFallback: false,
        reason: `http_${status}_auth_rejected`,
        message: 'Google AI Studio rejected the configured API key.',
      };
    }
    if (status === 404) {
      return {
        code: 'upstream_error',
        status: 502,
        retryable: false,
        transientForFallback: false,
        reason: 'http_404_model_unavailable',
        message: 'The configured Gemini model ID was not found on Google AI Studio.',
      };
    }
    return {
      code: 'upstream_error',
      status: 502,
      retryable: status !== 400,
      transientForFallback: false,
      reason: status ? `http_${status}` : 'api_call_error',
      message: 'Google AI Studio returned an upstream error. Please retry.',
    };
  }

  return {
    code: 'upstream_error',
    status: 502,
    retryable: true,
    transientForFallback: false,
    reason: 'upstream_network_error',
    message: 'Unexpected upstream error while contacting Google AI Studio. Please retry.',
  };
}

function estimateCostUsd(
  _modelId: string,
  _inputTokens: number | null,
  _outputTokens: number | null,
): number | null {
  // Return null ("tokens only") until stable published per-token rates are locked.
  return null;
}

class WallClockExhaustedError extends Error {
  constructor() {
    super('Route wall-clock deadline exhausted.');
    this.name = 'TimeoutError';
  }
}

async function runSingleTierAttempt<TSchema extends z.ZodType>(params: {
  model: ResolvedModels['fast'];
  modelId: string;
  schema: TSchema;
  schemaName: string;
  instructions: string;
  prompt: string;
  useMinimalThinking: boolean;
  timeoutMs: number;
  deadlineAtMs: number;
  maxRetries: number;
  generateTextFn: typeof generateText;
}): Promise<{
  output: z.infer<TSchema>;
  inputTokens: number | null;
  outputTokens: number | null;
}> {
  const providerOptions = params.useMinimalThinking
    ? getMinimalThinkingProviderOptions(params.modelId)
    : undefined;

  const callOnce = async (promptText: string, retries: number) => {
    const remainingMs = Math.floor(params.deadlineAtMs - performance.now());
    if (remainingMs < MIN_ATTEMPT_BUDGET_MS) {
      throw new WallClockExhaustedError();
    }
    const effectiveTimeoutMs = Math.min(params.timeoutMs, remainingMs);

    const result = await params.generateTextFn({
      model: params.model,
      instructions: params.instructions,
      prompt: promptText,
      output: Output.object({
        schema: params.schema,
        name: params.schemaName,
      }),
      temperature: 0,
      maxRetries: retries,
      ...(providerOptions ? { providerOptions } : {}),
      abortSignal: AbortSignal.timeout(effectiveTimeoutMs),
    });

    if (!result.output) {
      throw new NoObjectGeneratedError({
        message: 'Model returned empty structured output.',
        response: result.response,
        usage: result.usage,
        finishReason: result.finishReason,
      });
    }

    return {
      output: result.output as z.infer<TSchema>,
      inputTokens:
        typeof result.usage?.inputTokens === 'number'
          ? result.usage.inputTokens
          : null,
      outputTokens:
        typeof result.usage?.outputTokens === 'number'
          ? result.usage.outputTokens
          : null,
    };
  };

  // Per spec §1: NoObjectGeneratedError triggers one retry before returning schema_invalid,
  // bounded strictly by the shared route deadline.
  try {
    return await callOnce(params.prompt, params.maxRetries);
  } catch (err) {
    if (NoObjectGeneratedError.isInstance(unwrapError(err))) {
      const remainingForSchemaRetry = Math.floor(
        params.deadlineAtMs - performance.now(),
      );
      if (remainingForSchemaRetry < MIN_ATTEMPT_BUDGET_MS) {
        throw err;
      }
      return await callOnce(
        `${params.prompt}\n\nIMPORTANT: Return valid JSON matching every required key in the schema.`,
        0,
      );
    }
    throw err;
  }
}

/**
 * Shared structured-output LLM caller using `ai@7.1.15`'s
 * `generateText({ instructions, prompt, output: Output.object({ schema }) })`.
 *
 * - Preserves default reasoning on `models.strong`.
 * - Adds a transparent single-step fallback from `models.strong` → `models.fast`
 *   on transient HTTP 503, HTTP 429, or upstream timeout, recording actual `modelUsed`
 *   and `fallbackReason` in the returned trace.
 */
export async function generateStructuredObject<TSchema extends z.ZodType>(
  params: StructuredCallParams<TSchema>,
): Promise<StructuredCallResult<z.infer<TSchema>>> {
  const env = params.env ?? getEnv();
  const generateTextFn = params.generateTextFn ?? generateText;
  const useMinimalThinking = params.useMinimalThinking ?? false;

  let models: ResolvedModels;
  try {
    models = params.modelsOverride ?? getModels(env);
  } catch (err) {
    const classified = classifyLlmError(err);
    return {
      ok: false,
      code: classified.code,
      message: classified.message,
      status: classified.status,
      retryable: classified.retryable,
    };
  }

  if (!params.skipDailyBudget) {
    const budget = rateLimiter.consumeDailyLlmBudget(1, env.dailyLlmCallBudget);
    if (!budget.allowed) {
      return {
        ok: false,
        code: 'budget_exhausted',
        message: 'Live AI paused for today (instance daily budget reached). Sample demo remains fully interactive.',
        status: 429,
        retryable: false,
      };
    }
  }

  const startedAt = performance.now();
  const deadlineAtMs =
    params.deadlineAtMs ??
    startedAt + (params.maxWallTimeMs ?? DEFAULT_MAX_WALL_TIME_MS);

  if (Math.floor(deadlineAtMs - startedAt) < MIN_ATTEMPT_BUDGET_MS) {
    return {
      ok: false,
      code: 'upstream_timeout',
      message:
        'The AI model timed out while generating a response. Please retry.',
      status: 504,
      retryable: true,
    };
  }

  const primaryModel = params.tier === 'strong' ? models.strong : models.fast;
  const primaryModelId =
    params.tier === 'strong' ? models.strongModelId : models.fastModelId;
  const canFallback =
    params.tier === 'strong' && models.fastModelId !== models.strongModelId;

  const primaryTimeoutMs =
    params.timeoutMs ?? (canFallback ? 32_000 : 42_000);
  const fallbackTimeoutMs = params.fallbackTimeoutMs ?? 18_000;
  // Fail fast on primary `strong` when fallback to `fast` is enabled so 503/429 does not burn an SDK retry loop.
  const primaryMaxRetries = params.maxRetries ?? (canFallback ? 0 : 1);

  try {
    const attempt = await runSingleTierAttempt({
      model: primaryModel,
      modelId: primaryModelId,
      schema: params.schema,
      schemaName: params.schemaName,
      instructions: params.instructions,
      prompt: params.prompt,
      useMinimalThinking,
      timeoutMs: primaryTimeoutMs,
      deadlineAtMs,
      maxRetries: primaryMaxRetries,
      generateTextFn,
    });

    const latencyMs = Math.max(0, Math.round(performance.now() - startedAt));
    return {
      ok: true,
      output: attempt.output,
      modelUsed: primaryModelId,
      trace: {
        stage: params.stage,
        model: primaryModelId,
        latencyMs,
        inputTokens: attempt.inputTokens,
        outputTokens: attempt.outputTokens,
        estCostUsd: estimateCostUsd(
          primaryModelId,
          attempt.inputTokens,
          attempt.outputTokens,
        ),
        cache: 'miss',
        promptVersion: params.promptVersion,
      },
    };
  } catch (primaryErr) {
    const classified = classifyLlmError(primaryErr);

    if (!canFallback || !classified.transientForFallback) {
      console.warn('[llm/structured] structured call failed', {
        stage: params.stage,
        model: primaryModelId,
        code: classified.code,
        reason: classified.reason,
        latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
      });
      return {
        ok: false,
        code: classified.code,
        message: classified.message,
        status: classified.status,
        retryable: classified.retryable,
        ...(classified.retryAfterSeconds !== undefined
          ? { retryAfterSeconds: classified.retryAfterSeconds }
          : {}),
      };
    }

    if (Math.floor(deadlineAtMs - performance.now()) < MIN_ATTEMPT_BUDGET_MS) {
      return {
        ok: false,
        code: 'upstream_timeout',
        message:
          'The AI model timed out while generating a response. Please retry.',
        status: 504,
        retryable: true,
      };
    }

    // Single-step fallback: models.strong -> models.fast on transient 503/429/timeout.
    if (!params.skipDailyBudget) {
      const fallbackBudget = rateLimiter.consumeDailyLlmBudget(
        1,
        env.dailyLlmCallBudget,
      );
      if (!fallbackBudget.allowed) {
        return {
          ok: false,
          code: 'budget_exhausted',
          message: 'Live AI paused for today (instance daily budget reached). Sample demo remains fully interactive.',
          status: 429,
          retryable: false,
        };
      }
    }

    const fallbackReason = `fallback_from_${primaryModelId}_on_${classified.reason}`;
    console.warn('[llm/structured] attempting single-step fallback strong->fast', {
      stage: params.stage,
      requestedModel: primaryModelId,
      fallbackModel: models.fastModelId,
      fallbackReason,
    });

    try {
      const fallbackAttempt = await runSingleTierAttempt({
        model: models.fast,
        modelId: models.fastModelId,
        schema: params.schema,
        schemaName: params.schemaName,
        instructions: params.instructions,
        prompt: params.prompt,
        useMinimalThinking,
        timeoutMs: fallbackTimeoutMs,
        deadlineAtMs,
        maxRetries: 1,
        generateTextFn,
      });

      const latencyMs = Math.max(0, Math.round(performance.now() - startedAt));
      return {
        ok: true,
        output: fallbackAttempt.output,
        modelUsed: models.fastModelId,
        fallbackReason,
        trace: {
          stage: params.stage,
          model: models.fastModelId,
          latencyMs,
          inputTokens: fallbackAttempt.inputTokens,
          outputTokens: fallbackAttempt.outputTokens,
          estCostUsd: estimateCostUsd(
            models.fastModelId,
            fallbackAttempt.inputTokens,
            fallbackAttempt.outputTokens,
          ),
          cache: 'miss',
          promptVersion: params.promptVersion,
          fallbackReason,
        },
      };
    } catch (fallbackErr) {
      const fallbackClassified = classifyLlmError(fallbackErr);
      console.warn('[llm/structured] fallback strong->fast also failed', {
        stage: params.stage,
        requestedModel: primaryModelId,
        fallbackModel: models.fastModelId,
        primaryReason: classified.reason,
        fallbackReason: fallbackClassified.reason,
        latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
      });
      return {
        ok: false,
        code: fallbackClassified.code,
        message: fallbackClassified.message,
        status: fallbackClassified.status,
        retryable: fallbackClassified.retryable,
        ...(fallbackClassified.retryAfterSeconds !== undefined
          ? { retryAfterSeconds: fallbackClassified.retryAfterSeconds }
          : {}),
      };
    }
  }
}
