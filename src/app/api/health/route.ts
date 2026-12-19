import { generateText, NoObjectGeneratedError, Output } from 'ai';
import { z } from 'zod';
import { errorJson, okJson } from '@/lib/api/envelope';
import { getEnv, getPublicEnvSummary, isLlmConfigured } from '@/lib/env';
import { getModels, LlmUnconfiguredError } from '@/lib/llm/models';
import { HealthDataSchema } from '@/lib/schemas';
import { checkRouteRateLimit, rateLimiter } from '@/lib/security/rate-limit';

export const runtime = 'nodejs';
export const maxDuration = 30;

const PING_LIMIT_PER_HOUR = 5;
const ONE_HOUR_MS = 60 * 60 * 1000;
const PING_TIMEOUT_MS = 25_000;

const SmokePingSchema = z.object({
  ok: z.boolean(),
  echo: z.string(),
});

const SMOKE_PING_INSTRUCTIONS =
  'You are a health check endpoint. Return structured output matching the schema with ok=true and echo="pong".';

type TierPingOutcome =
  | { ok: true }
  | { ok: false; code: 'schema_invalid' | 'upstream_timeout' | 'upstream_error' };

async function pingTier(
  model: ReturnType<typeof getModels>['fast'],
  tierLabel: 'fast' | 'strong',
): Promise<TierPingOutcome> {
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
      maxRetries: 1,
      abortSignal: AbortSignal.timeout(PING_TIMEOUT_MS),
    });

    if (output && output.ok === true && output.echo.trim().length > 0) {
      return { ok: true };
    }
    return { ok: false, code: 'schema_invalid' };
  } catch (err) {
    if (NoObjectGeneratedError.isInstance(err)) {
      return { ok: false, code: 'schema_invalid' };
    }
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      return { ok: false, code: 'upstream_timeout' };
    }
    return { ok: false, code: 'upstream_error' };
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

  const budget = rateLimiter.consumeDailyLlmBudget(2, env.dailyLlmCallBudget);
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
    const [fastOutcome, strongOutcome] = await Promise.all([
      pingTier(models.fast, 'fast'),
      pingTier(models.strong, 'strong'),
    ]);

    if (fastOutcome.ok && strongOutcome.ok) {
      return okJson(
        HealthDataSchema.parse({
          ...summary,
          ping: {
            fast: true,
            strong: true,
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

    return errorJson(
      code,
      `Structured-output smoke ping failed (fast: ${fastOutcome.ok ? 'ok' : fastOutcome.code}, strong: ${strongOutcome.ok ? 'ok' : strongOutcome.code}). Check LLM_FAST_MODEL, LLM_STRONG_MODEL, and Google AI Studio API status.`,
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
