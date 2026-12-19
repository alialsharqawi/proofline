import {
  APICallError,
  generateText,
  NoObjectGeneratedError,
  Output,
} from 'ai';
import { z } from 'zod';
import { errorJson, okJson } from '@/lib/api/envelope';
import { getEnv, getPublicEnvSummary, isLlmConfigured } from '@/lib/env';
import {
  getMinimalThinkingProviderOptions,
  getModels,
  LlmUnconfiguredError,
} from '@/lib/llm/models';
import { HealthDataSchema } from '@/lib/schemas';
import { checkRouteRateLimit, rateLimiter } from '@/lib/security/rate-limit';

export const runtime = 'nodejs';
export const maxDuration = 60;

const PING_LIMIT_PER_HOUR = 5;
const ONE_HOUR_MS = 60 * 60 * 1000;
// Keep comfortably below Vercel's 60s maxDuration while giving reasoning/congested models headroom.
const PING_TIMEOUT_MS = 52_000;

const SmokePingSchema = z.object({
  ok: z.boolean(),
  echo: z.string(),
});

const SMOKE_PING_INSTRUCTIONS =
  'You are a health check endpoint. Return structured output matching the schema with ok=true and echo="pong".';

type TierPingOutcome =
  | { ok: true; latencyMs: number }
  | {
      ok: false;
      code: 'schema_invalid' | 'upstream_timeout' | 'upstream_error';
      reason: string;
      httpStatus: number | null;
      latencyMs: number;
    };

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

function classifySafeFailure(err: unknown): {
  code: 'schema_invalid' | 'upstream_timeout' | 'upstream_error';
  reason: string;
  httpStatus: number | null;
} {
  if (NoObjectGeneratedError.isInstance(err)) {
    return {
      code: 'schema_invalid',
      reason: 'schema_invalid',
      httpStatus: null,
    };
  }
  if (isTimeoutOrAbortError(err)) {
    return {
      code: 'upstream_timeout',
      reason: `timeout_after_${Math.round(PING_TIMEOUT_MS / 1000)}s`,
      httpStatus: null,
    };
  }
  if (APICallError.isInstance(err)) {
    const status = err.statusCode ?? null;
    if (status === 503) {
      return {
        code: 'upstream_error',
        reason: 'http_503_high_demand',
        httpStatus: 503,
      };
    }
    if (status === 429) {
      return {
        code: 'upstream_error',
        reason: 'http_429_quota_or_rate_limit',
        httpStatus: 429,
      };
    }
    if (status === 404) {
      return {
        code: 'upstream_error',
        reason: 'http_404_model_unavailable',
        httpStatus: 404,
      };
    }
    if (status === 401 || status === 403) {
      return {
        code: 'upstream_error',
        reason: `http_${status}_auth_rejected`,
        httpStatus: status,
      };
    }
    if (status === 400) {
      return {
        code: 'upstream_error',
        reason: 'http_400_bad_request',
        httpStatus: 400,
      };
    }
    return {
      code: 'upstream_error',
      reason: status ? `http_${status}` : 'api_call_error',
      httpStatus: status,
    };
  }

  return {
    code: 'upstream_error',
    reason: 'upstream_network_error',
    httpStatus: null,
  };
}

function formatTierSummary(
  label: 'fast' | 'strong',
  modelId: string,
  outcome: TierPingOutcome,
): string {
  if (outcome.ok) {
    return `${label}[${modelId}]=ok(${outcome.latencyMs}ms)`;
  }
  return `${label}[${modelId}]=${outcome.reason}(${outcome.latencyMs}ms)`;
}

async function pingTier(
  model: ReturnType<typeof getModels>['fast'],
  modelId: string,
  tierLabel: 'fast' | 'strong',
): Promise<TierPingOutcome> {
  const startedAt = performance.now();
  const providerOptions = getMinimalThinkingProviderOptions(modelId);

  try {
    const { output } = await generateText({
      model,
      instructions: SMOKE_PING_INSTRUCTIONS,
      prompt: `Confirm ${tierLabel} tier structured output works by setting ok=true and echo="pong".`,
      output: Output.object({
        schema: SmokePingSchema,
        name: 'smoke_ping',
      }),
      temperature: 0,
      // No hidden retry loops on health pings so HTTP 503/429/404 fail fast with exact status instead of timing out.
      maxRetries: 0,
      ...(providerOptions ? { providerOptions } : {}),
      abortSignal: AbortSignal.timeout(PING_TIMEOUT_MS),
    });

    const latencyMs = Math.max(0, Math.round(performance.now() - startedAt));
    if (output && output.ok === true && output.echo.trim().length > 0) {
      return { ok: true, latencyMs };
    }
    return {
      ok: false,
      code: 'schema_invalid',
      reason: 'schema_invalid',
      httpStatus: null,
      latencyMs,
    };
  } catch (err) {
    const latencyMs = Math.max(0, Math.round(performance.now() - startedAt));
    const classified = classifySafeFailure(err);
    // Log strictly secret-free structured telemetry.
    console.warn('[api/health] smoke ping tier failed', {
      tier: tierLabel,
      model: modelId,
      code: classified.code,
      reason: classified.reason,
      httpStatus: classified.httpStatus,
      latencyMs,
    });
    return {
      ok: false,
      ...classified,
      latencyMs,
    };
  }
}

export async function GET(request: Request) {
  const env = getEnv();
  const summary = getPublicEnvSummary(env);
  const url = new URL(request.url);
  const shouldPing = url.searchParams.get('ping') === '1';

  if (!shouldPing) {
    return okJson(HealthDataSchema.parse(summary));
  }

  const limitCheck = checkRouteRateLimit(
    request,
    'health_ping',
    PING_LIMIT_PER_HOUR,
    ONE_HOUR_MS,
  );
  if (!limitCheck.allowed) {
    return errorJson(
      'rate_limited',
      'Smoke ping rate limit reached (5 per hour per IP). Please wait before retrying.',
      429,
      true,
      { 'Retry-After': String(limitCheck.retryAfterSeconds) },
    );
  }

  if (!isLlmConfigured(env)) {
    return errorJson(
      'llm_unconfigured',
      'Live AI smoke ping requires GOOGLE_GENERATIVE_AI_API_KEY in your environment. Offline demo and document parsing remain available.',
      503,
      false,
    );
  }

  const sameModel = env.fastModel === env.strongModel;
  const requiredCalls = sameModel ? 1 : 2;
  const budget = rateLimiter.consumeDailyLlmBudget(
    requiredCalls,
    env.dailyLlmCallBudget,
  );
  if (!budget.allowed) {
    return errorJson(
      'budget_exhausted',
      'Daily live AI call budget has been reached on this instance. Live AI is paused.',
      429,
      false,
    );
  }

  try {
    const models = getModels(env);
    let fastOutcome: TierPingOutcome;
    let strongOutcome: TierPingOutcome;

    if (sameModel) {
      // Avoid firing two redundant concurrent requests at the exact same model ID (saves RPM/concurrency quota).
      const sharedOutcome = await pingTier(
        models.fast,
        models.fastModelId,
        'fast',
      );
      fastOutcome = sharedOutcome;
      strongOutcome = sharedOutcome;
    } else {
      [fastOutcome, strongOutcome] = await Promise.all([
        pingTier(models.fast, models.fastModelId, 'fast'),
        pingTier(models.strong, models.strongModelId, 'strong'),
      ]);
    }

    if (fastOutcome.ok && strongOutcome.ok) {
      return okJson(
        HealthDataSchema.parse({
          ...summary,
          ping: {
            fast: true,
            strong: true,
            fastMs: fastOutcome.latencyMs,
            strongMs: strongOutcome.latencyMs,
          },
        }),
      );
    }

    const code = !fastOutcome.ok
      ? fastOutcome.code
      : !strongOutcome.ok
        ? strongOutcome.code
        : 'upstream_error';
    const status = code === 'upstream_timeout' ? 504 : 502;
    const details = sameModel
      ? `fast+strong[${models.fastModelId}]=${fastOutcome.ok ? `ok(${fastOutcome.latencyMs}ms)` : `${fastOutcome.reason}(${fastOutcome.latencyMs}ms)`}`
      : `${formatTierSummary('fast', models.fastModelId, fastOutcome)}; ${formatTierSummary('strong', models.strongModelId, strongOutcome)}`;

    return errorJson(
      code,
      `Structured-output smoke ping failed (${details}). Check LLM_FAST_MODEL, LLM_STRONG_MODEL, and Google AI Studio API status.`,
      status,
      true,
    );
  } catch (err) {
    if (err instanceof LlmUnconfiguredError) {
      return errorJson('llm_unconfigured', err.message, 503, false);
    }
    return errorJson(
      'upstream_error',
      'Smoke ping failed unexpectedly. Verify Google AI Studio configuration.',
      502,
      true,
    );
  }
}
