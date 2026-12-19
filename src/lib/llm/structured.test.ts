import { APICallError, NoObjectGeneratedError, RetryError } from 'ai';
import type { LanguageModel } from 'ai';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { generateStructuredObject } from '@/lib/llm/structured';
import type { ResolvedModels } from '@/lib/llm/models';

const DemoSchema = z.object({
  ok: z.boolean(),
  note: z.string(),
});

const mockModels: ResolvedModels = {
  provider: 'google',
  fastModelId: 'gemini-3.5-flash-lite',
  strongModelId: 'gemini-3-flash-preview',
  fast: { modelId: 'gemini-3.5-flash-lite' } as unknown as LanguageModel,
  strong: { modelId: 'gemini-3-flash-preview' } as unknown as LanguageModel,
};

function makeApiError(statusCode: number): APICallError {
  return new APICallError({
    message: `HTTP ${statusCode}`,
    url: 'https://generativelanguage.googleapis.com/v1beta/models',
    requestBodyValues: {},
    statusCode,
    isRetryable: statusCode === 503 || statusCode === 429,
  });
}

describe('generateStructuredObject', () => {
  it('uses models.strong with default reasoning (no providerOptions) when strong succeeds', async () => {
    const generateTextFn = vi.fn().mockResolvedValue({
      output: { ok: true, note: 'from-strong' },
      usage: { inputTokens: 120, outputTokens: 45 },
      response: {},
      finishReason: 'stop',
    });

    const result = await generateStructuredObject({
      tier: 'strong',
      stage: 'intake',
      schema: DemoSchema,
      schemaName: 'demo_intake',
      instructions: 'Return structured output.',
      prompt: 'Test prompt.',
      promptVersion: 'intake-v1',
      modelsOverride: mockModels,
      generateTextFn: generateTextFn as unknown as typeof import('ai').generateText,
      skipDailyBudget: true,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.output).toEqual({ ok: true, note: 'from-strong' });
    expect(result.modelUsed).toBe('gemini-3-flash-preview');
    expect(result.fallbackReason).toBeUndefined();
    expect(result.trace.model).toBe('gemini-3-flash-preview');
    expect(result.trace.fallbackReason).toBeUndefined();
    expect(result.trace.inputTokens).toBe(120);
    expect(result.trace.outputTokens).toBe(45);

    // Default reasoning preserved: providerOptions should NOT be passed.
    // Primary strong call uses maxRetries: 0 when fast fallback is available so 503/429 fails fast.
    const firstCallArg = generateTextFn.mock.calls[0][0] as Record<
      string,
      unknown
    >;
    expect(firstCallArg.providerOptions).toBeUndefined();
    expect(firstCallArg.instructions).toBe('Return structured output.');
    expect(firstCallArg.system).toBeUndefined();
    expect(firstCallArg.maxRetries).toBe(0);
  });

  it('enforces shared deadlineAtMs budget and returns clean upstream_timeout when wall-clock budget is exhausted', async () => {
    const generateTextFn = vi.fn().mockResolvedValue({
      output: { ok: true, note: 'too-late' },
      usage: { inputTokens: 10, outputTokens: 5 },
      response: {},
      finishReason: 'stop',
    });

    const alreadyExpiredDeadline = performance.now() + 200; // < 1500ms minimum attempt budget

    const result = await generateStructuredObject({
      tier: 'fast',
      stage: 'entail',
      schema: DemoSchema,
      schemaName: 'demo_entail',
      instructions: 'Check entailment.',
      prompt: 'Claim prompt.',
      promptVersion: 'entail-v1',
      deadlineAtMs: alreadyExpiredDeadline,
      modelsOverride: mockModels,
      generateTextFn: generateTextFn as unknown as typeof import('ai').generateText,
      skipDailyBudget: true,
    });

    expect(generateTextFn).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('upstream_timeout');
    expect(result.status).toBe(504);
    expect(result.retryable).toBe(true);
  });

  it('extracts retryAfterSeconds from 429 response headers when fast tier hits rate limit', async () => {
    const rateLimitErr = new APICallError({
      message: 'HTTP 429 Too Many Requests',
      url: 'https://generativelanguage.googleapis.com/v1beta/models',
      requestBodyValues: {},
      statusCode: 429,
      responseHeaders: { 'retry-after': '7' },
      isRetryable: true,
    });

    const generateTextFn = vi.fn().mockRejectedValue(rateLimitErr);

    const result = await generateStructuredObject({
      tier: 'fast',
      stage: 'score',
      schema: DemoSchema,
      schemaName: 'demo_score',
      instructions: 'Score resume.',
      prompt: 'Resume prompt.',
      promptVersion: 'score-v1',
      modelsOverride: mockModels,
      generateTextFn: generateTextFn as unknown as typeof import('ai').generateText,
      skipDailyBudget: true,
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('rate_limited');
    expect(result.status).toBe(429);
    expect(result.retryAfterSeconds).toBe(7);
  });

  it('falls back single-step from strong to fast on transient 503 (including RetryError) and records modelUsed + fallbackReason', async () => {
    const retryWrapped503 = new RetryError({
      message: 'Failed after 2 attempts',
      reason: 'maxRetriesExceeded',
      errors: [makeApiError(503), makeApiError(503)],
    });

    const generateTextFn = vi
      .fn()
      .mockRejectedValueOnce(retryWrapped503)
      .mockResolvedValueOnce({
        output: { ok: true, note: 'from-fast-fallback' },
        usage: { inputTokens: 110, outputTokens: 40 },
        response: {},
        finishReason: 'stop',
      });

    const result = await generateStructuredObject({
      tier: 'strong',
      stage: 'intake',
      schema: DemoSchema,
      schemaName: 'demo_intake',
      instructions: 'Return structured output.',
      prompt: 'Test prompt.',
      promptVersion: 'intake-v1',
      modelsOverride: mockModels,
      generateTextFn: generateTextFn as unknown as typeof import('ai').generateText,
      skipDailyBudget: true,
    });

    expect(generateTextFn).toHaveBeenCalledTimes(2);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.output.note).toBe('from-fast-fallback');
    expect(result.modelUsed).toBe('gemini-3.5-flash-lite');
    expect(result.fallbackReason).toBe(
      'fallback_from_gemini-3-flash-preview_on_http_503_high_demand',
    );
    expect(result.trace.model).toBe('gemini-3.5-flash-lite');
    expect(result.trace.fallbackReason).toBe(result.fallbackReason);
  });

  it('falls back single-step from strong to fast on 429 and on timeout', async () => {
    const timeoutErr = new DOMException('Timed out', 'TimeoutError');

    for (const [err, expectedSuffix] of [
      [makeApiError(429), 'http_429_rate_limit'],
      [timeoutErr, 'upstream_timeout'],
    ] as const) {
      const generateTextFn = vi
        .fn()
        .mockRejectedValueOnce(err)
        .mockResolvedValueOnce({
          output: { ok: true, note: 'recovered' },
          usage: { inputTokens: 50, outputTokens: 20 },
          response: {},
          finishReason: 'stop',
        });

      const result = await generateStructuredObject({
        tier: 'strong',
        stage: 'scorecard',
        schema: DemoSchema,
        schemaName: 'demo_scorecard',
        instructions: 'Return structured output.',
        prompt: 'Test prompt.',
        promptVersion: 'scorecard-v1',
        modelsOverride: mockModels,
        generateTextFn: generateTextFn as unknown as typeof import('ai').generateText,
        skipDailyBudget: true,
      });

      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      expect(result.modelUsed).toBe('gemini-3.5-flash-lite');
      expect(result.fallbackReason).toContain(expectedSuffix);
    }
  });

  it('does NOT fall back on non-transient auth/400 errors', async () => {
    const generateTextFn = vi.fn().mockRejectedValue(makeApiError(401));

    const result = await generateStructuredObject({
      tier: 'strong',
      stage: 'intake',
      schema: DemoSchema,
      schemaName: 'demo_intake',
      instructions: 'Return structured output.',
      prompt: 'Test prompt.',
      promptVersion: 'intake-v1',
      modelsOverride: mockModels,
      generateTextFn: generateTextFn as unknown as typeof import('ai').generateText,
      skipDailyBudget: true,
    });

    expect(generateTextFn).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('upstream_error');
    expect(result.retryable).toBe(false);
  });

  it('retries once on NoObjectGeneratedError and returns schema_invalid if retry also fails', async () => {
    const schemaErr = new NoObjectGeneratedError({
      message: 'Failed to parse object',
      response: {
        id: 'resp-1',
        timestamp: new Date(),
        modelId: 'gemini-3-flash-preview',
      },
      usage: {
        inputTokens: 10,
        outputTokens: 5,
        totalTokens: 15,
        inputTokenDetails: {
          noCacheTokens: 10,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
        },
        outputTokenDetails: {
          textTokens: 5,
          reasoningTokens: 0,
        },
      },
      finishReason: 'stop',
    });

    const generateTextFn = vi.fn().mockRejectedValue(schemaErr);

    const result = await generateStructuredObject({
      tier: 'strong',
      stage: 'intake',
      schema: DemoSchema,
      schemaName: 'demo_intake',
      instructions: 'Return structured output.',
      prompt: 'Test prompt.',
      promptVersion: 'intake-v1',
      modelsOverride: mockModels,
      generateTextFn: generateTextFn as unknown as typeof import('ai').generateText,
      skipDailyBudget: true,
    });

    // 1 initial attempt + 1 NoObjectGeneratedError retry, no fallback to fast for schema error
    expect(generateTextFn).toHaveBeenCalledTimes(2);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('schema_invalid');
    expect(result.retryable).toBe(true);
  });
});
