import type { generateText } from 'ai';
import { checkInternalConsistency } from '@/lib/engine/consistency';
import { extractCandidateLinks } from '@/lib/engine/links';
import {
  applyEntailmentResults,
  buildInitialVerifications,
  evaluateCandidate,
  normalizeScoreLLMOutput,
  selectEntailmentClaims,
} from '@/lib/engine/score';
import { computeScorecardHash } from '@/lib/engine/scorecard';
import { getEnv, type AppEnv } from '@/lib/env';
import { buildLlmCacheKey, LruCache } from '@/lib/llm/cache';
import type { ResolvedModels } from '@/lib/llm/models';
import {
  buildEntailUserPrompt,
  ENTAIL_PROMPT_VERSION,
  ENTAIL_SYSTEM_INSTRUCTIONS,
} from '@/lib/llm/prompts/entail';
import {
  buildScoreUserPrompt,
  SCORE_PROMPT_VERSION,
  SCORE_SYSTEM_INSTRUCTIONS,
} from '@/lib/llm/prompts/score';
import { generateStructuredObject } from '@/lib/llm/structured';
import {
  EntailLLMOutputSchema,
  ScoreLLMOutputSchema,
  ScoreResponseDataSchema,
  type ApiErrorCode,
  type ScoreRequest,
  type ScoreResponseData,
  type TraceStage,
} from '@/lib/schemas';
import { sanitizeDocumentText } from '@/lib/security/sanitize';

const ROUTE_DEADLINE_MS = 52_000;
const PASS1_TIMEOUT_MS = 28_000;
const PASS2_TIMEOUT_MS = 20_000;

type CachedScoreEntry = {
  data: ScoreResponseData;
  stages: Array<{
    stage: 'score' | 'entail';
    model: string | null;
    promptVersion: string;
  }>;
};

const scoreCache = new LruCache<CachedScoreEntry>(500);

export type ScorePipelineOutcome =
  | {
      ok: true;
      data: ScoreResponseData;
      trace: TraceStage[];
    }
  | {
      ok: false;
      code: ApiErrorCode;
      message: string;
      status: number;
      retryable: boolean;
      retryAfterSeconds?: number;
    };

export async function runScorePipeline(params: {
  input: ScoreRequest;
  env?: AppEnv;
  modelsOverride?: ResolvedModels;
  generateTextFn?: typeof generateText;
  skipCache?: boolean;
  skipDailyBudget?: boolean;
}): Promise<ScorePipelineOutcome> {
  const { scorecard, candidateId, text, parseQuality, directiveHits, asOf } =
    params.input;
  const env = params.env ?? getEnv();

  // Enforce canonical SHA-256 lock hash integrity per spec §4.
  const expectedHash = computeScorecardHash(scorecard.criteria);
  if (scorecard.hash !== expectedHash) {
    return {
      ok: false,
      code: 'bad_request',
      message:
        'Scorecard hash mismatch. Re-lock the scorecard before running candidate scoring.',
      status: 400,
      retryable: false,
    };
  }

  if (parseQuality === 'fail') {
    return {
      ok: false,
      code: 'bad_request',
      message:
        'Cannot score a document with failed parse quality. Use the paste-text fallback first.',
      status: 400,
      retryable: false,
    };
  }

  const sanitized = sanitizeDocumentText(text);
  const effectiveText = sanitized.text.slice(0, 30_000);
  const effectiveDirectiveHits = Math.max(
    directiveHits ?? 0,
    sanitized.directiveHits,
  );

  const cacheKey = buildLlmCacheKey({
    route: 'score',
    model: env.fastModel,
    promptVersion: `${SCORE_PROMPT_VERSION}+${ENTAIL_PROMPT_VERSION}`,
    input: {
      scorecardHash: scorecard.hash,
      text: effectiveText,
      parseQuality,
      asOf: asOf ?? null,
    },
  });

  if (!params.skipCache) {
    const cached = scoreCache.get(cacheKey);
    if (cached) {
      const cachedTraces: TraceStage[] = cached.stages.map((s) => ({
        stage: s.stage,
        model: s.model,
        latencyMs: 0,
        inputTokens: null,
        outputTokens: null,
        estCostUsd: null,
        cache: 'hit',
        promptVersion: s.promptVersion,
      }));
      return {
        ok: true,
        data: cached.data,
        trace: cachedTraces,
      };
    }
  }

  // Shared wall-clock deadline across Pass 1 + Pass 2 (< Vercel 60s maxDuration).
  const routeDeadlineAtMs = performance.now() + ROUTE_DEADLINE_MS;
  const traces: TraceStage[] = [];

  // Pass 1: Per-criterion rubric signal extraction (fast tier, wrapped in <untrusted_candidate_document>).
  const pass1 = await generateStructuredObject({
    tier: 'fast',
    stage: 'score',
    schema: ScoreLLMOutputSchema,
    schemaName: 'resume_evaluation',
    instructions: SCORE_SYSTEM_INSTRUCTIONS,
    prompt: buildScoreUserPrompt({
      scorecard,
      candidateId,
      sanitizedResumeText: effectiveText,
      asOf,
    }),
    promptVersion: SCORE_PROMPT_VERSION,
    timeoutMs: PASS1_TIMEOUT_MS,
    deadlineAtMs: routeDeadlineAtMs,
    env,
    modelsOverride: params.modelsOverride,
    generateTextFn: params.generateTextFn,
    skipDailyBudget: params.skipDailyBudget,
  });

  if (!pass1.ok) {
    return pass1;
  }
  traces.push(pass1.trace);

  const { normalized: normalizedLlm, missingCriterionIds } =
    normalizeScoreLLMOutput(pass1.output, scorecard);

  // Deterministic quote existence verification (exact + anchored Levenshtein >= 0.90).
  const provisionalVerif = buildInitialVerifications(
    effectiveText,
    normalizedLlm.criteria,
  );

  // Compute provisional tier with verified quotes set to `unchecked` (spec §3.7).
  const provisionalEval = evaluateCandidate({
    candidateId,
    scorecard,
    criteriaEvals: normalizedLlm.criteria,
    verification: provisionalVerif,
    parseQuality,
  });

  let finalVerification = provisionalVerif;

  const inEntailmentScope =
    provisionalEval.tier === 'strong_yes' ||
    provisionalEval.tier === 'worth_a_call' ||
    provisionalEval.tier === 'needs_human_check';

  if (inEntailmentScope) {
    const claims = selectEntailmentClaims({
      scorecard,
      resumeText: effectiveText,
      criteriaEvals: normalizedLlm.criteria,
      provisionalVerification: provisionalVerif,
    });

    if (claims.length > 0) {
      // Pass 2: Blind entailment verification (<= 6 claims, zero score/rationale/name).
      const pass2 = await generateStructuredObject({
        tier: 'fast',
        stage: 'entail',
        schema: EntailLLMOutputSchema,
        schemaName: 'blind_claim_entailment',
        instructions: ENTAIL_SYSTEM_INSTRUCTIONS,
        prompt: buildEntailUserPrompt(claims),
        promptVersion: ENTAIL_PROMPT_VERSION,
        timeoutMs: PASS2_TIMEOUT_MS,
        deadlineAtMs: routeDeadlineAtMs,
        env,
        modelsOverride: params.modelsOverride,
        generateTextFn: params.generateTextFn,
        skipDailyBudget: params.skipDailyBudget,
      });

      if (!pass2.ok) {
        return pass2;
      }
      traces.push(pass2.trace);
      finalVerification = applyEntailmentResults(provisionalVerif, pass2.output);
    }
  }

  const consistency = checkInternalConsistency({
    resumeText: effectiveText,
    claimedExpertSkills: normalizedLlm.claimedExpertSkills,
    roles: normalizedLlm.roles,
    directiveHits: effectiveDirectiveHits,
    asOf,
  });

  const links = extractCandidateLinks(effectiveText, finalVerification);

  const responseData = ScoreResponseDataSchema.parse({
    llm: normalizedLlm,
    verification: finalVerification,
    consistency,
    links,
    missingCriterionIds,
  });

  if (!params.skipCache) {
    scoreCache.set(cacheKey, {
      data: responseData,
      stages: traces
        .filter(
          (t): t is TraceStage & { stage: 'score' | 'entail' } =>
            t.stage === 'score' || t.stage === 'entail',
        )
        .map((t) => ({
          stage: t.stage,
          model: t.model,
          promptVersion: t.promptVersion,
        })),
    });
  }

  return {
    ok: true,
    data: responseData,
    trace: traces,
  };
}
