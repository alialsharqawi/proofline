import {
  createGoogleGenerativeAI,
  googleModelCapabilities,
  type GoogleLanguageModelOptions,
} from '@ai-sdk/google';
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

/**
 * Returns capability-safe Google providerOptions that minimize reasoning overhead.
 * Scoped to health smoke pings (and lightweight extraction where explicitly desired):
 * preserve default model reasoning on `LLM_STRONG_MODEL` for Intake, Scorecard,
 * Posting, and Entailment calls.
 */
export function getMinimalThinkingProviderOptions(
  modelId: string,
): { google: GoogleLanguageModelOptions } | undefined {
  const cap = googleModelCapabilities(modelId);
  const reasoning = cap?.endpoints?.generateContent?.capabilities?.reasoning;
  if (!reasoning) {
    return undefined;
  }

  if (modelId.startsWith('gemini-2.5')) {
    if (reasoning.minBudget === 0) {
      return { google: { thinkingConfig: { thinkingBudget: 0 } } };
    }
    return undefined;
  }

  const efforts = reasoning.efforts as readonly string[] | undefined;
  if (efforts?.includes('minimal')) {
    return { google: { thinkingConfig: { thinkingLevel: 'minimal' } } };
  }
  if (efforts?.includes('low')) {
    return { google: { thinkingConfig: { thinkingLevel: 'low' } } };
  }
  return undefined;
}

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
