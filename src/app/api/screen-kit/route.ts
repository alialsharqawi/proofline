import {
  errorJson,
  MAX_JSON_BODY_BYTES,
  okJson,
  readBoundedJson,
} from '@/lib/api/envelope';
import { runScreenKitPipeline } from '@/lib/llm/screen-kit-pipeline';
import { ScreenKitRequestSchema } from '@/lib/schemas';
import { checkRouteRateLimit } from '@/lib/security/rate-limit';

export const runtime = 'nodejs';
export const maxDuration = 60;

const SCREEN_KIT_LIMIT_PER_10_MIN = 15;
const TEN_MINUTES_MS = 10 * 60 * 1000;

export async function POST(request: Request) {
  const limitCheck = checkRouteRateLimit(
    request,
    'screen_kit',
    SCREEN_KIT_LIMIT_PER_10_MIN,
    TEN_MINUTES_MS,
  );
  if (!limitCheck.allowed) {
    return errorJson(
      'rate_limited',
      'Screen Kit rate limit reached (15 requests per 10 minutes). Please wait before retrying.',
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

  const parsedReq = ScreenKitRequestSchema.safeParse(jsonResult.body);
  if (!parsedReq.success) {
    const firstIssue =
      parsedReq.error.issues[0]?.message ?? 'Invalid Screen Kit request payload.';
    return errorJson('bad_request', firstIssue, 400, false);
  }

  const result = await runScreenKitPipeline({ input: parsedReq.data });
  if (!result.ok) {
    return errorJson(
      result.code,
      result.message,
      result.status,
      result.retryable,
      result.retryAfterSeconds !== undefined
        ? { 'Retry-After': String(result.retryAfterSeconds) }
        : undefined,
    );
  }

  return okJson(result.data, result.trace);
}
