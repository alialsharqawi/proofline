import type { generateText } from 'ai';
import { computeScorecardHash } from '@/lib/engine/scorecard';
import {
  filterApprovedEvidence,
  normalizeScreenKit,
} from '@/lib/engine/screen-kit';
import { getEnv, type AppEnv } from '@/lib/env';
import { buildLlmCacheKey, LruCache } from '@/lib/llm/cache';
import type { ResolvedModels } from '@/lib/llm/models';
import {
  buildScreenKitUserPrompt,
  SCREEN_KIT_PROMPT_VERSION,
  SCREEN_KIT_SYSTEM_INSTRUCTIONS,
} from '@/lib/llm/prompts/screen-kit';
import { generateStructuredObject } from '@/lib/llm/structured';
import {
  ScreenKitLLMOutputSchema,
  type ApiErrorCode,
  type ScreenKit,
  type ScreenKitRequest,
  type TraceStage,
} from '@/lib/schemas';

const SCREEN_KIT_WALL_TIME_MS = 45_000;

type CachedScreenKit = {
  data: ScreenKit;
  model: string;
  fallbackReason?: string;
};

const screenKitCache = new LruCache<CachedScreenKit>(500);

export function resetScreenKitCache(): void {
  screenKitCache.clear();
}

export type ScreenKitPipelineResult =
  | { ok: true; data: ScreenKit; trace: TraceStage[] }
  | {
      ok: false;
      code: ApiErrorCode;
      message: string;
      status: number;
      retryable: boolean;
      retryAfterSeconds?: number;
    };

export async function runScreenKitPipeline(params: {
  input: ScreenKitRequest;
  env?: AppEnv;
  modelsOverride?: ResolvedModels;
  generateTextFn?: typeof generateText;
  skipDailyBudget?: boolean;
}): Promise<ScreenKitPipelineResult> {
  const { scorecard, candidateId, displayName, flip, openCriteria } = params.input;
  const env = params.env ?? getEnv();

  const expectedHash = computeScorecardHash(scorecard.criteria);
  if (scorecard.hash !== expectedHash) {
    return {
      ok: false,
      code: 'bad_request',
      message:
        'Scorecard hash mismatch. Re-lock the scorecard before generating a Screen Kit.',
      status: 400,
      retryable: false,
    };
  }

  // Server-side defense-in-depth: strip any unverified, weak, contradicted, or s'=0 evidence.
  const approvedEvidence = filterApprovedEvidence(params.input.approvedEvidence);

  const normalizedOpenCriteria = [...new Set(openCriteria)].sort((a, b) =>
    a.localeCompare(b),
  );

  const cacheKey = buildLlmCacheKey({
    route: 'screen_kit',
    model: env.fastModel,
    promptVersion: SCREEN_KIT_PROMPT_VERSION,
    input: {
      scorecardHash: scorecard.hash,
      displayName: displayName.trim().toLowerCase(),
      flipCriterionId: flip?.criterionId ?? null,
      approvedEvidence,
      openCriteria: normalizedOpenCriteria,
    },
  });

  const cached = screenKitCache.get(cacheKey);
  if (cached) {
    return {
      ok: true,
      data: cached.data,
      trace: [
        {
          stage: 'screen_kit',
          model: cached.model,
          latencyMs: 0,
          inputTokens: null,
          outputTokens: null,
          estCostUsd: null,
          cache: 'hit',
          promptVersion: SCREEN_KIT_PROMPT_VERSION,
          ...(cached.fallbackReason
            ? { fallbackReason: cached.fallbackReason }
            : {}),
        },
      ],
    };
  }

  const prompt = buildScreenKitUserPrompt({
    scorecard,
    candidateId,
    displayName,
    approvedEvidence,
    flip,
    openCriteria: normalizedOpenCriteria,
  });

  const llmResult = await generateStructuredObject({
    tier: 'fast',
    stage: 'screen_kit',
    schema: ScreenKitLLMOutputSchema,
    schemaName: 'candidate_screen_kit',
    instructions: SCREEN_KIT_SYSTEM_INSTRUCTIONS,
    prompt,
    promptVersion: SCREEN_KIT_PROMPT_VERSION,
    maxWallTimeMs: SCREEN_KIT_WALL_TIME_MS,
    env,
    modelsOverride: params.modelsOverride,
    generateTextFn: params.generateTextFn,
    skipDailyBudget: params.skipDailyBudget,
  });

  if (!llmResult.ok) {
    return llmResult;
  }

  const normalized = normalizeScreenKit(llmResult.output, {
    scorecard,
    displayName,
    approvedEvidence,
    flip,
    openCriteria: normalizedOpenCriteria,
  });

  screenKitCache.set(cacheKey, {
    data: normalized,
    model: llmResult.modelUsed,
    ...(llmResult.fallbackReason
      ? { fallbackReason: llmResult.fallbackReason }
      : {}),
  });

  return {
    ok: true,
    data: normalized,
    trace: [llmResult.trace],
  };
}
