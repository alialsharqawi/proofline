import { describe, expect, it } from 'vitest';
import {
  evaluateCandidate,
  selectEntailmentClaims,
} from '@/lib/engine/score';
import { makeFixtureScorecard } from '@/lib/engine/__fixtures__/scorecard-fixture';
import type {
  CriterionEval,
  CriterionVerification,
  Scorecard,
} from '@/lib/schemas';

function makeScorecardWithGate(): Scorecard {
  const base = makeFixtureScorecard();
  return {
    ...base,
    criteria: [
      ...base.criteria,
      {
        id: 'C5',
        name: 'Hands-on coding in last 2 years',
        description: 'Actively wrote production code within the last 24 months.',
        priority: 'must',
        dealbreaker: true,
        gateMin: 2,
        weight: 0,
        anchors: {
          a0: 'No hands-on coding in last 2 years.',
          a1: 'Occasional code review only.',
          a2: 'Regular production commits in last 2 years.',
          a3: 'Primary technical author shipping weekly in last 2 years.',
        },
        source: 'hm_notes',
      },
    ],
  };
}

describe('dealbreaker gate semantics (spec §3.5 & §3.6)', () => {
  it('caps tier at not_a_fit on a confirmed dealbreaker failure even when Fit is 95+', () => {
    const scorecard = makeScorecardWithGate();

    // Candidate aced C1..C4 (s'=3, w=100 => Fit = 100!)
    // But C5 (dealbreaker) is contradicted with verified quote + entails
    const evals: CriterionEval[] = [
      ...scorecard.criteria.slice(0, 4).map((c) => ({
        criterionId: c.id,
        score: 3,
        evidenceState: 'present' as const,
        quote: 'Led architecture delivering 50k leads/mo across 40 clients.',
        evidenceStrength: 'concrete_scope_or_metric' as const,
        rationale: 'Exceptional historical impact.',
      })),
      {
        criterionId: 'C5',
        score: 0,
        evidenceState: 'contradicted',
        quote:
          'VP of Engineering (2021-present): executive management only; stepped away from hands-on coding in 2021.',
        evidenceStrength: 'concrete_scope_or_metric',
        rationale: 'Explicitly states no hands-on coding since 2021.',
      },
    ];

    const verifications: CriterionVerification[] = [
      ...scorecard.criteria.slice(0, 4).map((c) => ({
        criterionId: c.id,
        quoteState: 'verified_span' as const,
        span: { start: 0, end: 58, similarity: 1 },
        entailment: 'entails' as const,
        strength: 'concrete_scope_or_metric' as const,
        artifact: 'none' as const,
      })),
      {
        criterionId: 'C5',
        quoteState: 'verified_span',
        span: { start: 60, end: 163, similarity: 1 },
        entailment: 'entails',
        strength: 'concrete_scope_or_metric',
        artifact: 'none',
      },
    ];

    const res = evaluateCandidate({
      candidateId: 'overqualified-vp',
      scorecard,
      criteriaEvals: evals,
      verification: verifications,
      parseQuality: 'ok',
      duplicateOf: null,
    });

    expect(res.displayFit).toBe(100);
    expect(res.gateStates.C5).toBe('fail');
    expect(res.tier).toBe('not_a_fit');
  });

  it('routes missing or unverified dealbreaker evidence to needs_human_check (never silent auto-reject)', () => {
    const scorecard = makeScorecardWithGate();

    const evals: CriterionEval[] = [
      ...scorecard.criteria.slice(0, 4).map((c) => ({
        criterionId: c.id,
        score: 3,
        evidenceState: 'present' as const,
        quote: 'Built production TypeScript and LLM automations for 20 clients.',
        evidenceStrength: 'concrete_scope_or_metric' as const,
        rationale: 'Strong match.',
      })),
      {
        criterionId: 'C5',
        score: 0,
        evidenceState: 'absent',
        quote: '',
        evidenceStrength: 'none',
        rationale: 'No dates provided on recent roles.',
      },
    ];

    const verifications: CriterionVerification[] = [
      ...scorecard.criteria.slice(0, 4).map((c) => ({
        criterionId: c.id,
        quoteState: 'verified_span' as const,
        span: { start: 0, end: 63, similarity: 1 },
        entailment: 'entails' as const,
        strength: 'concrete_scope_or_metric' as const,
        artifact: 'none' as const,
      })),
      {
        criterionId: 'C5',
        quoteState: 'none',
        span: null,
        entailment: 'no_evidence',
        strength: 'none',
        artifact: 'none',
      },
    ];

    const res = evaluateCandidate({
      candidateId: 'ambiguous-gate',
      scorecard,
      criteriaEvals: evals,
      verification: verifications,
      parseQuality: 'ok',
      duplicateOf: null,
    });

    expect(res.displayFit).toBe(100);
    expect(res.gateStates.C5).toBe('unknown');
    expect(res.tier).toBe('needs_human_check');
  });

  it('phrases contradicted dealbreaker claims as "Candidate does not meet: <requirement>" for blind entailment', () => {
    const scorecard = makeScorecardWithGate();
    const resumeText =
      'VP of Engineering (2021-present): executive management only; stepped away from hands-on coding in 2021.';

    const evals: CriterionEval[] = [
      ...scorecard.criteria.slice(0, 4).map((c) => ({
        criterionId: c.id,
        score: 0,
        evidenceState: 'absent' as const,
        quote: '',
        evidenceStrength: 'none' as const,
        rationale: 'None.',
      })),
      {
        criterionId: 'C5',
        score: 0,
        evidenceState: 'contradicted',
        quote: resumeText,
        evidenceStrength: 'concrete_scope_or_metric',
        rationale: 'No recent coding.',
      },
    ];

    const provisionalVerif: CriterionVerification[] = [
      ...scorecard.criteria.slice(0, 4).map((c) => ({
        criterionId: c.id,
        quoteState: 'none' as const,
        span: null,
        entailment: 'no_evidence' as const,
        strength: 'none' as const,
        artifact: 'none' as const,
      })),
      {
        criterionId: 'C5',
        quoteState: 'verified_span',
        span: { start: 0, end: resumeText.length, similarity: 1 },
        entailment: 'unchecked',
        strength: 'concrete_scope_or_metric',
        artifact: 'none',
      },
    ];

    const claims = selectEntailmentClaims({
      scorecard,
      resumeText,
      criteriaEvals: evals,
      provisionalVerification: provisionalVerif,
    });

    const gateClaim = claims.find((c) => c.claimId === 'C5');
    expect(gateClaim).toBeDefined();
    expect(gateClaim?.requirement).toMatch(/^Candidate does not meet:/);
  });
});
