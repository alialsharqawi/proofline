import {
  ScreenKitSchema,
  type ApprovedEvidenceItem,
  type CriterionEval,
  type CriterionVerification,
  type Scorecard,
  type ScreenKit,
  type ScreenKitFlip,
  type ScreenKitLLMOutput,
  type ScreenKitQuestion,
} from '../schemas.ts';
import { normalizeGreetingName } from './not-selected.ts';

const METRIC_RE_LOCAL =
  /(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?\s?(?:%|(?:x|k|m|users|clients|leads|hours|hrs|ms|requests|workflows)\b)|\$\s?\d/i;

function clip(value: string, maxLen: number, fallback = ''): string {
  const cleaned = value.replace(/\s+/g, ' ').trim();
  if (cleaned.length === 0) return fallback;
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

/**
 * Deterministic key used by the client store and recorded demo fixtures so
 * slider/pairwise calibration that changes `flip.criterionId` (or re-locking a
 * modified scorecard hash) never serves a stale Q1.
 */
export function buildScreenKitStoreKey(
  candidateId: string,
  scorecardHash: string,
  flipCriterionId: string | null,
): string {
  return `${candidateId}:${scorecardHash}:${flipCriterionId ?? 'no_flip'}`;
}

export function filterApprovedEvidence(
  items: ReadonlyArray<ApprovedEvidenceItem>,
): ApprovedEvidenceItem[] {
  return items
    .filter(
      (item) =>
        item.quote.trim().length > 0 &&
        item.quoteState === 'verified_span' &&
        item.entailment !== 'weak_or_unrelated' &&
        item.entailment !== 'no_evidence' &&
        item.artifact !== 'contradiction' &&
        item.effectiveScore >= 1,
    )
    .slice(0, 8)
    .map((item) => ({
      ...item,
      criterionName: clip(item.criterionName, 60, item.criterionId),
      quote: clip(item.quote, 300),
    }));
}

/**
 * Builds `ApprovedEvidenceItem[]` strictly from verified, non-contradicted
 * `s'_i >= 1` quotes. Never includes raw resume text, `whyLine`, `rationale`,
 * unverified quotes, or gap criteria.
 */
export function buildApprovedEvidence(params: {
  scorecard: Scorecard;
  criteriaEvals: ReadonlyArray<CriterionEval>;
  verification: ReadonlyArray<CriterionVerification>;
}): ApprovedEvidenceItem[] {
  const evalById = new Map(
    params.criteriaEvals.map((e) => [e.criterionId, e] as const),
  );
  const verifById = new Map(
    params.verification.map((v) => [v.criterionId, v] as const),
  );

  const items: ApprovedEvidenceItem[] = [];

  for (const criterion of params.scorecard.criteria) {
    const ev = evalById.get(criterion.id);
    const vf = verifById.get(criterion.id);
    if (!ev || !vf) continue;

    const quote = ev.quote.trim();
    if (
      quote.length === 0 ||
      ev.evidenceState !== 'present' ||
      vf.quoteState !== 'verified_span' ||
      vf.entailment === 'weak_or_unrelated' ||
      vf.entailment === 'no_evidence' ||
      vf.artifact === 'contradiction'
    ) {
      continue;
    }

    const strength =
      vf.artifact === 'verified_in_artifact'
        ? 'artifact_verified'
        : ev.evidenceStrength === 'concrete_scope_or_metric' ||
            METRIC_RE_LOCAL.test(quote)
          ? 'concrete_scope_or_metric'
          : 'buzzword_only';

    const effectiveScore =
      strength === 'buzzword_only' ? Math.min(ev.score, 1) : ev.score;
    if (effectiveScore < 1) continue;

    items.push({
      criterionId: criterion.id,
      criterionName: clip(criterion.name, 60, criterion.id),
      quote: clip(quote, 300),
      effectiveScore,
      quoteState: vf.quoteState,
      entailment: vf.entailment,
      artifact: vf.artifact,
    });
  }

  return items;
}

function resolveCriterionId(
  rawId: string,
  validIds: Set<string>,
  fallbackId: string,
): string {
  const cleaned = rawId.trim().toUpperCase();
  if (validIds.has(cleaned)) return cleaned;
  const match = /C[1-8]/.exec(cleaned);
  if (match && validIds.has(match[0])) return match[0];
  return fallbackId;
}

function buildFallbackQuestion(
  scorecard: Scorecard,
  criterionId: string,
  isFlip: boolean,
): ScreenKitQuestion {
  const crit = scorecard.criteria.find((c) => c.id === criterionId);
  const name = crit?.name ?? criterionId;
  const anchor3 = crit?.anchors.a3 ?? 'Concrete end-to-end production ownership.';

  const text = isFlip
    ? clip(
        `Walk through your most concrete recent example of "${name}"—what you built directly, its scope, and how you validated it.`,
        220,
      )
    : clip(
        `Share one production example showing "${name}", including key trade-offs and what you personally shipped.`,
        220,
      );

  return {
    text,
    criterionId,
    listenFor: clip(anchor3, 160, 'Concrete scope, ownership, and verification.'),
  };
}

function buildFallbackOutreach(
  displayName: string,
  scorecard: Scorecard,
  approvedEvidence: ReadonlyArray<ApprovedEvidenceItem>,
): string {
  const greetingName = normalizeGreetingName(displayName);
  const topEvidence = [...approvedEvidence].sort(
    (a, b) => b.effectiveScore - a.effectiveScore,
  )[0];

  if (topEvidence) {
    return clip(
      `Hi ${greetingName},\n\nThanks for applying for the ${scorecard.roleTitle} role. Your note on ${topEvidence.criterionName} stood out to our team.\n\nWe'd love to invite you to a brief 20-minute intro screen to walk through how you approach this work and answer your questions about the team. Please share two times that work for you this week.\n\nBest regards,\nThe Hiring Team`,
      900,
    );
  }

  return clip(
    `Hi ${greetingName},\n\nThanks for applying for the ${scorecard.roleTitle} role. We'd love to invite you to a brief 20-minute intro screen to learn more about your recent hands-on work and share details about the team.\n\nPlease share two times that work for you this week.\n\nBest regards,\nThe Hiring Team`,
    900,
  );
}

/**
 * Enforces strict ScreenKit bounds and deterministically guarantees
 * `questions[0].criterionId === flip.criterionId` whenever `flip !== null`.
 */
export function normalizeScreenKit(
  raw: ScreenKitLLMOutput,
  ctx: {
    scorecard: Scorecard;
    displayName: string;
    approvedEvidence: ReadonlyArray<ApprovedEvidenceItem>;
    flip: ScreenKitFlip | null;
    openCriteria: ReadonlyArray<string>;
  },
): ScreenKit {
  const { scorecard, displayName, approvedEvidence, flip, openCriteria } = ctx;
  const validIds = new Set(scorecard.criteria.map((c) => c.id));
  const fallbackCritId = scorecard.criteria[0]!.id;

  const cleanedQuestions: ScreenKitQuestion[] = raw.questions
    .filter((q) => q.text.trim().length > 0)
    .map((q) => ({
      text: clip(q.text, 220),
      criterionId: resolveCriterionId(q.criterionId, validIds, fallbackCritId),
      listenFor: clip(
        q.listenFor,
        160,
        'Specific shipped scope, trade-offs, and verification.',
      ),
    }));

  const ordered: ScreenKitQuestion[] = [];

  if (flip && validIds.has(flip.criterionId)) {
    const matchIdx = cleanedQuestions.findIndex(
      (q) => q.criterionId === flip.criterionId,
    );
    if (matchIdx >= 0) {
      ordered.push(cleanedQuestions[matchIdx]!);
      cleanedQuestions.splice(matchIdx, 1);
    } else {
      ordered.push(buildFallbackQuestion(scorecard, flip.criterionId, true));
    }
  }

  for (const q of cleanedQuestions) {
    if (ordered.length >= 3) break;
    ordered.push(q);
  }

  const backfillIds = [
    ...openCriteria.filter((id) => validIds.has(id)),
    ...scorecard.criteria
      .slice()
      .sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id))
      .map((c) => c.id),
  ];
  for (const cid of backfillIds) {
    if (ordered.length >= 3) break;
    if (ordered.some((q) => q.criterionId === cid)) continue;
    ordered.push(buildFallbackQuestion(scorecard, cid, false));
  }
  while (ordered.length < 3) {
    ordered.push(buildFallbackQuestion(scorecard, fallbackCritId, false));
  }

  const rawDraft = raw.outreachDraft.trim();
  const outreachDraft =
    rawDraft.length > 0
      ? clip(rawDraft, 900)
      : buildFallbackOutreach(displayName, scorecard, approvedEvidence);

  return ScreenKitSchema.parse({
    questions: ordered.slice(0, 3),
    outreachDraft,
  });
}
