import { describe, expect, it } from 'vitest';
import {
  computePairwiseCalibration,
  selectCalibrationPairs,
} from '@/lib/engine/calibration';
import type { CriterionEval, CriterionVerification, Scorecard } from '@/lib/schemas';

function makeScorecard(): Scorecard {
  return {
    version: 1,
    roleTitle: 'AI-First Full-Stack Engineer',
    roleFamily: 'software_engineering',
    seniority: 'senior',
    summary: 'Calibration test scorecard.',
    criteria: [
      { id: 'C1', name: 'Shipped LLM features', description: 'd1', priority: 'must', dealbreaker: false, gateMin: 2, weight: 25, anchors: { a0: '0', a1: '1', a2: '2', a3: '3' }, source: 'hm_notes' },
      { id: 'C2', name: 'TypeScript full-stack', description: 'd2', priority: 'must', dealbreaker: false, gateMin: 2, weight: 20, anchors: { a0: '0', a1: '1', a2: '2', a3: '3' }, source: 'jd' },
      { id: 'C3', name: 'Workflow automation', description: 'd3', priority: 'must', dealbreaker: false, gateMin: 2, weight: 20, anchors: { a0: '0', a1: '1', a2: '2', a3: '3' }, source: 'hm_notes' },
      { id: 'C4', name: 'Remote ownership', description: 'd4', priority: 'must', dealbreaker: false, gateMin: 2, weight: 15, anchors: { a0: '0', a1: '1', a2: '2', a3: '3' }, source: 'hm_notes' },
      { id: 'C5', name: 'SQL reporting', description: 'd5', priority: 'nice', dealbreaker: false, gateMin: 2, weight: 10, anchors: { a0: '0', a1: '1', a2: '2', a3: '3' }, source: 'jd' },
      { id: 'C6', name: 'Growth domain', description: 'd6', priority: 'nice', dealbreaker: false, gateMin: 2, weight: 10, anchors: { a0: '0', a1: '1', a2: '2', a3: '3' }, source: 'jd' },
      { id: 'C7', name: 'Recent coding gate', description: 'd7', priority: 'must', dealbreaker: true, gateMin: 2, weight: 0, anchors: { a0: '0', a1: '1', a2: '2', a3: '3' }, source: 'hm_notes' },
    ],
    topPriorities: ['C1', 'C2', 'C3'],
    impactNodes: [
      { id: 'N1', label: 'Lead Routing', workflow: 'w1', criterionIds: ['C1', 'C3'] },
      { id: 'N2', label: 'Campaign Ops', workflow: 'w2', criterionIds: ['C2', 'C3'] },
      { id: 'N3', label: 'Reporting', workflow: 'w3', criterionIds: ['C5', 'C2'] },
      { id: 'N4', label: 'Internal AI', workflow: 'w4', criterionIds: ['C1', 'C4'] },
    ],
    lockedAt: '2026-12-01T00:00:00.000Z',
    hash: 'baseline-hash',
  };
}

function makeCandidate(
  id: string,
  name: string,
  scorecard: Scorecard,
  scores: Record<string, number>,
  failedGate = false,
) {
  const criteriaEvals: CriterionEval[] = scorecard.criteria.map((c) => {
    const isFailed = failedGate && c.dealbreaker;
    const s = isFailed ? 0 : (scores[c.id] ?? 0);
    return {
      criterionId: c.id,
      score: s,
      evidenceState: isFailed ? 'contradicted' : s > 0 ? 'present' : 'absent',
      quote: isFailed
        ? 'No hands-on coding since 2021.'
        : s > 0
          ? `Delivered ${c.id} with 12 workflows.`
          : '',
      evidenceStrength:
        isFailed || s > 0 ? 'concrete_scope_or_metric' : 'none',
      rationale: 'r',
    };
  });
  const verification: CriterionVerification[] = scorecard.criteria.map((c) => {
    const isFailed = failedGate && c.dealbreaker;
    const s = isFailed ? 0 : (scores[c.id] ?? 0);
    return {
      criterionId: c.id,
      quoteState: isFailed || s > 0 ? 'verified_span' : 'none',
      span: isFailed || s > 0 ? { start: 0, end: 25, similarity: 1 } : null,
      entailment: isFailed || s > 0 ? 'entails' : 'no_evidence',
      strength:
        isFailed || s > 0 ? 'concrete_scope_or_metric' : 'none',
      artifact: 'none',
    };
  });

  return {
    candidateId: id,
    displayName: name,
    criteriaEvals,
    verification,
  };
}

describe('Pairwise Calibration (spec §3.12)', () => {
  it('selects up to 3 max-disagreement pairs from top-8 non-failed-gate candidates with <= 2 appearances per candidate', () => {
    const scorecard = makeScorecard();
    const candidates = [
      makeCandidate('a', 'Alice', scorecard, { C1: 3, C2: 0, C3: 3, C4: 2, C5: 0, C6: 0, C7: 3 }),
      makeCandidate('b', 'Ben', scorecard, { C1: 0, C2: 3, C3: 0, C4: 2, C5: 3, C6: 3, C7: 3 }),
      makeCandidate('c', 'Cara', scorecard, { C1: 3, C2: 3, C3: 0, C4: 0, C5: 2, C6: 2, C7: 3 }),
      makeCandidate('d', 'Dan', scorecard, { C1: 0, C2: 0, C3: 3, C4: 3, C5: 2, C6: 2, C7: 3 }),
      makeCandidate('e', 'Eva', scorecard, { C1: 2, C2: 2, C3: 2, C4: 2, C5: 1, C6: 1, C7: 3 }),
      makeCandidate('gatefail', 'FailGate', scorecard, { C1: 3, C2: 3, C3: 3, C4: 3, C5: 3, C6: 3, C7: 0 }, true),
    ];

    const pairs = selectCalibrationPairs({ scorecard, candidates });
    expect(pairs).toHaveLength(3);

    const seenPairs = new Set<string>();
    const appearances = new Map<string, number>();
    for (const pair of pairs) {
      expect(pair.leftId).not.toBe(pair.rightId);
      // Failed-gate candidate never appears
      expect(pair.leftId).not.toBe('gatefail');
      expect(pair.rightId).not.toBe('gatefail');

      const sortedKey = [pair.leftId, pair.rightId].sort().join(':');
      expect(seenPairs.has(sortedKey)).toBe(false);
      seenPairs.add(sortedKey);

      appearances.set(pair.leftId, (appearances.get(pair.leftId) ?? 0) + 1);
      appearances.set(pair.rightId, (appearances.get(pair.rightId) ?? 0) + 1);
    }

    for (const count of appearances.values()) {
      expect(count).toBeLessThanOrEqual(2);
    }
    // Highest disagreement pair (Alice vs Ben) MUST be chosen first
    const topPairIds = [pairs[0]!.leftId, pairs[0]!.rightId].sort();
    expect(topPairIds).toEqual(['a', 'b']);
  });

  it('bounds calibrated weights strictly to [max(1, ceil(0.5*w0)), min(60, floor(1.8*w0))], sums to 100, and keeps gates untouched', () => {
    const scorecard = makeScorecard();
    const candidates = [
      makeCandidate('a', 'Alice', scorecard, { C1: 3, C2: 0, C3: 3, C4: 3, C5: 0, C6: 0, C7: 3 }),
      makeCandidate('b', 'Ben', scorecard, { C1: 0, C2: 3, C3: 0, C4: 0, C5: 3, C6: 3, C7: 3 }),
    ];

    // Extreme repeated wins for Alice to push C1/C3/C4 up and C2/C5/C6 down to bounds
    const result = computePairwiseCalibration({
      scorecard,
      candidates,
      picks: [
        { pairId: 'p1', winnerId: 'a', loserId: 'b' },
        { pairId: 'p2', winnerId: 'a', loserId: 'b' },
        { pairId: 'p3', winnerId: 'a', loserId: 'b' },
      ],
    });

    expect(result.weights.C7).toBe(0);
    expect(Object.values(result.weights).reduce((a, b) => a + b, 0)).toBe(100);

    for (const c of scorecard.criteria) {
      if (c.weight === 0) {
        expect(result.weights[c.id]).toBe(0);
        continue;
      }
      const minBound = Math.max(1, Math.ceil(0.5 * c.weight));
      const maxBound = Math.min(60, Math.floor(1.8 * c.weight));
      expect(result.weights[c.id]).toBeGreaterThanOrEqual(minBound);
      expect(result.weights[c.id]).toBeLessThanOrEqual(maxBound);
    }

    // At least one criterion hit a bound -> emits deterministic capped note
    expect(result.cappedCriterionIds.length).toBeGreaterThan(0);
    expect(
      result.notes.some((n) => n.startsWith('Calibration capped ')),
    ).toBe(true);
    // Baseline scorecard untouched
    expect(scorecard.criteria[0]!.weight).toBe(25);
    expect(scorecard.criteria[6]!.dealbreaker).toBe(true);
  });

  it('emits deterministic prose for 3-cycles and unexplained picks where Fit_W <= Fit_L', () => {
    const scorecard = makeScorecard();
    const candidates = [
      makeCandidate('a', 'Alice', scorecard, { C1: 3, C2: 3, C3: 3, C4: 3, C5: 3, C6: 3, C7: 3 }),
      makeCandidate('b', 'Ben', scorecard, { C1: 2, C2: 2, C3: 2, C4: 2, C5: 2, C6: 2, C7: 3 }),
      makeCandidate('c', 'Cara', scorecard, { C1: 1, C2: 1, C3: 1, C4: 1, C5: 1, C6: 1, C7: 3 }),
    ];

    // Circular picks: Alice > Ben, Ben > Cara, Cara > Alice (and Cara > Alice is also unexplained since Fit_Cara < Fit_Alice!)
    const result = computePairwiseCalibration({
      scorecard,
      candidates,
      picks: [
        { pairId: 'p1', winnerId: 'a', loserId: 'b' },
        { pairId: 'p2', winnerId: 'b', loserId: 'c' },
        { pairId: 'p3', winnerId: 'c', loserId: 'a' },
      ],
    });

    expect(
      result.notes.some(
        (n) =>
          n ===
          'Your picks are circular (Alice>Ben>Cara>Alice).',
      ),
    ).toBe(true);
    expect(
      result.notes.some(
        (n) =>
          n ===
          "Your pick of Cara over Alice isn't explained by this scorecard; a criterion may be missing.",
      ),
    ).toBe(true);
  });
});
