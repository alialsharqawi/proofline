import {
  errorJson,
  MAX_JSON_BODY_BYTES,
  okJson,
  readBoundedJson,
} from '@/lib/api/envelope';
import { normalizeIntake } from '@/lib/engine/scorecard';
import { getEnv } from '@/lib/env';
import { buildLlmCacheKey, LruCache } from '@/lib/llm/cache';
import {
  buildIntakeUserPrompt,
  INTAKE_PROMPT_VERSION,
  INTAKE_SYSTEM_INSTRUCTIONS,
} from '@/lib/llm/prompts/intake';
import { generateStructuredObject } from '@/lib/llm/structured';
import {
  IntakeLLMOutputSchema,
  IntakeRequestSchema,
  type Intake,
  type TraceStage,
} from '@/lib/schemas';
import { checkRouteRateLimit } from '@/lib/security/rate-limit';

export const runtime = 'nodejs';
export const maxDuration = 60;

const INTAKE_LIMIT_PER_10_MIN = 6;
const TEN_MINUTES_MS = 10 * 60 * 1000;

type CachedIntake = {
  data: Intake;
  model: string;
  fallbackReason?: string;
};

const intakeCache = new LruCache<CachedIntake>(500);

export async function POST(request: Request) {
  const limitCheck = checkRouteRateLimit(
    request,
    'intake',
    INTAKE_LIMIT_PER_10_MIN,
    TEN_MINUTES_MS,
  );
  if (!limitCheck.allowed) {
    return errorJson(
      'rate_limited',
      'Intake rate limit reached (6 requests per 10 minutes). Please wait before retrying.',
      429,
      true,
      { 'Retry-After': String(limitCheck.retryAfterSeconds) },
    );
  }

  const jsonResult = await readBoundedJson(request, MAX_JSON_BODY_BYTES);
  if (!jsonResult.ok) {
    return errorJson(
      jsonResult.code,
      jsonResult.message,
      jsonResult.status,
      false,
    );
  }

  const parsedReq = IntakeRequestSchema.safeParse(jsonResult.body);
  if (!parsedReq.success) {
    const firstIssue =
      parsedReq.error.issues[0]?.message ??
      'Provide a valid job description (50–12,000 chars) and optional HM notes (≤6,000 chars).';
    return errorJson('bad_request', firstIssue, 400, false);
  }

  const { jd, hmNotes } = parsedReq.data;
  const env = getEnv();
  const cacheKey = buildLlmCacheKey({
    route: 'intake',
    model: env.strongModel,
    promptVersion: INTAKE_PROMPT_VERSION,
    input: { jd, hmNotes },
  });

  const cached = intakeCache.get(cacheKey);
  if (cached) {
    const trace: TraceStage = {
      stage: 'intake',
      model: cached.model,
      latencyMs: 0,
      inputTokens: null,
      outputTokens: null,
      estCostUsd: null,
      cache: 'hit',
      promptVersion: INTAKE_PROMPT_VERSION,
      ...(cached.fallbackReason ? { fallbackReason: cached.fallbackReason } : {}),
    };
    return okJson(cached.data, [trace]);
  }

  const llmResult = await generateStructuredObject({
    tier: 'strong',
    stage: 'intake',
    schema: IntakeLLMOutputSchema,
    schemaName: 'role_intake_reality_check',
    instructions: INTAKE_SYSTEM_INSTRUCTIONS,
    prompt: buildIntakeUserPrompt(jd, hmNotes),
    promptVersion: INTAKE_PROMPT_VERSION,
  });

  if (!llmResult.ok) {
    return errorJson(
      llmResult.code,
      llmResult.message,
      llmResult.status,
      llmResult.retryable,
    );
  }

  let normalized: Intake;
  try {
    normalized = normalizeIntake(llmResult.output);
  } catch {
    return errorJson(
      'schema_invalid',
      'Model returned an incomplete intake reality-check (missing required framing questions). Please retry.',
      502,
      true,
    );
  }

  intakeCache.set(cacheKey, {
    data: normalized,
    model: llmResult.modelUsed,
    fallbackReason: llmResult.fallbackReason,
  });

  return okJson(normalized, [llmResult.trace]);
}
