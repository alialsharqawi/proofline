import { NextResponse } from 'next/server';
import type { ApiErrorCode, TraceStage } from '@/lib/schemas';

export type ApiSuccessEnvelope<T> = {
  ok: true;
  data: T;
  trace: TraceStage[];
};

export type ApiErrorEnvelope = {
  ok: false;
  error: {
    code: ApiErrorCode;
    message: string;
    retryable: boolean;
  };
};

export type ApiEnvelope<T> = ApiSuccessEnvelope<T> | ApiErrorEnvelope;

export function okJson<T>(
  data: T,
  trace: TraceStage[] = [],
  status = 200,
  headers?: HeadersInit,
): NextResponse<ApiSuccessEnvelope<T>> {
  return NextResponse.json(
    { ok: true, data, trace },
    {
      status,
      headers: {
        'Cache-Control': 'no-store',
        ...headers,
      },
    },
  );
}

export function errorJson(
  code: ApiErrorCode,
  message: string,
  status: number,
  retryable = false,
  headers?: HeadersInit,
): NextResponse<ApiErrorEnvelope> {
  return NextResponse.json(
    {
      ok: false,
      error: {
        code,
        message,
        retryable,
      },
    },
    {
      status,
      headers: {
        'Cache-Control': 'no-store',
        ...headers,
      },
    },
  );
}

export const MAX_JSON_BODY_BYTES = 200 * 1024;

export async function readBoundedJson(
  request: Request,
  maxBytes = MAX_JSON_BODY_BYTES,
): Promise<
  | { ok: true; body: unknown }
  | { ok: false; code: 'payload_too_large' | 'bad_request'; message: string; status: number }
> {
  const contentLength = request.headers.get('content-length');
  if (contentLength) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false,
        code: 'payload_too_large',
        message: `Request body exceeds the ${Math.floor(maxBytes / 1024)} KB limit.`,
        status: 413,
      };
    }
  }

  let rawBytes: Uint8Array;
  try {
    rawBytes = new Uint8Array(await request.arrayBuffer());
  } catch {
    return {
      ok: false,
      code: 'bad_request',
      message: 'Unable to read request body.',
      status: 400,
    };
  }

  if (rawBytes.byteLength > maxBytes) {
    return {
      ok: false,
      code: 'payload_too_large',
      message: `Request body exceeds the ${Math.floor(maxBytes / 1024)} KB limit.`,
      status: 413,
    };
  }

  try {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(rawBytes);
    const body: unknown = JSON.parse(text);
    return { ok: true, body };
  } catch {
    return {
      ok: false,
      code: 'bad_request',
      message: 'Invalid JSON payload.',
      status: 400,
    };
  }
}
