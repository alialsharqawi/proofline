import { describe, expect, it } from 'vitest';
import { evaluateCandidate } from '@/lib/engine/score';
import { makeFixtureScorecard } from '@/lib/engine/__fixtures__/scorecard-fixture';
import type { CriterionEval, CriterionVerification } from '@/lib/schemas';

describe('entailment & artifact downgrade triggers (spec §3.3 & §3.6)', () => {
  it('forces s′=0 and routes to needs_human_check when a must criterion with s>=2 gets weak_or_unrelated blind entailment', () => {
    const scorecard = makeFixtureScorecard();

    // Even though C2..C4 have Fit = (30*3 + 20*3 + 20*3)/3 = 70 and Coverage = 70 (would otherwise be strong_yes!),
    // C1 (must, w=30) had raw score 3 rubber-stamped in pass 1, and blind entailment returned weak_or_unrelated.
    const evals: CriterionEval[] = scorecard.criteria.map((c) => ({
      criterionId: c.id,
      score: 3,
      evidenceState: 'present',
      quote:
        c.id === 'C1'
          ? 'Attended a weekend ChatGPT prompt engineering webinar.'
          : 'Shipped 25 production workflows across 18 clients.',
      evidenceStrength: 'concrete_scope_or_metric',
      rationale: 'Pass-1 high score.',
    }));

    const verifications: CriterionVerification[] = scorecard.criteria.map((c) => ({
      criterionId: c.id,
      quoteState: 'verified_span',
      span: { start: 0, end: 52, similarity: 1 },
      entailment: c.id === 'C1' ? 'weak_or_unrelated' : 'entails',
      strength: 'concrete_scope_or_metric',
      artifact: 'none',
    }));

    const res = evaluateCandidate({
      candidateId: 'rubber-stamped',
      scorecard,
      criteriaEvals: evals,
      verification: verifications,
      parseQuality: 'ok',
      duplicateOf: null,
    });

    const c1 = res.perCriterion.find((c) => c.criterionId === 'C1');
    expect(c1?.rawScore).toBe(3);
    expect(c1?.effectiveScore).toBe(0);
    expect(c1?.evidenceQuality).toBe(0);
    expect(c1?.downgradeTriggered).toBe(true);
    expect(res.downgradedCriterionIds).toContain('C1');
    // Fit = 70, Coverage = 70, YET rule 4 fires before rule 5 -> needs_human_check!
    expect(res.displayFit).toBe(70);
    expect(res.displayCoverage).toBe(70);
    expect(res.tier).toBe('needs_human_check');
  });

  it('also triggers downgrade to needs_human_check on artifact contradiction for a high-weight (w>=15) nice criterion with s>=2', () => {
    const scorecard = makeFixtureScorecard(); // C4 is priority: 'nice', weight: 20 (>= 15)

    const evals: CriterionEval[] = scorecard.criteria.map((c) => ({
      criterionId: c.id,
      score: 3,
      evidenceState: 'present',
      quote: 'Built open-source SQL attribution engine saving 10 hrs/wk.',
      evidenceStrength: 'concrete_scope_or_metric',
      rationale: 'Claimed project.',
    }));

    const verifications: CriterionVerification[] = scorecard.criteria.map((c) => ({
      criterionId: c.id,
      quoteState: 'verified_span',
      span: { start: 0, end: 57, similarity: 1 },
      entailment: 'entails',
      strength: 'concrete_scope_or_metric',
      artifact: c.id === 'C4' ? 'contradiction' : 'none',
    }));

    const res = evaluateCandidate({
      candidateId: 'empty-fork-cand',
      scorecard,
      criteriaEvals: evals,
      verification: verifications,
      parseQuality: 'ok',
      duplicateOf: null,
    });

    const c4 = res.perCriterion.find((c) => c.criterionId === 'C4');
    expect(c4?.effectiveScore).toBe(0);
    expect(c4?.downgradeTriggered).toBe(true);
    expect(res.tier).toBe('needs_human_check');
  });
});
