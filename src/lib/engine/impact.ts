import { evaluateCandidate, type CriterionScoreBreakdown } from '@/lib/engine/score';
import type {
  ArtifactVerdict,
  CriterionEval,
  CriterionVerification,
  Entailment,
  QuoteState,
  Scorecard,
} from '@/lib/schemas';

export type ImpactNodeStatus = 'evidenced' | 'plausible' | 'unproven';

export type ImpactNodeQuote = {
  criterionId: string;
  criterionName: string;
  quote: string;
  quoteState: QuoteState;
  entailment: Entailment;
  artifact: ArtifactVerdict;
  effectiveScore: number;
  evidenceQuality: number;
};

export type ImpactNodeResult = {
  id: string;
  label: string;
  workflow: string;
  criterionIds: string[];
  score: number;
  status: ImpactNodeStatus;
  verifiedQuotes: ImpactNodeQuote[];
};

/**
 * Computes Impact Map node statuses strictly per docs/03-spec.md §3.10 (zero LLM calls).
 * - If Σw over linked criteria L > 0: m_n = Σ(w_i * s'_i) / (3 * Σw_i)
 * - If Σw = 0 (all pure gates): unweighted mean Σ(s'_i) / (3 * |L|)
 * - evidenced: m_n >= 0.67 and ∃i∈L with q_i >= 0.8
 * - plausible: m_n >= 0.33 or ∃i∈L with raw s_i >= 2 and q_i > 0
 * - unproven: otherwise
 */
export function computeImpactMap(params: {
  scorecard: Scorecard;
  criteriaEvals: ReadonlyArray<CriterionEval>;
  verification: ReadonlyArray<CriterionVerification>;
  weightsOverride?: Record<string, number> | null;
}): ImpactNodeResult[] {
  const evaluation = evaluateCandidate({
    candidateId: 'impact-eval',
    scorecard: params.scorecard,
    criteriaEvals: params.criteriaEvals,
    verification: params.verification,
    weightsOverride: params.weightsOverride ?? undefined,
  });

  const breakdownById = new Map<string, CriterionScoreBreakdown>(
    evaluation.perCriterion.map((b) => [b.criterionId, b] as const),
  );
  const criterionById = new Map(
    params.scorecard.criteria.map((c) => [c.id, c] as const),
  );
  const evalById = new Map(
    params.criteriaEvals.map((e) => [e.criterionId, e] as const),
  );
  const verifById = new Map(
    params.verification.map((v) => [v.criterionId, v] as const),
  );

  return params.scorecard.impactNodes.map((node) => {
    const linked = node.criterionIds
      .map((id) => breakdownById.get(id))
      .filter((b): b is CriterionScoreBreakdown => b !== undefined);

    const totalWeight = linked.reduce((sum, b) => sum + b.weight, 0);
    let score = 0;
    if (linked.length > 0) {
      if (totalWeight > 0) {
        const weightedEffective = linked.reduce(
          (sum, b) => sum + b.weight * b.effectiveScore,
          0,
        );
        score = weightedEffective / (3 * totalWeight);
      } else {
        const unweightedEffective = linked.reduce(
          (sum, b) => sum + b.effectiveScore,
          0,
        );
        score = unweightedEffective / (3 * linked.length);
      }
    }

    const hasStrongQuality = linked.some((b) => b.evidenceQuality >= 0.8);
    const hasPlausibleRaw = linked.some(
      (b) => b.rawScore >= 2 && b.evidenceQuality > 0,
    );

    let status: ImpactNodeStatus;
    if (score >= 0.67 && hasStrongQuality) {
      status = 'evidenced';
    } else if (score >= 0.33 || hasPlausibleRaw) {
      status = 'plausible';
    } else {
      status = 'unproven';
    }

    const verifiedQuotes: ImpactNodeQuote[] = [];
    for (const cid of node.criterionIds) {
      const criterion = criterionById.get(cid);
      const evalItem = evalById.get(cid);
      const verif = verifById.get(cid);
      const breakdown = breakdownById.get(cid);
      if (
        !criterion ||
        !evalItem ||
        !verif ||
        !breakdown ||
        verif.quoteState !== 'verified_span' ||
        evalItem.quote.trim().length === 0
      ) {
        continue;
      }

      verifiedQuotes.push({
        criterionId: cid,
        criterionName: criterion.name,
        quote: evalItem.quote,
        quoteState: verif.quoteState,
        entailment: verif.entailment,
        artifact: verif.artifact,
        effectiveScore: breakdown.effectiveScore,
        evidenceQuality: breakdown.evidenceQuality,
      });
    }

    return {
      id: node.id,
      label: node.label,
      workflow: node.workflow,
      criterionIds: [...node.criterionIds],
      score,
      status,
      verifiedQuotes,
    };
  });
}
