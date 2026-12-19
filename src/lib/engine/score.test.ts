import { describe, expect, it } from 'vitest';
import {
  evaluateCandidate,
  rankCandidates,
  selectEntailmentClaims,
} from '@/lib/engine/score';
import { makeFixtureScorecard } from '@/lib/engine/__fixtures__/scorecard-fixture';
import type {
  CriterionEval,
  CriterionVerification,
  Scorecard,
} from '@/lib/schemas';

describe('evaluateCandidate deterministic math (spec §3.3, §3.4, §3.6)', () => {
  it('computes Fit, Coverage, Upside, buzzword cap (min(s, 1)), and unverified quote -> 0 accurately', () => {
    const scorecard = makeFixtureScorecard();

    const evals: CriterionEval[] = [
      // C1 (w=30): raw s=3, verified, entails, concrete => s'=3, q=1.0
      {
        criterionId: 'C1',
        score: 3,
        evidenceState: 'present',
        quote: 'Shipped LLM lead-routing agent cutting triage by 64%.',
        evidenceStrength: 'concrete_scope_or_metric',
        rationale: 'Owned production LLM agent.',
      },
      // C2 (w=30): raw s=3, verified, partial (0.6), buzzword_only (0.5) => s'=min(3,1)=1, q=0.6*0.5=0.3
      {
        criterionId: 'C2',
        score: 3,
        evidenceState: 'present',
        quote: 'Worked extensively with TypeScript and Next.js stack.',
        evidenceStrength: 'buzzword_only',
        rationale: 'Mentions stack without scope.',
      },
      // C3 (w=20): raw s=1, UNVERIFIED quote => forced s'=0, q=0 (note s=1 < 2 so no downgrade trigger)
      {
        criterionId: 'C3',
        score: 1,
        evidenceState: 'present',
        quote: 'Hallucinated webhook sentence not in document.',
        evidenceStrength: 'concrete_scope_or_metric',
        rationale: 'Hallucinated.',
      },
      // C4 (w=20, nice): raw s=2, verified, unchecked (0.8), concrete (1.0) => s'=2, q=0.8
      {
        criterionId: 'C4',
        score: 2,
        evidenceState: 'present',
        quote: 'Built SQL attribution dashboards across 18 clients.',
        evidenceStrength: 'concrete_scope_or_metric',
        rationale: 'Built SQL views.',
      },
    ];

    const verifications: CriterionVerification[] = [
      {
        criterionId: 'C1',
        quoteState: 'verified_span',
        span: { start: 0, end: 53, similarity: 1 },
        entailment: 'entails',
        strength: 'concrete_scope_or_metric',
        artifact: 'none',
      },
      {
        criterionId: 'C2',
        quoteState: 'verified_span',
        span: { start: 60, end: 113, similarity: 1 },
        entailment: 'partial',
        strength: 'buzzword_only',
        artifact: 'none',
      },
      {
        criterionId: 'C3',
        quoteState: 'unverified',
        span: null,
        entailment: 'no_evidence',
        strength: 'concrete_scope_or_metric',
        artifact: 'none',
      },
      {
        criterionId: 'C4',
        quoteState: 'verified_span',
        span: { start: 120, end: 171, similarity: 1 },
        entailment: 'unchecked',
        strength: 'concrete_scope_or_metric',
        artifact: 'none',
      },
    ];

    const result = evaluateCandidate({
      candidateId: 'cand-1',
      scorecard,
      criteriaEvals: evals,
      verification: verifications,
      parseQuality: 'ok',
      duplicateOf: null,
    });

    // Check effective scores s': C1=3, C2=1 (buzzword cap), C3=0 (unverified), C4=2
    expect(result.perCriterion.map((c) => c.effectiveScore)).toEqual([
      3, 1, 0, 2,
    ]);
    // Check q_i: C1=1, C2=0.3, C3=0, C4=0.8
    expect(result.perCriterion.map((c) => c.evidenceQuality)).toEqual([
      1, 0.3, 0, 0.8,
    ]);

    // Fit = (30*3 + 30*1 + 20*0 + 20*2) / 3 = (90 + 30 + 0 + 40) / 3 = 160 / 3 = 53.3333...
    expect(result.fit).toBeCloseTo(160 / 3, 4);
    expect(result.displayFit).toBe(53);

    // Coverage = 30*1 + 30*0.3 + 20*0 + 20*0.8 = 30 + 9 + 0 + 16 = 55
    expect(result.coverage).toBeCloseTo(55, 4);
    expect(result.displayCoverage).toBe(55);

    // Upside = Fit + 1/3 * sum_{q_i < 0.6} w_i * (3 - s'_i)
    // Criteria with q_i < 0.6 are C2 (q=0.3, w=30, 3-1=2 => 60) and C3 (q=0, w=20, 3-0=3 => 60)
    // Upside = 160/3 + (60 + 60)/3 = 280/3 = 93.3333...
    expect(result.upside).toBeCloseTo(280 / 3, 4);
    expect(result.displayUpside).toBe(93);

    // Fit >= 45 => worth_a_call
    expect(result.tier).toBe('worth_a_call');
  });

  it('catches the under-sold builder via Upside >= 70 and Coverage < 60 even when Fit < 45', () => {
    const scorecard = makeFixtureScorecard();
    // C1 (w=30) scores 3 verified+entails (Fit = 30, Coverage = 30); C2, C3, C4 absent (s=0, q=0)
    // Upside = 30 + (30*3 + 20*3 + 20*3)/3 = 30 + 210/3 = 100 >= 70, Coverage = 30 < 60 => worth_a_call!
    const evals: CriterionEval[] = [
      {
        criterionId: 'C1',
        score: 3,
        evidenceState: 'present',
        quote: 'Built production LLM classifier processing 50k leads/mo.',
        evidenceStrength: 'concrete_scope_or_metric',
        rationale: 'Concrete production LLM delivery.',
      },
      {
        criterionId: 'C2',
        score: 0,
        evidenceState: 'absent',
        quote: '',
        evidenceStrength: 'none',
        rationale: 'Not mentioned.',
      },
      {
        criterionId: 'C3',
        score: 0,
        evidenceState: 'absent',
        quote: '',
        evidenceStrength: 'none',
        rationale: 'Not mentioned.',
      },
      {
        criterionId: 'C4',
        score: 0,
        evidenceState: 'absent',
        quote: '',
        evidenceStrength: 'none',
        rationale: 'Not mentioned.',
      },
    ];
    const verifications: CriterionVerification[] = [
      {
        criterionId: 'C1',
        quoteState: 'verified_span',
        span: { start: 0, end: 56, similarity: 1 },
        entailment: 'entails',
        strength: 'concrete_scope_or_metric',
        artifact: 'none',
      },
      {
        criterionId: 'C2',
        quoteState: 'none',
        span: null,
        entailment: 'no_evidence',
        strength: 'none',
        artifact: 'none',
      },
      {
        criterionId: 'C3',
        quoteState: 'none',
        span: null,
        entailment: 'no_evidence',
        strength: 'none',
        artifact: 'none',
      },
      {
        criterionId: 'C4',
        quoteState: 'none',
        span: null,
        entailment: 'no_evidence',
        strength: 'none',
        artifact: 'none',
      },
    ];

    const res = evaluateCandidate({
      candidateId: 'undersold',
      scorecard,
      criteriaEvals: evals,
      verification: verifications,
      parseQuality: 'ok',
      duplicateOf: null,
    });

    expect(res.displayFit).toBe(30);
    expect(res.displayCoverage).toBe(30);
    expect(res.displayUpside).toBe(100);
    expect(res.tier).toBe('worth_a_call');
  });

  it('never auto-rejects parse.quality="warn" (routes low-fit warn parse to needs_human_check)', () => {
    const scorecard = makeFixtureScorecard();
    const evals: CriterionEval[] = scorecard.criteria.map((c) => ({
      criterionId: c.id,
      score: 0,
      evidenceState: 'absent',
      quote: '',
      evidenceStrength: 'none',
      rationale: 'Unreadable two-column jumble.',
    }));
    const verifications: CriterionVerification[] = scorecard.criteria.map((c) => ({
      criterionId: c.id,
      quoteState: 'none',
      span: null,
      entailment: 'no_evidence',
      strength: 'none',
      artifact: 'none',
    }));

    const res = evaluateCandidate({
      candidateId: 'warn-parse',
      scorecard,
      criteriaEvals: evals,
      verification: verifications,
      parseQuality: 'warn',
      duplicateOf: null,
    });

    expect(res.displayFit).toBe(0);
    expect(res.displayUpside).toBe(100);
    //Wait: with Fit=0, Coverage=0, Upside=100 -> rule 6 (Upside>=70 && Coverage<60) would match unless some criteria scored 1 with q>=0.6!
    // Let's also check when Upside < 70 AND Fit < 45 on warn parse:
    const lowUpsideEvals: CriterionEval[] = scorecard.criteria.map((c) => ({
      criterionId: c.id,
      score: 1,
      evidenceState: 'present',
      quote: 'Built small internal scripts with 2 workflows.',
      evidenceStrength: 'concrete_scope_or_metric',
      rationale: 'Minimal scope.',
    }));
    const lowUpsideVerif: CriterionVerification[] = scorecard.criteria.map((c) => ({
      criterionId: c.id,
      quoteState: 'verified_span',
      span: { start: 0, end: 46, similarity: 1 },
      entailment: 'entails',
      strength: 'concrete_scope_or_metric',
      artifact: 'none',
    }));

    const warnRes = evaluateCandidate({
      candidateId: 'warn-low',
      scorecard,
      criteriaEvals: lowUpsideEvals,
      verification: lowUpsideVerif,
      parseQuality: 'warn',
      duplicateOf: null,
    });
    // Fit = 33.3, Coverage = 100, Upside = 33.3 -> would be not_a_fit on 'ok', MUST be needs_human_check on 'warn'!
    expect(warnRes.tier).toBe('needs_human_check');
    expect(res.tier).not.toBe('not_a_fit');
  });

  it('orders candidates deterministically by tierOrder -> Fit desc -> Coverage desc -> id asc and excludes duplicates/parse-fails', () => {
    const scorecard = makeFixtureScorecard();
    const baseEval = (score: number): CriterionEval[] =>
      scorecard.criteria.map((c) => ({
        criterionId: c.id,
        score,
        evidenceState: score > 0 ? 'present' : 'absent',
        quote: score > 0 ? 'Shipped 10 workflows in production.' : '',
        evidenceStrength: score > 0 ? 'concrete_scope_or_metric' : 'none',
        rationale: 'Test.',
      }));
    const baseVerif = (
      score: number,
      entailment: 'entails' | 'partial' = 'entails',
    ): CriterionVerification[] =>
      scorecard.criteria.map((c) => ({
        criterionId: c.id,
        quoteState: score > 0 ? 'verified_span' : 'none',
        span: score > 0 ? { start: 0, end: 35, similarity: 1 } : null,
        entailment: score > 0 ? entailment : 'no_evidence',
        strength: score > 0 ? 'concrete_scope_or_metric' : 'none',
        artifact: 'none',
      }));

    const cStrongLowerCov = evaluateCandidate({
      candidateId: 'b-cand',
      scorecard,
      criteriaEvals: baseEval(3),
      verification: baseVerif(3, 'partial'), // Coverage 60, Fit 100 -> strong_yes
      parseQuality: 'ok',
      duplicateOf: null,
    });
    const cStrongHigherCov = evaluateCandidate({
      candidateId: 'c-cand',
      scorecard,
      criteriaEvals: baseEval(3),
      verification: baseVerif(3, 'entails'), // Coverage 100, Fit 100 -> strong_yes
      parseQuality: 'ok',
      duplicateOf: null,
    });
    const cCall = evaluateCandidate({
      candidateId: 'a-cand',
      scorecard,
      criteriaEvals: baseEval(2),
      verification: baseVerif(2, 'partial'), // Fit 66.7, Coverage 60 -> worth_a_call
      parseQuality: 'ok',
      duplicateOf: null,
    });
    const cDuplicate = evaluateCandidate({
      candidateId: 'dup-cand',
      scorecard,
      criteriaEvals: baseEval(3),
      verification: baseVerif(3, 'entails'),
      parseQuality: 'ok',
      duplicateOf: 'c-cand',
    });

    const ranked = rankCandidates([
      cCall,
      cDuplicate,
      cStrongLowerCov,
      cStrongHigherCov,
    ]);

    expect(ranked.map((r) => r.candidateId)).toEqual([
      'c-cand',
      'b-cand',
      'a-cand',
    ]);
    expect(ranked.map((r) => r.rank)).toEqual([1, 2, 3]);
  });

  it('caps blind entailment selection at 6 claims prioritized by dealbreakers first then highest weight (spec §3.7)', () => {
    const eightCritScorecard: Scorecard = {
      ...makeFixtureScorecard(),
      criteria: [
        ...makeFixtureScorecard().criteria.map((c, idx) => ({
          ...c,
          id: `C${idx + 1}`,
          weight: 15,
        })),
        {
          id: 'C5',
          name: 'Crit 5',
          description: 'Desc 5',
          priority: 'nice',
          dealbreaker: false,
          gateMin: 2,
          weight: 15,
          anchors: { a0: '0', a1: '1', a2: '2', a3: '3' },
          source: 'jd',
        },
        {
          id: 'C6',
          name: 'Crit 6',
          description: 'Desc 6',
          priority: 'nice',
          dealbreaker: false,
          gateMin: 2,
          weight: 15,
          anchors: { a0: '0', a1: '1', a2: '2', a3: '3' },
          source: 'jd',
        },
        {
          id: 'C7',
          name: 'Crit 7 low weight',
          description: 'Desc 7',
          priority: 'nice',
          dealbreaker: false,
          gateMin: 2,
          weight: 10,
          anchors: { a0: '0', a1: '1', a2: '2', a3: '3' },
          source: 'jd',
        },
        {
          id: 'C8',
          name: 'Hands-on coding gate',
          description: 'Coded in last 2 years.',
          priority: 'must',
          dealbreaker: true,
          gateMin: 2,
          weight: 0,
          anchors: { a0: '0', a1: '1', a2: '2', a3: '3' },
          source: 'hm_notes',
        },
      ],
    };

    const resumeText =
      'Built production systems across C1 through C8 with 99% uptime and active 2025 commits.';
    const evals: CriterionEval[] = eightCritScorecard.criteria.map((c) => ({
      criterionId: c.id,
      score: 3,
      evidenceState: 'present',
      quote: resumeText,
      evidenceStrength: 'concrete_scope_or_metric',
      rationale: 'Strong.',
    }));
    const provisionalVerif: CriterionVerification[] =
      eightCritScorecard.criteria.map((c) => ({
        criterionId: c.id,
        quoteState: 'verified_span',
        span: { start: 0, end: resumeText.length, similarity: 1 },
        entailment: 'unchecked',
        strength: 'concrete_scope_or_metric',
        artifact: 'none',
      }));

    const claims = selectEntailmentClaims({
      scorecard: eightCritScorecard,
      resumeText,
      criteriaEvals: evals,
      provisionalVerification: provisionalVerif,
    });

    expect(claims).toHaveLength(6);
    // Dealbreaker C8 (weight 0) MUST be included despite weight 0, while lowest-weight non-gate C7 (weight 10) is dropped.
    expect(claims.map((c) => c.claimId)).toContain('C8');
    expect(claims.map((c) => c.claimId)).not.toContain('C7');
    // Blind check: requirement must NEVER contain candidate score or rationale
    for (const claim of claims) {
      expect(claim.requirement).not.toContain('Strong.');
    }
  });
});
