import {
  errorJson,
  MAX_JSON_BODY_BYTES,
  okJson,
  readBoundedJson,
} from '@/lib/api/envelope';
import { normalizeScorecard } from '@/lib/engine/scorecard';
import { getEnv } from '@/lib/env';
import { buildLlmCacheKey, LruCache } from '@/lib/llm/cache';
import {
  buildScorecardUserPrompt,
  SCORECARD_PROMPT_VERSION,
  SCORECARD_SYSTEM_INSTRUCTIONS,
} from '@/lib/llm/prompts/scorecard';
import { generateStructuredObject } from '@/lib/llm/structured';
import {
  ScorecardLLMOutputSchema,
  ScorecardRequestSchema,
  type Scorecard,
  type TraceStage,
} from '@/lib/schemas';
import { checkRouteRateLimit } from '@/lib/security/rate-limit';

export const runtime = 'nodejs';
export const maxDuration = 60;

const SCORECARD_LIMIT_PER_10_MIN = 6;
const TEN_MINUTES_MS = 10 * 60 * 1000;

type CachedScorecard = {
  data: Scorecard;
  model: string;
  fallbackReason?: string;
};

const scorecardCache = new LruCache<CachedScorecard>(500);

export async function POST(request: Request) {
  const limitCheck = checkRouteRateLimit(
    request,
    'scorecard',
    SCORECARD_LIMIT_PER_10_MIN,
    TEN_MINUTES_MS,
  );
  if (!limitCheck.allowed) {
    return errorJson(
      'rate_limited',
      'Scorecard rate limit reached (6 requests per 10 minutes). Please wait before retrying.',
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

  const parsedReq = ScorecardRequestSchema.safeParse(jsonResult.body);
  if (!parsedReq.success) {
    const firstIssue =
      parsedReq.error.issues[0]?.message ??
      'Invalid scorecard request payload.';
    return errorJson('bad_request', firstIssue, 400, false);
  }

  const { jd, hmNotes, intake, answers } = parsedReq.data;
  const env = getEnv();
  const cacheKey = buildLlmCacheKey({
    route: 'scorecard',
    model: env.strongModel,
    promptVersion: SCORECARD_PROMPT_VERSION,
    input: { jd, hmNotes, intake, answers },
  });

  const cached = scorecardCache.get(cacheKey);
  if (cached) {
    const trace: TraceStage = {
      stage: 'scorecard',
      model: cached.model,
      latencyMs: 0,
      inputTokens: null,
      outputTokens: null,
      estCostUsd: null,
      cache: 'hit',
      promptVersion: SCORECARD_PROMPT_VERSION,
      ...(cached.fallbackReason ? { fallbackReason: cached.fallbackReason } : {}),
    };
    return okJson(cached.data, [trace]);
  }

  const llmResult = await generateStructuredObject({
    tier: 'strong',
    stage: 'scorecard',
    schema: ScorecardLLMOutputSchema,
    schemaName: 'anchored_hiring_scorecard',
    instructions: SCORECARD_SYSTEM_INSTRUCTIONS,
    prompt: buildScorecardUserPrompt({ jd, hmNotes, intake, answers }),
    promptVersion: SCORECARD_PROMPT_VERSION,
  });

  if (!llmResult.ok) {
    return errorJson(
      llmResult.code,
      llmResult.message,
      llmResult.status,
      llmResult.retryable,
    );
  }

  let normalized: Scorecard;
  try {
    normalized = normalizeScorecard(llmResult.output, { lockedAt: null });
  } catch {
    return errorJson(
      'schema_invalid',
      'Model returned a scorecard that could not be normalized (requires 4–8 criteria). Please retry.',
      502,
      true,
    );
  }

  scorecardCache.set(cacheKey, {
    data: normalized,
    model: llmResult.modelUsed,
    fallbackReason: llmResult.fallbackReason,
  });

  return okJson(normalized, [llmResult.trace]);
}
