import { afterEach, describe, expect, it } from 'vitest';
import { GET as healthGet } from '@/app/api/health/route';
import { getPublicEnvSummary, parseEnv } from '@/lib/env';
import { getMinimalThinkingProviderOptions } from '@/lib/llm/models';
import { rateLimiter } from '@/lib/security/rate-limit';

describe('parseEnv & /api/health gating', () => {
  const originalKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  const originalFast = process.env.LLM_FAST_MODEL;
  const originalStrong = process.env.LLM_STRONG_MODEL;

  afterEach(() => {
    if (originalKey === undefined) delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    else process.env.GOOGLE_GENERATIVE_AI_API_KEY = originalKey;

    if (originalFast === undefined) delete process.env.LLM_FAST_MODEL;
    else process.env.LLM_FAST_MODEL = originalFast;

    if (originalStrong === undefined) delete process.env.LLM_STRONG_MODEL;
    else process.env.LLM_STRONG_MODEL = originalStrong;

    rateLimiter.reset();
  });

  it('defaults fast to gemini-3.5-flash-lite and strong to gemini-3-flash-preview without exposing secrets', () => {
    const env = parseEnv({
      GOOGLE_GENERATIVE_AI_API_KEY: 'super-secret-value-never-echo',
      NODE_ENV: 'production',
      RATE_LIMIT_DISABLED: 'true',
    });

    expect(env.provider).toBe('google');
    expect(env.fastModel).toBe('gemini-3.5-flash-lite');
    expect(env.strongModel).toBe('gemini-3-flash-preview');
    // RATE_LIMIT_DISABLED must never be honored in production.
    expect(env.rateLimitDisabled).toBe(false);

    const summary = getPublicEnvSummary(env);
    expect(summary).toEqual({
      provider: 'google',
      fastModel: 'gemini-3.5-flash-lite',
      strongModel: 'gemini-3-flash-preview',
      keyConfigured: true,
    });
    expect(JSON.stringify(summary)).not.toContain('super-secret-value-never-echo');
  });

  it('allows overriding fast and strong models independently via env vars', () => {
    const env = parseEnv({
      LLM_FAST_MODEL: 'gemini-helium',
      LLM_STRONG_MODEL: 'gemini-4-neon',
      NODE_ENV: 'development',
    });

    expect(env.fastModel).toBe('gemini-helium');
    expect(env.strongModel).toBe('gemini-4-neon');
    expect(env.googleApiKey).toBeNull();
  });

  it('fails clearly with a safe llm_unconfigured error on /api/health?ping=1 when API key is missing', async () => {
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    delete process.env.LLM_FAST_MODEL;
    delete process.env.LLM_STRONG_MODEL;

    const statusRes = await healthGet(new Request('http://localhost/api/health'));
    expect(statusRes.status).toBe(200);
    const statusJson = await statusRes.json();
    expect(statusJson).toEqual({
      ok: true,
      data: {
        provider: 'google',
        fastModel: 'gemini-3.5-flash-lite',
        strongModel: 'gemini-3-flash-preview',
        keyConfigured: false,
      },
      trace: [],
    });

    const pingRes = await healthGet(
      new Request('http://localhost/api/health?ping=1'),
    );
    expect(pingRes.status).toBe(503);
    const pingJson = await pingRes.json();
    expect(pingJson.ok).toBe(false);
    expect(pingJson.error.code).toBe('llm_unconfigured');
    expect(pingJson.error.message).toContain('GOOGLE_GENERATIVE_AI_API_KEY');
  });

  it('selects capability-safe minimal thinking options per model ID', () => {
    expect(getMinimalThinkingProviderOptions('gemini-helium')).toEqual({
      google: { thinkingConfig: { thinkingLevel: 'minimal' } },
    });
    expect(getMinimalThinkingProviderOptions('gemini-3-flash-preview')).toEqual({
      google: { thinkingConfig: { thinkingLevel: 'minimal' } },
    });
    expect(getMinimalThinkingProviderOptions('gemini-3.7-flash')).toEqual({
      google: { thinkingConfig: { thinkingLevel: 'low' } },
    });
    expect(getMinimalThinkingProviderOptions('gemini-2.5-flash')).toEqual({
      google: { thinkingConfig: { thinkingBudget: 0 } },
    });
    expect(
      getMinimalThinkingProviderOptions('unknown-future-model'),
    ).toBeUndefined();
  });
});
