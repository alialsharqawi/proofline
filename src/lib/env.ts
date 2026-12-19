import { z } from 'zod';

const DEFAULT_FAST_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_STRONG_MODEL = 'gemini-3-flash-preview';
const DEFAULT_DAILY_BUDGET = 1500;

function trimToUndefined(value: unknown): unknown {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

const EnvSchema = z.object({
  GOOGLE_GENERATIVE_AI_API_KEY: z.preprocess(
    trimToUndefined,
    z.string().min(1).optional(),
  ),
  LLM_FAST_MODEL: z.preprocess(
    trimToUndefined,
    z.string().min(1).default(DEFAULT_FAST_MODEL),
  ),
  LLM_STRONG_MODEL: z.preprocess(
    trimToUndefined,
    z.string().min(1).default(DEFAULT_STRONG_MODEL),
  ),
  GITHUB_TOKEN: z.preprocess(trimToUndefined, z.string().min(1).optional()),
  DAILY_LLM_CALL_BUDGET: z.preprocess(
    trimToUndefined,
    z.coerce.number().int().min(1).max(1_000_000).default(DEFAULT_DAILY_BUDGET),
  ),
  RATE_LIMIT_DISABLED: z.preprocess(trimToUndefined, z.string().optional()),
  NEXT_PUBLIC_APP_URL: z.preprocess(
    trimToUndefined,
    z.string().url().optional(),
  ),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
});

export type AppEnv = {
  provider: 'google';
  googleApiKey: string | null;
  fastModel: string;
  strongModel: string;
  githubToken: string | null;
  dailyLlmCallBudget: number;
  rateLimitDisabled: boolean;
  appUrl: string | null;
  nodeEnv: 'development' | 'test' | 'production';
};

export function parseEnv(
  raw: Record<string, string | undefined> = process.env,
): AppEnv {
  const parsed = EnvSchema.safeParse(raw);

  if (!parsed.success) {
    // Fallback safely on malformed optional values without leaking any raw env values.
    const nodeEnv =
      raw.NODE_ENV === 'production'
        ? 'production'
        : raw.NODE_ENV === 'test'
          ? 'test'
          : 'development';
    const googleApiKey =
      typeof raw.GOOGLE_GENERATIVE_AI_API_KEY === 'string' &&
      raw.GOOGLE_GENERATIVE_AI_API_KEY.trim().length > 0
        ? raw.GOOGLE_GENERATIVE_AI_API_KEY.trim()
        : null;
    const fastModel =
      typeof raw.LLM_FAST_MODEL === 'string' && raw.LLM_FAST_MODEL.trim().length > 0
        ? raw.LLM_FAST_MODEL.trim()
        : DEFAULT_FAST_MODEL;
    const strongModel =
      typeof raw.LLM_STRONG_MODEL === 'string' &&
      raw.LLM_STRONG_MODEL.trim().length > 0
        ? raw.LLM_STRONG_MODEL.trim()
        : DEFAULT_STRONG_MODEL;

    return {
      provider: 'google',
      googleApiKey,
      fastModel,
      strongModel,
      githubToken:
        typeof raw.GITHUB_TOKEN === 'string' && raw.GITHUB_TOKEN.trim().length > 0
          ? raw.GITHUB_TOKEN.trim()
          : null,
      dailyLlmCallBudget: DEFAULT_DAILY_BUDGET,
      rateLimitDisabled: false,
      appUrl: null,
      nodeEnv,
    };
  }

  const data = parsed.data;
  const disableFlag =
    data.RATE_LIMIT_DISABLED === '1' ||
    data.RATE_LIMIT_DISABLED?.toLowerCase() === 'true';

  return {
    provider: 'google',
    googleApiKey: data.GOOGLE_GENERATIVE_AI_API_KEY ?? null,
    fastModel: data.LLM_FAST_MODEL,
    strongModel: data.LLM_STRONG_MODEL,
    githubToken: data.GITHUB_TOKEN ?? null,
    dailyLlmCallBudget: data.DAILY_LLM_CALL_BUDGET,
    // Never honor RATE_LIMIT_DISABLED in production.
    rateLimitDisabled: data.NODE_ENV !== 'production' && disableFlag,
    appUrl: data.NEXT_PUBLIC_APP_URL ?? null,
    nodeEnv: data.NODE_ENV,
  };
}

export function getEnv(): AppEnv {
  return parseEnv(process.env);
}

export function isLlmConfigured(env: AppEnv = getEnv()): boolean {
  return env.googleApiKey !== null;
}

export function getPublicEnvSummary(env: AppEnv = getEnv()) {
  return {
    provider: env.provider,
    fastModel: env.fastModel,
    strongModel: env.strongModel,
    keyConfigured: isLlmConfigured(env),
  };
}
