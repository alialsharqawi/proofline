import {
  errorJson,
  MAX_JSON_BODY_BYTES,
  okJson,
  readBoundedJson,
} from '@/lib/api/envelope';
import { runScorePipeline } from '@/lib/llm/score-pipeline';
import { ScoreRequestSchema } from '@/lib/schemas';
import { checkRouteRateLimit } from '@/lib/security/rate-limit';

export const runtime = 'nodejs';
export const maxDuration = 60;

const SCORE_LIMIT_PER_10_MIN = 40;
const TEN_MINUTES_MS = 10 * 60 * 1000;

export async function POST(request: Request) {
  const limitCheck = checkRouteRateLimit(
    request,
    'score',
    SCORE_LIMIT_PER_10_MIN,
    TEN_MINUTES_MS,
  );
  if (!limitCheck.allowed) {
    return errorJson(
      'rate_limited',
      'Score rate limit reached (40 requests per 10 minutes). Please wait before retrying.',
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

  const parsedReq = ScoreRequestSchema.safeParse(jsonResult.body);
  if (!parsedReq.success) {
    const firstIssue =
      parsedReq.error.issues[0]?.message ?? 'Invalid /api/score request payload.';
    return errorJson('bad_request', firstIssue, 400, false);
  }

  const outcome = await runScorePipeline({
    input: parsedReq.data,
  });

  if (!outcome.ok) {
    const headers =
      outcome.retryAfterSeconds !== undefined
        ? { 'Retry-After': String(outcome.retryAfterSeconds) }
        : undefined;
    return errorJson(
      outcome.code,
      outcome.message,
      outcome.status,
      outcome.retryable,
      headers,
    );
  }

  return okJson(outcome.data, outcome.trace);
}
