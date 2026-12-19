import { evaluateCandidate, type CriterionScoreBreakdown } from '@/lib/engine/score';
import type {
  ArtifactVerdict,
  CriterionEval,
  CriterionVerification,
  Entailment,
  QuoteState,
  Scorecard,
} from '@/lib/schemas';

export type FormattedProofChips = {
  span: '✓ span' | '⚠ unverified' | null;
  entailment: 'entails' | 'partial' | 'unchecked' | 'weak' | null;
  artifact: 'artifact ✓' | 'claim only' | '✗ contradiction' | null;
};

export type TopEvidenceItem = {
  criterionId: string;
  criterionName: string;
  weight: number;
  rawScore: number;
  effectiveScore: number;
  evidenceQuality: number;
  evidenceProduct: number;
  quote: string;
  quoteState: QuoteState;
  entailment: Entailment;
  artifact: ArtifactVerdict;
  isWarning: boolean;
  chips: FormattedProofChips;
};

const ENTAILMENT_TIE_ORDER: Record<Entailment, number> = {
  entails: 0,
  partial: 1,
  unchecked: 2,
  weak_or_unrelated: 3,
  no_evidence: 4,
};

/**
 * Formats uniform proof chips per docs/03-spec.md §7:
 * - `✓ span` / `⚠ unverified`
 * - `entails` / `partial` / `unchecked` / `weak`
 * - `artifact ✓` / `claim only` / `✗ contradiction`
 */
export function formatProofChips(
  verification: Pick<CriterionVerification, 'quoteState' | 'entailment' | 'artifact'>,
): FormattedProofChips {
  const span: FormattedProofChips['span'] =
    verification.quoteState === 'verified_span'
      ? '✓ span'
      : verification.quoteState === 'unverified'
        ? '⚠ unverified'
        : null;

  const entailment: FormattedProofChips['entailment'] =
    verification.entailment === 'entails'
      ? 'entails'
      : verification.entailment === 'partial'
        ? 'partial'
        : verification.entailment === 'unchecked'
          ? 'unchecked'
          : verification.entailment === 'weak_or_unrelated'
            ? 'weak'
            : null;

  const artifact: FormattedProofChips['artifact'] =
    verification.artifact === 'verified_in_artifact'
      ? 'artifact ✓'
      : verification.artifact === 'claim_only'
        ? 'claim only'
        : verification.artifact === 'contradiction'
          ? '✗ contradiction'
          : null;

  return { span, entailment, artifact };
}

/**
 * Selects up to 3 evidence lines for Decision-Story Beat 3 per docs/03-spec.md §3.9:
 * - Sort verified non-flagged quotes by `w_i * s'_i * q_i` desc, tie-break `entails > partial > unchecked`, then `criterionId`.
 * - If fewer than 3 verified quotes exist, fill remaining slots honestly with unverified or flagged non-empty quotes marked `isWarning: true`.
 */
export function selectTopEvidence(params: {
  scorecard: Scorecard;
  criteriaEvals: ReadonlyArray<CriterionEval>;
  verification: ReadonlyArray<CriterionVerification>;
  weightsOverride?: Record<string, number> | null;
  limit?: number;
}): TopEvidenceItem[] {
  const limit = params.limit ?? 3;
  const evaluation = evaluateCandidate({
    candidateId: 'evidence-eval',
    scorecard: params.scorecard,
    criteriaEvals: params.criteriaEvals,
    verification: params.verification,
    weightsOverride: params.weightsOverride ?? undefined,
  });

  const breakdownById = new Map<string, CriterionScoreBreakdown>(
    evaluation.perCriterion.map((b) => [b.criterionId, b] as const),
  );
  const evalById = new Map(
    params.criteriaEvals.map((e) => [e.criterionId, e] as const),
  );
  const verifById = new Map(
    params.verification.map((v) => [v.criterionId, v] as const),
  );

  const verifiedItems: TopEvidenceItem[] = [];
  const warningItems: TopEvidenceItem[] = [];

  for (const criterion of params.scorecard.criteria) {
    const evalItem = evalById.get(criterion.id);
    const verif = verifById.get(criterion.id);
    const breakdown = breakdownById.get(criterion.id);
    if (!evalItem || !verif || !breakdown) continue;

    const trimmedQuote = evalItem.quote.trim();
    if (trimmedQuote.length === 0) continue;

    const isFlagged =
      verif.quoteState !== 'verified_span' ||
      verif.entailment === 'weak_or_unrelated' ||
      verif.entailment === 'no_evidence' ||
      verif.artifact === 'contradiction';

    const evidenceProduct =
      breakdown.weight * breakdown.effectiveScore * breakdown.evidenceQuality;

    const item: TopEvidenceItem = {
      criterionId: criterion.id,
      criterionName: criterion.name,
      weight: breakdown.weight,
      rawScore: breakdown.rawScore,
      effectiveScore: breakdown.effectiveScore,
      evidenceQuality: breakdown.evidenceQuality,
      evidenceProduct,
      quote: trimmedQuote,
      quoteState: verif.quoteState,
      entailment: verif.entailment,
      artifact: verif.artifact,
      isWarning: isFlagged,
      chips: formatProofChips(verif),
    };

    if (isFlagged) {
      warningItems.push(item);
    } else {
      verifiedItems.push(item);
    }
  }

  verifiedItems.sort((a, b) => {
    if (Math.abs(b.evidenceProduct - a.evidenceProduct) > 1e-9) {
      return b.evidenceProduct - a.evidenceProduct;
    }
    const entailDiff =
      ENTAILMENT_TIE_ORDER[a.entailment] - ENTAILMENT_TIE_ORDER[b.entailment];
    if (entailDiff !== 0) return entailDiff;
    return a.criterionId.localeCompare(b.criterionId);
  });

  warningItems.sort((a, b) => {
    if (b.weight !== a.weight) return b.weight - a.weight;
    if (b.rawScore !== a.rawScore) return b.rawScore - a.rawScore;
    return a.criterionId.localeCompare(b.criterionId);
  });

  return [...verifiedItems, ...warningItems].slice(0, limit);
}
