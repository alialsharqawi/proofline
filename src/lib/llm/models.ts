import { createGoogleGenerativeAI } from '@ai-sdk/google';
import type { LanguageModel } from 'ai';
import { getEnv, type AppEnv } from '@/lib/env';

export class LlmUnconfiguredError extends Error {
  readonly code = 'llm_unconfigured' as const;

  constructor(
    message = 'Live AI is not configured. Set GOOGLE_GENERATIVE_AI_API_KEY in your environment variables to enable live model calls.',
  ) {
    super(message);
    this.name = 'LlmUnconfiguredError';
  }
}

export type ResolvedModels = {
  provider: 'google';
  fastModelId: string;
  strongModelId: string;
  fast: LanguageModel;
  strong: LanguageModel;
};

export function getModels(env: AppEnv = getEnv()): ResolvedModels {
  if (!env.googleApiKey) {
    throw new LlmUnconfiguredError();
  }

  const google = createGoogleGenerativeAI({
    apiKey: env.googleApiKey,
  });

  return {
    provider: 'google',
    fastModelId: env.fastModel,
    strongModelId: env.strongModel,
    fast: google(env.fastModel),
    strong: google(env.strongModel),
  };
}
