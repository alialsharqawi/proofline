import { hasMetric, verifyQuote } from '@/lib/engine/quote';
import {
  ScoreOutputSchema,
  type ArtifactVerdict,
  type CandidateTier,
  type Criterion,
  type CriterionEval,
  type CriterionVerification,
  type DealbreakerGateStatus,
  type EntailInputClaim,
  type EntailLLMOutput,
  type Entailment,
  type EvidenceStrength,
  type Scorecard,
  type ScoreLLMOutput,
  type ScoreOutput,
} from '@/lib/schemas';

const MAX_ENTAILMENT_CLAIMS = 6;
const ENTAILMENT_CONTEXT_RADIUS = 300;

export const TIER_ORDER: Record<CandidateTier, number> = {
  strong_yes: 0,
  worth_a_call: 1,
  needs_human_check: 2,
  not_a_fit: 3,
};

function clip(value: string, maxLen: number, fallback = ''): string {
  const cleaned = value.replace(/\s+/g, ' ').trim();
  if (cleaned.length === 0) return fallback;
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

function normalizeRoleFamily(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return slug.length > 0 ? slug : 'general';
}

export function normalizeScoreLLMOutput(
  raw: ScoreLLMOutput,
  scorecard: Scorecard,
): {
  normalized: ScoreOutput;
  missingCriterionIds: string[];
} {
  const byId = new Map<string, ScoreLLMOutput['criteria'][number]>();
  for (const item of raw.criteria) {
    const key = item.criterionId.trim().toUpperCase();
    if (key.length > 0 && !byId.has(key)) {
      byId.set(key, item);
    }
  }

  const missingCriterionIds: string[] = [];
  const criteria: CriterionEval[] = scorecard.criteria.map((scCrit) => {
    const match = byId.get(scCrit.id);
    if (!match) {
      missingCriterionIds.push(scCrit.id);
      return {
        criterionId: scCrit.id,
        score: 0,
        evidenceState: 'absent',
        quote: '',
        evidenceStrength: 'none',
        rationale: 'Criterion omitted by model; defaulted to score 0.',
      };
    }

    const rawNumeric = Number.isFinite(match.score)
      ? Math.round(match.score)
      : 0;
    const clampedScore =
      match.evidenceState === 'absent' || match.evidenceState === 'contradicted'
        ? 0
        : Math.min(3, Math.max(0, rawNumeric));
    const trimmedQuote = match.quote.trim().slice(0, 300);

    const strength =
      trimmedQuote.length === 0
        ? 'none'
        : match.evidenceStrength === 'none'
          ? 'buzzword_only'
          : match.evidenceStrength;

    return {
      criterionId: scCrit.id,
      score: clampedScore,
      evidenceState:
        trimmedQuote.length === 0 && match.evidenceState === 'present'
          ? 'absent'
          : match.evidenceState,
      quote: trimmedQuote,
      evidenceStrength: strength,
      rationale: clip(
        match.rationale,
        240,
        'Evaluated against anchored scorecard criterion.',
      ),
    };
  });

  const seenSkills = new Set<string>();
  const claimedExpertSkills: string[] = [];
  for (const rawSkill of raw.claimedExpertSkills) {
    const cleaned = clip(rawSkill, 40);
    const lower = cleaned.toLowerCase();
    if (cleaned.length > 0 && !seenSkills.has(lower)) {
      seenSkills.add(lower);
      claimedExpertSkills.push(cleaned);
    }
    if (claimedExpertSkills.length >= 30) break;
  }

  const roles = raw.roles.slice(0, 12).map((r) => ({
    title: clip(r.title, 80, 'Unspecified Role'),
    org: clip(r.org, 80, 'Unspecified Organization'),
    start: r.start ? clip(r.start, 20) || null : null,
    end: r.end ? clip(r.end, 20) || null : null,
    fullTime: Boolean(r.fullTime),
  }));

  const rawYears = raw.candidate.yearsExperience;
  const yearsExperience =
    typeof rawYears === 'number' && Number.isFinite(rawYears) && rawYears >= 0
      ? Math.min(60, Math.round(rawYears * 10) / 10)
      : null;

  const normalized = ScoreOutputSchema.parse({
    candidate: {
      displayName: clip(raw.candidate.displayName, 80, 'Unnamed Candidate'),
      headline: clip(raw.candidate.headline, 120, 'Candidate'),
      yearsExperience,
      location: raw.candidate.location
        ? clip(raw.candidate.location, 80) || null
        : null,
      roleFamily: normalizeRoleFamily(raw.candidate.roleFamily),
    },
    criteria,
    roles,
    claimedExpertSkills,
    whyLine: clip(
      raw.whyLine,
      200,
      'Scored against locked anchored rubric criteria.',
    ),
  });

  return { normalized, missingCriterionIds };
}

export function deriveEvidenceStrength(
  llmStrength: CriterionEval['evidenceStrength'],
  quote: string,
  artifact: ArtifactVerdict,
): EvidenceStrength {
  if (artifact === 'verified_in_artifact') {
    return 'artifact_verified';
  }
  if (quote.trim().length === 0) {
    return 'none';
  }
  if (llmStrength === 'concrete_scope_or_metric' || hasMetric(quote)) {
    return 'concrete_scope_or_metric';
  }
  return 'buzzword_only';
}

/**
 * Builds provisional `CriterionVerification[]` right after Pass 1 using `verifyQuote`.
 * Every verified non-empty quote starts at `entailment: 'unchecked'`; unverified or
 * empty quotes start at `entailment: 'no_evidence'`.
 */
export function buildInitialVerifications(
  resumeText: string,
  criteriaEvals: ReadonlyArray<CriterionEval>,
): CriterionVerification[] {
  return criteriaEvals.map((ev) => {
    const qRes = verifyQuote(resumeText, ev.quote);
    const verified = qRes.quoteState === 'verified_span';
    const artifact: ArtifactVerdict = 'none';
    const strength = deriveEvidenceStrength(
      ev.evidenceStrength,
      ev.quote,
      artifact,
    );

    return {
      criterionId: ev.criterionId,
      quoteState: qRes.quoteState,
      span: qRes.span,
      entailment: verified ? 'unchecked' : 'no_evidence',
      entailmentReason: null,
      strength,
      artifact,
    };
  });
}

export function applyEntailmentResults(
  provisional: ReadonlyArray<CriterionVerification>,
  entailOutput: EntailLLMOutput,
): CriterionVerification[] {
  const byClaimId = new Map<
    string,
    { entailment: Entailment; reason: string }
  >();
  for (const item of entailOutput.results) {
    const key = item.claimId.trim().toUpperCase();
    if (!byClaimId.has(key)) {
      byClaimId.set(key, {
        entailment: item.entailment,
        reason: clip(item.reason, 160),
      });
    }
  }

  return provisional.map((verif) => {
    const hit = byClaimId.get(verif.criterionId);
    if (!hit || verif.quoteState !== 'verified_span') {
      return verif;
    }
    return {
      ...verif,
      entailment: hit.entailment,
      entailmentReason: hit.reason || null,
    };
  });
}

/**
 * Selects <= 6 blind entailment claims per spec §3.5 & §3.7:
 * - Includes all dealbreaker criteria that have a verified quote (whether supporting OR contradicted)
 * - Plus criteria with raw s_i >= 2 and verified quote
 * - Sorted by dealbreaker first, then highest weight, then criterion ID, capped at 6
 * - Blind: sends only requirement (name + description, or "Candidate does not meet: ..." for contradicted),
 *   verified quote, and +/-300 chars of surrounding context — NEVER score, rationale, or candidate name.
 */
export function selectEntailmentClaims(params: {
  scorecard: Scorecard;
  resumeText: string;
  criteriaEvals: ReadonlyArray<CriterionEval>;
  provisionalVerification: ReadonlyArray<CriterionVerification>;
}): EntailInputClaim[] {
  const evalById = new Map(
    params.criteriaEvals.map((e) => [e.criterionId, e] as const),
  );
  const verifById = new Map(
    params.provisionalVerification.map((v) => [v.criterionId, v] as const),
  );

  const eligible: Array<{
    criterion: Criterion;
    evalItem: CriterionEval;
    verif: CriterionVerification;
  }> = [];

  for (const criterion of params.scorecard.criteria) {
    const evalItem = evalById.get(criterion.id);
    const verif = verifById.get(criterion.id);
    if (!evalItem || !verif) continue;
    if (verif.quoteState !== 'verified_span' || !verif.span) continue;

    const qualifies = criterion.dealbreaker || evalItem.score >= 2;

    if (qualifies) {
      eligible.push({ criterion, evalItem, verif });
    }
  }

  eligible.sort((a, b) => {
    if (a.criterion.dealbreaker !== b.criterion.dealbreaker) {
      return a.criterion.dealbreaker ? -1 : 1;
    }
    if (b.criterion.weight !== a.criterion.weight) {
      return b.criterion.weight - a.criterion.weight;
    }
    return a.criterion.id.localeCompare(b.criterion.id);
  });

  return eligible.slice(0, MAX_ENTAILMENT_CLAIMS).map(({ criterion, evalItem, verif }) => {
    const baseReq = `${criterion.name}: ${criterion.description}`;
    const requirement =
      evalItem.evidenceState === 'contradicted'
        ? clip(`Candidate does not meet: ${baseReq}`, 300)
        : clip(baseReq, 300);

    const span = verif.span!;
    const ctxStart = Math.max(0, span.start - ENTAILMENT_CONTEXT_RADIUS);
    const ctxEnd = Math.min(
      params.resumeText.length,
      span.end + ENTAILMENT_CONTEXT_RADIUS,
    );
    const rawContext = params.resumeText
      .slice(ctxStart, ctxEnd)
      .replace(/\s+/g, ' ')
      .trim();
    const context = rawContext.slice(0, 700);

    return {
      claimId: criterion.id,
      requirement,
      quote: clip(evalItem.quote, 300),
      context,
    };
  });
}

export type CriterionScoreBreakdown = {
  criterionId: string;
  weight: number;
  priority: Criterion['priority'];
  dealbreaker: boolean;
  gateMin: number;
  rawScore: number;
  effectiveScore: number;
  evidenceQuality: number;
  forcedToZero: boolean;
  downgradeTriggered: boolean;
  gateStatus: DealbreakerGateStatus | null;
};

export type CandidateEvaluation = {
  candidateId: string;
  excluded: boolean;
  exclusionReason: 'duplicate' | 'parse_fail' | null;
  duplicateOf: string | null;
  parseQuality: 'ok' | 'warn' | 'fail';
  fit: number;
  coverage: number;
  upside: number;
  displayFit: number;
  displayCoverage: number;
  displayUpside: number;
  tier: CandidateTier | null;
  gateStates: Record<string, DealbreakerGateStatus>;
  downgradedCriterionIds: string[];
  perCriterion: CriterionScoreBreakdown[];
};

const ENTAILMENT_FACTORS: Record<Entailment, number> = {
  entails: 1,
  partial: 0.6,
  unchecked: 0.8,
  weak_or_unrelated: 0,
  no_evidence: 0,
};

const STRENGTH_FACTORS: Record<EvidenceStrength, number> = {
  artifact_verified: 1,
  concrete_scope_or_metric: 1,
  buzzword_only: 0.5,
  none: 0,
};

/**
 * Pure deterministic candidate evaluation implementing spec §3.3–§3.6.
 */
export function evaluateCandidate(params: {
  candidateId: string;
  scorecard: Scorecard;
  criteriaEvals: ReadonlyArray<CriterionEval>;
  verification: ReadonlyArray<CriterionVerification>;
  parseQuality?: 'ok' | 'warn' | 'fail';
  duplicateOf?: string | null;
  weightsOverride?: Record<string, number>;
}): CandidateEvaluation {
  const parseQuality = params.parseQuality ?? 'ok';
  const duplicateOf = params.duplicateOf ?? null;

  if (duplicateOf !== null) {
    return {
      candidateId: params.candidateId,
      excluded: true,
      exclusionReason: 'duplicate',
      duplicateOf,
      parseQuality,
      fit: 0,
      coverage: 0,
      upside: 0,
      displayFit: 0,
      displayCoverage: 0,
      displayUpside: 0,
      tier: null,
      gateStates: {},
      downgradedCriterionIds: [],
      perCriterion: [],
    };
  }

  if (parseQuality === 'fail') {
    return {
      candidateId: params.candidateId,
      excluded: true,
      exclusionReason: 'parse_fail',
      duplicateOf: null,
      parseQuality,
      fit: 0,
      coverage: 0,
      upside: 0,
      displayFit: 0,
      displayCoverage: 0,
      displayUpside: 0,
      tier: null,
      gateStates: {},
      downgradedCriterionIds: [],
      perCriterion: [],
    };
  }

  const evalById = new Map(
    params.criteriaEvals.map((e) => [e.criterionId, e] as const),
  );
  const verifById = new Map(
    params.verification.map((v) => [v.criterionId, v] as const),
  );

  const gateStates: Record<string, DealbreakerGateStatus> = {};
  const downgradedCriterionIds: string[] = [];
  const perCriterion: CriterionScoreBreakdown[] = [];

  let weightedEffectiveSum = 0;
  let weightedQualitySum = 0;
  let weightedUpsideGapSum = 0;

  for (const criterion of params.scorecard.criteria) {
    const weight =
      params.weightsOverride?.[criterion.id] !== undefined
        ? params.weightsOverride[criterion.id]!
        : criterion.weight;

    const evalItem = evalById.get(criterion.id);
    const verif = verifById.get(criterion.id);

    const rawScore = evalItem ? evalItem.score : 0;
    const evidenceState = evalItem ? evalItem.evidenceState : 'absent';
    const quoteVerified = verif?.quoteState === 'verified_span';
    const entailment: Entailment = verif ? verif.entailment : 'no_evidence';
    const artifact: ArtifactVerdict = verif ? verif.artifact : 'none';
    const strength: EvidenceStrength = verif
      ? deriveEvidenceStrength(
          evalItem?.evidenceStrength ?? 'none',
          evalItem?.quote ?? '',
          artifact,
        )
      : 'none';

    // §3.3 Effective score s'_i (non-present evidenceState also forces s'_i = 0 defensively)
    const forcedZeroCondition =
      evidenceState !== 'present' ||
      !quoteVerified ||
      entailment === 'weak_or_unrelated' ||
      entailment === 'no_evidence' ||
      artifact === 'contradiction';

    let effectiveScore: number;
    if (forcedZeroCondition) {
      effectiveScore = 0;
    } else if (strength === 'buzzword_only') {
      effectiveScore = Math.min(rawScore, 1);
    } else {
      effectiveScore = rawScore;
    }

    // §3.3 Evidence quality q_i
    let evidenceQuality: number;
    if (forcedZeroCondition || rawScore === 0) {
      evidenceQuality = 0;
    } else if (artifact === 'verified_in_artifact') {
      evidenceQuality = 1;
    } else {
      evidenceQuality =
        ENTAILMENT_FACTORS[entailment] * STRENGTH_FACTORS[strength];
    }

    // §3.6 Downgrade trigger: (priority = must OR w_i >= 15) and raw s_i >= 2 forced to s'_i = 0
    const isHighStakes = criterion.priority === 'must' || weight >= 15;
    const downgradeTriggered =
      isHighStakes &&
      rawScore >= 2 &&
      forcedZeroCondition &&
      evidenceState !== 'contradicted';

    if (downgradeTriggered) {
      downgradedCriterionIds.push(criterion.id);
    }

    // §3.5 Dealbreaker gate D_i
    let gateStatus: DealbreakerGateStatus | null = null;
    if (criterion.dealbreaker) {
      const entailmentConfirmed =
        entailment === 'entails' || entailment === 'partial';

      if (effectiveScore >= criterion.gateMin && entailmentConfirmed) {
        gateStatus = 'pass';
      } else if (
        evidenceState === 'contradicted' &&
        quoteVerified &&
        entailmentConfirmed
      ) {
        gateStatus = 'fail';
      } else {
        gateStatus = 'unknown';
      }
      gateStates[criterion.id] = gateStatus;
    }

    weightedEffectiveSum += weight * effectiveScore;
    weightedQualitySum += weight * evidenceQuality;
    if (evidenceQuality < 0.6) {
      weightedUpsideGapSum += weight * (3 - effectiveScore);
    }

    perCriterion.push({
      criterionId: criterion.id,
      weight,
      priority: criterion.priority,
      dealbreaker: criterion.dealbreaker,
      gateMin: criterion.gateMin,
      rawScore,
      effectiveScore,
      evidenceQuality,
      forcedToZero: forcedZeroCondition && rawScore > 0,
      downgradeTriggered,
      gateStatus,
    });
  }

  // §3.4 Fit, Coverage, Upside (exact floats for thresholds/ranking; rounded integers for display)
  const fit = Math.min(100, Math.max(0, weightedEffectiveSum / 3));
  const coverage = Math.min(100, Math.max(0, weightedQualitySum));
  const upside = Math.min(
    100,
    Math.max(fit, fit + weightedUpsideGapSum / 3),
  );

  const gateValues = Object.values(gateStates);
  const hasFailedGate = gateValues.some((g) => g === 'fail');
  const hasUnknownGate = gateValues.some((g) => g === 'unknown');

  // §3.6 Tiers (first rule that matches wins)
  let tier: CandidateTier;
  if (hasFailedGate) {
    tier = 'not_a_fit';
  } else if (hasUnknownGate || downgradedCriterionIds.length > 0) {
    tier = 'needs_human_check';
  } else if (fit >= 70 && coverage >= 60) {
    tier = 'strong_yes';
  } else if (fit >= 45 || (upside >= 70 && coverage < 60)) {
    tier = 'worth_a_call';
  } else if (parseQuality === 'warn') {
    tier = 'needs_human_check';
  } else {
    tier = 'not_a_fit';
  }

  return {
    candidateId: params.candidateId,
    excluded: false,
    exclusionReason: null,
    duplicateOf: null,
    parseQuality,
    fit,
    coverage,
    upside,
    displayFit: Math.round(fit),
    displayCoverage: Math.round(coverage),
    displayUpside: Math.round(upside),
    tier,
    gateStates,
    downgradedCriterionIds,
    perCriterion,
  };
}

export type RankedCandidateEvaluation = CandidateEvaluation & {
  tier: CandidateTier;
  rank: number;
};

/**
 * Ranks non-excluded candidates deterministically per spec §3.6:
 * (tierOrder asc -> Fit desc -> Coverage desc -> candidateId asc).
 */
export function rankCandidates(
  evaluations: ReadonlyArray<CandidateEvaluation>,
): RankedCandidateEvaluation[] {
  const active = evaluations.filter(
    (ev): ev is CandidateEvaluation & { tier: CandidateTier } =>
      !ev.excluded && ev.tier !== null,
  );

  active.sort((a, b) => {
    const tierDiff = TIER_ORDER[a.tier] - TIER_ORDER[b.tier];
    if (tierDiff !== 0) return tierDiff;
    if (Math.abs(b.fit - a.fit) > 1e-9) return b.fit - a.fit;
    if (Math.abs(b.coverage - a.coverage) > 1e-9) return b.coverage - a.coverage;
    return a.candidateId.localeCompare(b.candidateId);
  });

  return active.map((ev, index) => ({
    ...ev,
    rank: index + 1,
  }));
}
