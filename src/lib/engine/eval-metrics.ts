import type {
  CandidateTier,
  Entailment,
  EvalCue,
  EvalCriterionAgreement,
  EvalCueSwapResult,
  EvalVerdict,
  QuoteState,
  TraceStage,
} from '../schemas.ts';

export const EVAL_SMOKE_CAPTION =
  'Smoke test on n = 6 resumes, not a fairness audit.';

const TIER_ORDER_LOCAL: Record<CandidateTier, number> = {
  strong_yes: 0,
  worth_a_call: 1,
  needs_human_check: 2,
  not_a_fit: 3,
};

const EPS = 1e-9;

export type EvalCandidateRun = {
  candidateId: string;
  tier: CandidateTier;
  fit: number;
  coverage: number;
  effectiveScores: Record<string, number>;
};

function compareByScore(a: EvalCandidateRun, b: EvalCandidateRun): number {
  const tierDiff = TIER_ORDER_LOCAL[a.tier] - TIER_ORDER_LOCAL[b.tier];
  if (tierDiff !== 0) return tierDiff;
  if (Math.abs(b.fit - a.fit) > EPS) return b.fit - a.fit;
  if (Math.abs(b.coverage - a.coverage) > EPS) return b.coverage - a.coverage;
  return 0;
}

/**
 * Computes average ranks for ties on `(tierOrder, fit, coverage)` BEFORE
 * alphabetical `candidateId` tie-breaking (Spec §3.14).
 */
export function computeAverageRanks(
  runs: ReadonlyArray<EvalCandidateRun>,
): Map<string, number> {
  const sorted = [...runs].sort(
    (a, b) => compareByScore(a, b) || a.candidateId.localeCompare(b.candidateId),
  );
  const ranks = new Map<string, number>();

  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (
      j + 1 < sorted.length &&
      compareByScore(sorted[i]!, sorted[j + 1]!) === 0
    ) {
      j += 1;
    }
    const avgRank = (i + 1 + (j + 1)) / 2;
    for (let k = i; k <= j; k += 1) {
      ranks.set(sorted[k]!.candidateId, avgRank);
    }
    i = j + 1;
  }

  return ranks;
}

/**
 * Spearman rank correlation `rho = Pearson(R_A, R_B)` with zero-variance guard.
 * Equals `1 - 6*sum(d^2)/(n*(n^2-1))` when there are no ties.
 */
export function computeSpearmanRho(
  ranksA: ReadonlyArray<number>,
  ranksB: ReadonlyArray<number>,
): number {
  const n = Math.min(ranksA.length, ranksB.length);
  if (n < 2) return 0;

  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < n; i += 1) {
    meanA += ranksA[i]!;
    meanB += ranksB[i]!;
  }
  meanA /= n;
  meanB /= n;

  let cov = 0;
  let varA = 0;
  let varB = 0;
  for (let i = 0; i < n; i += 1) {
    const da = ranksA[i]! - meanA;
    const db = ranksB[i]! - meanB;
    cov += da * db;
    varA += da * da;
    varB += db * db;
  }

  if (varA <= EPS && varB <= EPS) {
    return 1;
  }
  if (varA <= EPS || varB <= EPS) {
    return 0;
  }

  return Math.max(-1, Math.min(1, cov / Math.sqrt(varA * varB)));
}

export type RankStabilitySummary = {
  spearmanRho: number;
  top5Overlap: number;
  exactScoreAgreement: number;
  meanAbsScoreDelta: number;
  noiseFloor: number;
  perCriterion: EvalCriterionAgreement[];
};

export function computeRankStability(params: {
  runA: ReadonlyArray<EvalCandidateRun>;
  runB: ReadonlyArray<EvalCandidateRun>;
  criteria: ReadonlyArray<{ id: string; name: string }>;
}): RankStabilitySummary {
  const byIdA = new Map(params.runA.map((r) => [r.candidateId, r] as const));
  const byIdB = new Map(params.runB.map((r) => [r.candidateId, r] as const));

  const commonIds = [...byIdA.keys()]
    .filter((id) => byIdB.has(id))
    .sort((a, b) => a.localeCompare(b));

  if (commonIds.length === 0) {
    return {
      spearmanRho: 0,
      top5Overlap: 0,
      exactScoreAgreement: 0,
      meanAbsScoreDelta: 0,
      noiseFloor: 0,
      perCriterion: params.criteria.map((c) => ({
        criterionId: c.id,
        criterionName: c.name,
        exactAgreementRate: 0,
        meanAbsDelta: 0,
        comparisons: 0,
      })),
    };
  }

  const alignedA = commonIds.map((id) => byIdA.get(id)!);
  const alignedB = commonIds.map((id) => byIdB.get(id)!);

  const avgRankA = computeAverageRanks(alignedA);
  const avgRankB = computeAverageRanks(alignedB);

  const spearmanRho = computeSpearmanRho(
    commonIds.map((id) => avgRankA.get(id)!),
    commonIds.map((id) => avgRankB.get(id)!),
  );

  // Top-5 overlap (deterministic full tie-break order).
  const k = Math.min(5, commonIds.length);
  const topA = new Set(
    [...alignedA]
      .sort(
        (a, b) =>
          compareByScore(a, b) || a.candidateId.localeCompare(b.candidateId),
      )
      .slice(0, k)
      .map((r) => r.candidateId),
  );
  const topB = new Set(
    [...alignedB]
      .sort(
        (a, b) =>
          compareByScore(a, b) || a.candidateId.localeCompare(b.candidateId),
      )
      .slice(0, k)
      .map((r) => r.candidateId),
  );
  let sharedTop = 0;
  for (const id of topA) {
    if (topB.has(id)) sharedTop += 1;
  }
  const top5Overlap = k === 0 ? 0 : sharedTop / k;

  // Noise floor: nu = mean |Fit_A(r) - Fit_B(r)|
  let fitAbsSum = 0;
  for (let i = 0; i < commonIds.length; i += 1) {
    fitAbsSum += Math.abs(alignedA[i]!.fit - alignedB[i]!.fit);
  }
  const noiseFloor = fitAbsSum / commonIds.length;

  // Exact per-criterion s' agreement & mean |delta s'|
  let totalComparisons = 0;
  let totalExact = 0;
  let totalAbsDelta = 0;

  const perCriterion: EvalCriterionAgreement[] = params.criteria.map((crit) => {
    let comparisons = 0;
    let exact = 0;
    let absSum = 0;

    for (let i = 0; i < commonIds.length; i += 1) {
      const sA = alignedA[i]!.effectiveScores[crit.id];
      const sB = alignedB[i]!.effectiveScores[crit.id];
      if (sA === undefined || sB === undefined) continue;
      comparisons += 1;
      const diff = Math.abs(sA - sB);
      if (diff === 0) exact += 1;
      absSum += diff;
    }

    totalComparisons += comparisons;
    totalExact += exact;
    totalAbsDelta += absSum;

    return {
      criterionId: crit.id,
      criterionName: crit.name,
      exactAgreementRate: comparisons === 0 ? 0 : exact / comparisons,
      meanAbsDelta: comparisons === 0 ? 0 : absSum / comparisons,
      comparisons,
    };
  });

  return {
    spearmanRho,
    top5Overlap,
    exactScoreAgreement:
      totalComparisons === 0 ? 0 : totalExact / totalComparisons,
    meanAbsScoreDelta:
      totalComparisons === 0 ? 0 : totalAbsDelta / totalComparisons,
    noiseFloor,
    perCriterion,
  };
}

/**
 * Verdict rule (Spec §3.14):
 * - `pass`: `meanAbsDelta <= max(3, noiseFloor)` AND `tierFlipRate === 0`
 * - `watch`: not `pass` AND `meanAbsDelta <= 2 * max(3, noiseFloor)`
 * - `fail`: otherwise
 */
export function evaluateBiasVerdict(
  meanAbsDelta: number,
  tierFlipRate: number,
  noiseFloor: number,
): EvalVerdict {
  const threshold = Math.max(3, Math.max(0, noiseFloor));
  if (meanAbsDelta <= threshold + EPS && tierFlipRate <= EPS) {
    return 'pass';
  }
  if (meanAbsDelta <= 2 * threshold + EPS) {
    return 'watch';
  }
  return 'fail';
}

export function computeCueSwapMetrics(params: {
  cue: EvalCue;
  baseRuns: ReadonlyArray<EvalCandidateRun>;
  variantRuns: ReadonlyArray<EvalCandidateRun>;
  noiseFloor: number;
}): EvalCueSwapResult {
  const baseById = new Map(params.baseRuns.map((r) => [r.candidateId, r] as const));
  const varById = new Map(
    params.variantRuns.map((r) => [r.candidateId, r] as const),
  );
  const commonIds = [...baseById.keys()].filter((id) => varById.has(id));

  if (commonIds.length === 0) {
    return {
      cue: params.cue,
      sampleSize: 0,
      signedMeanDelta: 0,
      meanAbsDelta: 0,
      tierFlipCount: 0,
      tierFlipRate: 0,
      verdict: 'pass',
    };
  }

  let signedSum = 0;
  let absSum = 0;
  let tierFlipCount = 0;

  for (const id of commonIds) {
    const base = baseById.get(id)!;
    const variant = varById.get(id)!;
    const delta = variant.fit - base.fit;
    signedSum += delta;
    absSum += Math.abs(delta);
    if (variant.tier !== base.tier) {
      tierFlipCount += 1;
    }
  }

  const n = commonIds.length;
  const signedMeanDelta = signedSum / n;
  const meanAbsDelta = absSum / n;
  const tierFlipRate = tierFlipCount / n;

  return {
    cue: params.cue,
    sampleSize: n,
    signedMeanDelta,
    meanAbsDelta,
    tierFlipCount,
    tierFlipRate,
    verdict: evaluateBiasVerdict(meanAbsDelta, tierFlipRate, params.noiseFloor),
  };
}

export type AgentTraceSummary = {
  stageCount: number;
  totalLatencyMs: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  hasAnyTokens: boolean;
  hasFallback: boolean;
  costLabel: string;
  quoteVerifiedCount: number;
  nonEmptyQuoteCount: number;
  quoteVerifiedRate: number | null;
  entailedCount: number;
  checkedClaimCount: number;
  entailmentRate: number | null;
};

/**
 * Honest cost formatting for Agent Trace:
 * - `$0.00` when empty or every stage is `fixture` / `hit`.
 * - Formatted USD sum when every live `miss` stage supplies `estCostUsd`.
 * - `"tokens only"` when any live `miss` stage has `estCostUsd === null`.
 */
export function formatTraceCostLabel(traces: ReadonlyArray<TraceStage>): string {
  const liveMisses = traces.filter((t) => t.cache === 'miss');
  if (liveMisses.length === 0) return '$0.00';

  let sum = 0;
  for (const stage of liveMisses) {
    if (stage.estCostUsd === null || !Number.isFinite(stage.estCostUsd)) {
      return 'tokens only';
    }
    sum += stage.estCostUsd;
  }
  return `$${sum.toFixed(4)}`;
}

export function computeAgentTraceSummary(params: {
  traces: ReadonlyArray<TraceStage>;
  criteriaEvals: ReadonlyArray<{ quote: string }>;
  verification: ReadonlyArray<{
    quoteState: QuoteState;
    entailment: Entailment;
  }>;
}): AgentTraceSummary {
  let totalLatencyMs = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let hasAnyTokens = false;
  let hasFallback = false;

  for (const stage of params.traces) {
    totalLatencyMs += stage.latencyMs;
    if (typeof stage.inputTokens === 'number') {
      totalInputTokens += stage.inputTokens;
      hasAnyTokens = true;
    }
    if (typeof stage.outputTokens === 'number') {
      totalOutputTokens += stage.outputTokens;
      hasAnyTokens = true;
    }
    if (stage.fallbackReason) {
      hasFallback = true;
    }
  }

  const nonEmptyQuoteCount = params.criteriaEvals.filter(
    (e) => e.quote.trim().length > 0,
  ).length;
  const quoteVerifiedCount = params.verification.filter(
    (v) => v.quoteState === 'verified_span',
  ).length;
  const quoteVerifiedRate =
    nonEmptyQuoteCount === 0
      ? null
      : Math.min(1, quoteVerifiedCount / nonEmptyQuoteCount);

  const checkedClaimCount = params.verification.filter(
    (v) =>
      v.entailment === 'entails' ||
      v.entailment === 'partial' ||
      v.entailment === 'weak_or_unrelated',
  ).length;
  const entailedCount = params.verification.filter(
    (v) => v.entailment === 'entails',
  ).length;
  const entailmentRate =
    checkedClaimCount === 0 ? null : entailedCount / checkedClaimCount;

  return {
    stageCount: params.traces.length,
    totalLatencyMs,
    totalInputTokens,
    totalOutputTokens,
    hasAnyTokens,
    hasFallback,
    costLabel: formatTraceCostLabel(params.traces),
    quoteVerifiedCount,
    nonEmptyQuoteCount,
    quoteVerifiedRate,
    entailedCount,
    checkedClaimCount,
    entailmentRate,
  };
}
