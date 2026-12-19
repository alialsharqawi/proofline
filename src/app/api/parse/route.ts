import {
  errorJson,
  MAX_JSON_BODY_BYTES,
  okJson,
  readBoundedJson,
} from '@/lib/api/envelope';
import {
  FileTooLargeError,
  isDocxBuffer,
  isPdfBuffer,
  MAX_UPLOAD_BYTES,
  parsePasteText,
  parseResumeBuffer,
  UnsupportedFileError,
} from '@/lib/parse/extract';
import {
  ParseResultSchema,
  PasteParseRequestSchema,
  type TraceStage,
} from '@/lib/schemas';
import { checkRouteRateLimit } from '@/lib/security/rate-limit';

export const runtime = 'nodejs';
export const maxDuration = 30;

const PARSE_LIMIT_PER_10_MIN = 60;
const TEN_MINUTES_MS = 10 * 60 * 1000;
const MULTIPART_OVERHEAD_BYTES = 256 * 1024;

function buildParseTrace(startedAt: number): TraceStage {
  return {
    stage: 'parse',
    model: null,
    latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
    inputTokens: null,
    outputTokens: null,
    estCostUsd: null,
    cache: 'miss',
    promptVersion: 'parse-v1',
  };
}

export async function POST(request: Request) {
  const startedAt = performance.now();

  const limitCheck = checkRouteRateLimit(
    request,
    'parse',
    PARSE_LIMIT_PER_10_MIN,
    TEN_MINUTES_MS,
  );
  if (!limitCheck.allowed) {
    return errorJson(
      'rate_limited',
      'Parse rate limit exceeded (60 requests per 10 minutes). Please wait before retrying.',
      429,
      true,
      { 'Retry-After': String(limitCheck.retryAfterSeconds) },
    );
  }

  const contentType = request.headers.get('content-type')?.toLowerCase() ?? '';

  if (contentType.includes('application/json')) {
    const jsonResult = await readBoundedJson(request, MAX_JSON_BODY_BYTES);
    if (!jsonResult.ok) {
      return errorJson(jsonResult.code, jsonResult.message, jsonResult.status, false);
    }

    const parsedBody = PasteParseRequestSchema.safeParse(jsonResult.body);
    if (!parsedBody.success) {
      return errorJson(
        'bad_request',
        'Expected JSON payload with a non-empty pasteText string.',
        400,
        false,
      );
    }

    const result = parsePasteText(parsedBody.data.pasteText);
    return okJson(result, [buildParseTrace(startedAt)]);
  }

  if (contentType.includes('multipart/form-data')) {
    const contentLength = request.headers.get('content-length');
    if (contentLength) {
      const declared = Number(contentLength);
      if (
        Number.isFinite(declared) &&
        declared > MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES
      ) {
        return errorJson(
          'payload_too_large',
          'Uploaded file exceeds the 4 MB limit.',
          413,
          false,
        );
      }
    }

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return errorJson(
        'bad_request',
        'Invalid multipart form payload.',
        400,
        false,
      );
    }

    const fileEntry = formData.get('file');
    if (!(fileEntry instanceof File)) {
      return errorJson(
        'bad_request',
        'Missing file field in multipart/form-data payload.',
        400,
        false,
      );
    }

    if (fileEntry.size > MAX_UPLOAD_BYTES) {
      return errorJson(
        'payload_too_large',
        'Uploaded file exceeds the 4 MB limit.',
        413,
        false,
      );
    }

    const buffer = Buffer.from(await fileEntry.arrayBuffer());
    const detectedKind: 'pdf' | 'docx' | null = isPdfBuffer(buffer)
      ? 'pdf'
      : isDocxBuffer(buffer)
        ? 'docx'
        : null;

    try {
      const result = await parseResumeBuffer(buffer);
      return okJson(result, [buildParseTrace(startedAt)]);
    } catch (err) {
      if (err instanceof FileTooLargeError) {
        return errorJson('payload_too_large', err.message, 413, false);
      }
      if (err instanceof UnsupportedFileError) {
        return errorJson('bad_request', err.message, 400, false);
      }
      // Valid magic bytes but corrupt/unreadable PDF or DOCX -> degrade cleanly to parse fail so UI offers paste fallback.
      if (detectedKind) {
        const fallback = ParseResultSchema.parse({
          text: '',
          truncated: false,
          pages: detectedKind === 'pdf' ? 1 : null,
          kind: detectedKind,
          quality: {
            level: 'fail',
            flags: ['too_short'],
          },
          sanitizer: {
            removedChars: 0,
            directiveHits: 0,
          },
          dedupe: {
            emailKey: null,
            phoneKey: null,
            textHash:
              'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
          },
        });
        return okJson(fallback, [buildParseTrace(startedAt)]);
      }
      return errorJson(
        'bad_request',
        'Unable to parse uploaded document.',
        400,
        false,
      );
    }
  }

  return errorJson(
    'bad_request',
    'Send multipart/form-data with a PDF/DOCX file or application/json with { pasteText }.',
    400,
    false,
  );
}
