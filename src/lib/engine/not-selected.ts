import type { ArtifactVerdict, Entailment, QuoteState } from '../schemas.ts';

export type NotSelectedCriterionInput = {
  criterionId: string;
  criterionName: string;
  weight: number;
  dealbreaker: boolean;
  effectiveScore: number;
  quoteState: QuoteState;
  entailment: Entailment;
  artifact: ArtifactVerdict;
};

/**
 * Intentionally excludes `whyLine`, `rationale`, tier labels, numeric scores,
 * missing criteria, raw quotes, and gate failures/unknowns so zero-gap safety
 * is enforced by type construction as well as runtime logic.
 */
export type NotSelectedInput = {
  roleTitle: string;
  displayName: string;
  criteria: ReadonlyArray<NotSelectedCriterionInput>;
};

export type NotSelectedDraft = {
  greetingName: string;
  selectedStrengthCriterionId: string | null;
  selectedStrengthCriterionName: string | null;
  message: string;
};

const HONORIFIC_RE = /^(?:dr|mr|mrs|ms|mx|prof)\.?$/i;

const ENTAILMENT_PRIORITY: Record<Entailment, number> = {
  entails: 0,
  partial: 1,
  unchecked: 2,
  weak_or_unrelated: 3,
  no_evidence: 4,
};

function titleCaseToken(token: string): string {
  return token
    .toLowerCase()
    .replace(/(^|['’-])([a-z])/g, (_, sep: string, ch: string) => {
      return `${sep}${ch.toUpperCase()}`;
    });
}

/**
 * Normalizes extracted display names (including ALL-CAPS or titled names like
 * `"CAMILA VEGA"` or `"Dr. Arjun Mehta"`) into a natural first-name salutation.
 */
export function normalizeGreetingName(displayName: string): string {
  const cleaned = displayName.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'there';

  const parts = cleaned
    .split(' ')
    .map((p) => p.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, ''))
    .filter((p) => p.length > 0);

  if (parts.length === 0) return 'there';

  const first = parts.find((p) => !HONORIFIC_RE.test(p)) ?? parts[0]!;
  const isAllCaps = first === first.toUpperCase() && first !== first.toLowerCase();
  const isAllLower = first === first.toLowerCase() && first !== first.toUpperCase();

  if (isAllCaps || isAllLower) {
    return titleCaseToken(first);
  }
  return first;
}

function isQualifyingStrength(item: NotSelectedCriterionInput): boolean {
  return (
    item.weight > 0 &&
    !item.dealbreaker &&
    item.quoteState === 'verified_span' &&
    item.entailment !== 'weak_or_unrelated' &&
    item.entailment !== 'no_evidence' &&
    item.artifact !== 'contradiction' &&
    item.effectiveScore >= 2
  );
}

/**
 * Pure deterministic client-side `Not Selected` template ($0, 0 LLM calls).
 * Selects at most 1 verified non-gate strength and never reads or emits
 * gap, weakness, score, tier, unverified quote, or dealbreaker gate details.
 */
export function composeNotSelectedMessage(
  input: NotSelectedInput,
): NotSelectedDraft {
  const greetingName = normalizeGreetingName(input.displayName);
  const roleTitle = input.roleTitle.replace(/\s+/g, ' ').trim() || 'this';

  const qualifying = input.criteria
    .filter(isQualifyingStrength)
    .sort((a, b) => {
      const aArtifact = a.artifact === 'verified_in_artifact' ? 1 : 0;
      const bArtifact = b.artifact === 'verified_in_artifact' ? 1 : 0;
      if (bArtifact !== aArtifact) return bArtifact - aArtifact;
      const scoreProdA = a.weight * a.effectiveScore;
      const scoreProdB = b.weight * b.effectiveScore;
      if (scoreProdB !== scoreProdA) return scoreProdB - scoreProdA;
      const entailDiff =
        ENTAILMENT_PRIORITY[a.entailment] - ENTAILMENT_PRIORITY[b.entailment];
      if (entailDiff !== 0) return entailDiff;
      return a.criterionId.localeCompare(b.criterionId);
    });

  const best = qualifying[0] ?? null;
  const strengthName = best
    ? best.criterionName.replace(/\s+/g, ' ').trim().replace(/[.]+$/, '')
    : null;

  const paragraphs = [
    `Hi ${greetingName},`,
    `Thank you for taking the time to apply for the ${roleTitle} role. After reviewing applications for this opening, we won't be moving forward with your candidacy at this stage.`,
  ];

  if (strengthName) {
    paragraphs.push(
      `We appreciated seeing your background in ${strengthName}.`,
    );
  }

  paragraphs.push(
    "We'll keep your profile on file as new roles open up, and we wish you the best in your search.",
    'Best regards,\nThe Hiring Team',
  );

  return {
    greetingName,
    selectedStrengthCriterionId: best ? best.criterionId : null,
    selectedStrengthCriterionName: strengthName,
    message: paragraphs.join('\n\n'),
  };
}
