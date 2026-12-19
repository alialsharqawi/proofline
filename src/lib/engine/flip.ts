import {
  evaluateCandidate,
  rankCandidates,
  TIER_ORDER,
} from '@/lib/engine/score';
import type {
  CandidateTier,
  CriterionEval,
  CriterionVerification,
  Scorecard,
} from '@/lib/schemas';

export type FlipCandidateInput = {
  candidateId: string;
  criteriaEvals: ReadonlyArray<CriterionEval>;
  verification: ReadonlyArray<CriterionVerification>;
  parseQuality?: 'ok' | 'warn' | 'fail';
  duplicateOf?: string | null;
};

export type FlipCondition = {
  criterionId: string;
  criterionName: string;
  criterionWeight: number;
  currentRank: number;
  newRank: number;
  currentTier: CandidateTier;
  newTier: CandidateTier;
  tierImproved: boolean;
  newFit: number;
  newCoverage: number;
  copy: string;
};

/**
 * Computes the single highest-leverage Flip Condition for a borderline candidate
 * strictly per docs/03-spec.md §3.11 (reuses `evaluateCandidate` and `rankCandidates`).
 */
export function computeFlipCondition(params: {
  candidateId: string;
  scorecard: Scorecard;
  candidates: ReadonlyArray<FlipCandidateInput>;
  weightsOverride?: Record<string, number> | null;
}): FlipCondition | null {
  const weightsOverride = params.weightsOverride ?? undefined;

  const baseEvaluations = params.candidates.map((cand) =>
    evaluateCandidate({
      candidateId: cand.candidateId,
      scorecard: params.scorecard,
      criteriaEvals: cand.criteriaEvals,
      verification: cand.verification,
      parseQuality: cand.parseQuality ?? 'ok',
      duplicateOf: cand.duplicateOf ?? null,
      weightsOverride,
    }),
  );

  const baseRanked = rankCandidates(baseEvaluations);
  const targetRanked = baseRanked.find((r) => r.candidateId === params.candidateId);
  const targetInput = params.candidates.find(
    (c) => c.candidateId === params.candidateId,
  );
  if (!targetRanked || !targetInput) {
    return null;
  }

  // Skip candidates with any confirmed fail dealbreaker gate.
  if (Object.values(targetRanked.gateStates).includes('fail')) {
    return null;
  }

  // Borderline scope: tier ∈ {worth_a_call, needs_human_check} or rank 3..10.
  const isBorderline =
    targetRanked.tier === 'worth_a_call' ||
    targetRanked.tier === 'needs_human_check' ||
    (targetRanked.rank >= 3 && targetRanked.rank <= 10);
  if (!isBorderline) {
    return null;
  }

  const breakdownById = new Map(
    targetRanked.perCriterion.map((b) => [b.criterionId, b] as const),
  );

  // U = { i : w_i > 0 or dealbreaker, s'_i < 3, q_i < 1 }
  const eligibleCriteria = params.scorecard.criteria.filter((criterion) => {
    const breakdown = breakdownById.get(criterion.id);
    if (!breakdown) return false;
    const isActive = breakdown.weight > 0 || criterion.dealbreaker;
    return (
      isActive &&
      breakdown.effectiveScore < 3 &&
      breakdown.evidenceQuality < 1
    );
  });

  if (eligibleCriteria.length === 0) {
    return null;
  }

  let best: {
    criterionId: string;
    criterionName: string;
    weight: number;
    newRank: number;
    newTier: CandidateTier;
    newFit: number;
    newCoverage: number;
  } | null = null;

  for (const criterion of eligibleCriteria) {
    const breakdown = breakdownById.get(criterion.id)!;

    // Build hypothetical x^(i) with s'_i = 3, q_i = 1, E_i = 'entails'
    // (clearing any unknown gate, downgrade trigger, or artifact contradiction on i).
    const existingEval = targetInput.criteriaEvals.find(
      (e) => e.criterionId === criterion.id,
    );
    const hypotheticalEvalItem: CriterionEval = {
      criterionId: criterion.id,
      score: 3,
      evidenceState: 'present',
      quote:
        existingEval && existingEval.quote.trim().length > 0
          ? existingEval.quote
          : 'Verified during 10-minute screen.',
      evidenceStrength: 'concrete_scope_or_metric',
      rationale: existingEval?.rationale ?? 'Hypothetical screen confirmation.',
    };

    const nextEvals: CriterionEval[] = existingEval
      ? targetInput.criteriaEvals.map((e) =>
          e.criterionId === criterion.id ? hypotheticalEvalItem : e,
        )
      : [...targetInput.criteriaEvals, hypotheticalEvalItem];

    const existingVerif = targetInput.verification.find(
      (v) => v.criterionId === criterion.id,
    );
    const hypotheticalVerifItem: CriterionVerification = {
      criterionId: criterion.id,
      quoteState: 'verified_span',
      span: existingVerif?.span ?? { start: 0, end: 1, similarity: 1 },
      entailment: 'entails',
      entailmentReason: 'Hypothetical screen verification.',
      strength: 'concrete_scope_or_metric',
      artifact:
        existingVerif?.artifact === 'contradiction'
          ? 'none'
          : (existingVerif?.artifact ?? 'none'),
    };

    const nextVerif: CriterionVerification[] = existingVerif
      ? targetInput.verification.map((v) =>
          v.criterionId === criterion.id ? hypotheticalVerifItem : v,
        )
      : [...targetInput.verification, hypotheticalVerifItem];

    const hypTargetEval = evaluateCandidate({
      candidateId: targetInput.candidateId,
      scorecard: params.scorecard,
      criteriaEvals: nextEvals,
      verification: nextVerif,
      parseQuality: targetInput.parseQuality ?? 'ok',
      duplicateOf: targetInput.duplicateOf ?? null,
      weightsOverride,
    });

    const hypPool = baseEvaluations.map((ev) =>
      ev.candidateId === targetInput.candidateId ? hypTargetEval : ev,
    );
    const hypRanked = rankCandidates(hypPool);
    const hypTargetRanked = hypRanked.find(
      (r) => r.candidateId === targetInput.candidateId,
    );
    if (!hypTargetRanked) continue;

    if (
      best === null ||
      hypTargetRanked.rank < best.newRank ||
      (hypTargetRanked.rank === best.newRank &&
        breakdown.weight > best.weight) ||
      (hypTargetRanked.rank === best.newRank &&
        breakdown.weight === best.weight &&
        criterion.id.localeCompare(best.criterionId) < 0)
    ) {
      best = {
        criterionId: criterion.id,
        criterionName: criterion.name,
        weight: breakdown.weight,
        newRank: hypTargetRanked.rank,
        newTier: hypTargetRanked.tier,
        newFit: hypTargetRanked.displayFit,
        newCoverage: hypTargetRanked.displayCoverage,
      };
    }
  }

  if (!best) return null;

  const tierImproved =
    TIER_ORDER[best.newTier] < TIER_ORDER[targetRanked.tier];
  const hasRankGain = best.newRank < targetRanked.rank;

  if (!hasRankGain || !(best.newRank <= 5 || tierImproved)) {
    return null;
  }

  return {
    criterionId: best.criterionId,
    criterionName: best.criterionName,
    criterionWeight: best.weight,
    currentRank: targetRanked.rank,
    newRank: best.newRank,
    currentTier: targetRanked.tier,
    newTier: best.newTier,
    tierImproved,
    newFit: best.newFit,
    newCoverage: best.newCoverage,
    copy: `#${targetRanked.rank} → #${best.newRank} if "${best.criterionName}" scores 3 in a 10-min screen`,
  };
}
