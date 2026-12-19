import { describe, expect, it } from 'vitest';
import { computeImpactMap } from '@/lib/engine/impact';
import { makeFixtureScorecard } from '@/lib/engine/__fixtures__/scorecard-fixture';
import type {
  CriterionEval,
  CriterionVerification,
  Scorecard,
} from '@/lib/schemas';

function makeEval(
  criterionId: string,
  score: number,
  quote: string,
  evidenceStrength: CriterionEval['evidenceStrength'] = 'concrete_scope_or_metric',
): CriterionEval {
  return {
    criterionId,
    score,
    evidenceState: score > 0 ? 'present' : 'absent',
    quote,
    evidenceStrength: quote ? evidenceStrength : 'none',
    rationale: 'Fixture rationale.',
  };
}

function makeVerif(
  criterionId: string,
  entailment: CriterionVerification['entailment'],
  quoteState: CriterionVerification['quoteState'] = entailment === 'no_evidence'
    ? 'none'
    : 'verified_span',
  strength: CriterionVerification['strength'] = 'concrete_scope_or_metric',
  artifact: CriterionVerification['artifact'] = 'none',
): CriterionVerification {
  return {
    criterionId,
    quoteState,
    span:
      quoteState === 'verified_span'
        ? { start: 0, end: 24, similarity: 1 }
        : null,
    entailment,
    strength,
    artifact,
  };
}

describe('computeImpactMap (spec §3.10)', () => {
  it('classifies evidenced, plausible, and unproven nodes using exact thresholds and returns verified quotes only', () => {
    const base = makeFixtureScorecard();
    const scorecard: Scorecard = {
      ...base,
      impactNodes: [
        // N1: C1 (w=30, s'=3, q=1.0), C3 (w=20, s'=2, q=0.8) => m = (90+40)/150 = 0.8667 >= 0.67, q>=0.8 -> evidenced
        { id: 'N1', label: 'Lead Routing', workflow: 'Route leads via LLM.', criterionIds: ['C1', 'C3'] },
        // N2: C1 (w=30, s'=3, q=0.6 partial!) => m = 1.0 >= 0.67 BUT max q=0.6 < 0.8 -> plausible (NOT evidenced!)
        { id: 'N2', label: 'Partial High', workflow: 'High score with partial proof.', criterionIds: ['C1'] },
        // N3: C2 (w=30, s'=1, q=0.5) => m = 0.3333 >= 0.33 -> plausible
        { id: 'N3', label: 'Low Plausible', workflow: 'Just meets 0.33 threshold.', criterionIds: ['C2'] },
        // N4: C4 (w=20, s'=0, q=0, unverified quote) => m = 0, no q>0 -> unproven, quote tray excludes unverified quote
        { id: 'N4', label: 'Client Reporting', workflow: 'SQL attribution views.', criterionIds: ['C4'] },
      ],
    };

    const evals: CriterionEval[] = [
      makeEval('C1', 3, 'Shipped LLM lead classifier processing 42k leads.'),
      makeEval('C2', 1, 'Worked with TypeScript.', 'buzzword_only'),
      makeEval('C3', 2, 'Built HubSpot webhook sync with 99.8% delivery.'),
      makeEval('C4', 2, 'Hallucinated SQL quote not in resume.'),
    ];

    const verifs: CriterionVerification[] = [
      makeVerif('C1', 'entails', 'verified_span', 'concrete_scope_or_metric'),
      makeVerif('C2', 'entails', 'verified_span', 'buzzword_only'),
      makeVerif('C3', 'unchecked', 'verified_span', 'concrete_scope_or_metric'),
      makeVerif('C4', 'no_evidence', 'unverified', 'concrete_scope_or_metric'),
    ];

    const nodes = computeImpactMap({
      scorecard,
      criteriaEvals: evals,
      verification: verifs,
    });

    expect(nodes.map((n) => n.status)).toEqual([
      'evidenced',
      'evidenced',
      'plausible',
      'unproven',
    ]);
    // Verified quotes only on N1 (2 verified quotes), none on N4 (unverified quote excluded)
    expect(nodes[0]!.verifiedQuotes).toHaveLength(2);
    expect(nodes[0]!.verifiedQuotes.map((q) => q.criterionId)).toEqual(['C1', 'C3']);
    expect(nodes[3]!.verifiedQuotes).toEqual([]);

    // Now downgrade C1 entailment to partial (q=0.6) so N2 becomes plausible even with m=1.0
    const partialVerifs: CriterionVerification[] = [
      makeVerif('C1', 'partial', 'verified_span', 'concrete_scope_or_metric'),
      verifs[1]!,
      verifs[2]!,
      verifs[3]!,
    ];
    const partialNodes = computeImpactMap({
      scorecard,
      criteriaEvals: evals,
      verification: partialVerifs,
    });
    expect(partialNodes[1]!.score).toBeCloseTo(1, 4);
    expect(partialNodes[1]!.status).toBe('plausible');
  });

  it('triggers plausible when raw s_i >= 2 and q_i > 0 even if weighted m_n < 0.33', () => {
    const base = makeFixtureScorecard();
    // C1 (w=30, s'=0, q=0), C4 (w=20, raw s=2, buzzword_only => s'=1, q=0.5 > 0)
    // m = (0 + 20*1) / (3 * 50) = 20 / 150 = 0.1333 < 0.33, BUT C4 has raw s=2 >= 2 && q=0.5 > 0 -> plausible!
    const scorecard: Scorecard = {
      ...base,
      impactNodes: [
        { id: 'N1', label: 'Node A', workflow: 'Mixed evidence.', criterionIds: ['C1', 'C4'] },
        { id: 'N2', label: 'Node B', workflow: 'Filler.', criterionIds: ['C2'] },
        { id: 'N3', label: 'Node C', workflow: 'Filler.', criterionIds: ['C3'] },
        { id: 'N4', label: 'Node D', workflow: 'Filler.', criterionIds: ['C4'] },
      ],
    };

    const evals: CriterionEval[] = [
      makeEval('C1', 0, ''),
      makeEval('C2', 0, ''),
      makeEval('C3', 0, ''),
      makeEval('C4', 2, 'Worked with SQL dashboards.', 'buzzword_only'),
    ];
    const verifs: CriterionVerification[] = [
      makeVerif('C1', 'no_evidence', 'none', 'none'),
      makeVerif('C2', 'no_evidence', 'none', 'none'),
      makeVerif('C3', 'no_evidence', 'none', 'none'),
      makeVerif('C4', 'entails', 'verified_span', 'buzzword_only'),
    ];

    const nodes = computeImpactMap({
      scorecard,
      criteriaEvals: evals,
      verification: verifs,
    });
    expect(nodes[0]!.score).toBeCloseTo(20 / 150, 4);
    expect(nodes[0]!.status).toBe('plausible');
  });

  it('uses unweighted mean when all linked criteria are pure weight-0 gates and respects weightsOverride', () => {
    const base = makeFixtureScorecard();
    const scorecard: Scorecard = {
      ...base,
      criteria: [
        ...base.criteria,
        {
          id: 'C5',
          name: 'Recent Coding Gate',
          description: 'Coded in last 2 years.',
          priority: 'must',
          dealbreaker: true,
          gateMin: 2,
          weight: 0,
          anchors: { a0: '0', a1: '1', a2: '2', a3: '3' },
          source: 'hm_notes',
        },
        {
          id: 'C6',
          name: 'Timezone Overlap Gate',
          description: '4h US Eastern overlap.',
          priority: 'must',
          dealbreaker: true,
          gateMin: 2,
          weight: 0,
          anchors: { a0: '0', a1: '1', a2: '2', a3: '3' },
          source: 'hm_notes',
        },
      ],
      impactNodes: [
        // Pure gates only: sum(w) = 0 -> unweighted mean of C5 (s'=3, q=1) and C6 (s'=2, q=1) => (3+2)/(3*2) = 5/6 = 0.8333 >= 0.67
        { id: 'N1', label: 'Delivery Gates', workflow: 'Verify recency and overlap.', criterionIds: ['C5', 'C6'] },
        // Override test: C1 (s'=3) and C2 (s'=0)
        { id: 'N2', label: 'Core Build', workflow: 'Shipped LLM + TS.', criterionIds: ['C1', 'C2'] },
        { id: 'N3', label: 'Ops', workflow: 'CRM ops.', criterionIds: ['C3'] },
        { id: 'N4', label: 'Reports', workflow: 'SQL.', criterionIds: ['C4'] },
      ],
    };

    const evals: CriterionEval[] = [
      makeEval('C1', 3, 'Shipped LLM feature serving 10k users.'),
      makeEval('C2', 0, ''),
      makeEval('C3', 0, ''),
      makeEval('C4', 0, ''),
      makeEval('C5', 3, 'Wrote TypeScript daily through 2026-11.'),
      makeEval('C6', 2, '5h daily overlap with US Eastern business hours.'),
    ];
    const verifs: CriterionVerification[] = [
      makeVerif('C1', 'entails'),
      makeVerif('C2', 'no_evidence', 'none', 'none'),
      makeVerif('C3', 'no_evidence', 'none', 'none'),
      makeVerif('C4', 'no_evidence', 'none', 'none'),
      makeVerif('C5', 'entails'),
      makeVerif('C6', 'entails'),
    ];

    const defaultNodes = computeImpactMap({
      scorecard,
      criteriaEvals: evals,
      verification: verifs,
    });
    expect(defaultNodes[0]!.score).toBeCloseTo(5 / 6, 4);
    expect(defaultNodes[0]!.status).toBe('evidenced');
    // Default N2: C1(30*3) + C2(30*0) / (3*60) = 0.5 -> plausible
    expect(defaultNodes[1]!.score).toBeCloseTo(0.5, 4);
    expect(defaultNodes[1]!.status).toBe('plausible');

    // With weightsOverride giving C1=50 and C2=10: (50*3 + 10*0) / (3*60) = 150/180 = 0.8333 -> evidenced!
    const overriddenNodes = computeImpactMap({
      scorecard,
      criteriaEvals: evals,
      verification: verifs,
      weightsOverride: { C1: 50, C2: 10 },
    });
    expect(overriddenNodes[1]!.score).toBeCloseTo(5 / 6, 4);
    expect(overriddenNodes[1]!.status).toBe('evidenced');
  });
});
