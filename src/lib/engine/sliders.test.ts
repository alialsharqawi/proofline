import { describe, expect, it } from 'vitest';
import {
  applyManualWeightSlider,
  getEffectiveWeights,
} from '@/lib/engine/calibration';
import { evaluateCandidate, rankCandidates } from '@/lib/engine/score';
import type { CriterionEval, CriterionVerification, Scorecard } from '@/lib/schemas';

function makeScorecardWithGate(): Scorecard {
  return {
    version: 1,
    roleTitle: 'AI-First Full-Stack Engineer',
    roleFamily: 'software_engineering',
    seniority: 'senior',
    summary: 'Slider test scorecard.',
    criteria: [
      { id: 'C1', name: 'LLM features', description: 'd1', priority: 'must', dealbreaker: false, gateMin: 2, weight: 25, anchors: { a0: '0', a1: '1', a2: '2', a3: '3' }, source: 'hm_notes' },
      { id: 'C2', name: 'TypeScript', description: 'd2', priority: 'must', dealbreaker: false, gateMin: 2, weight: 20, anchors: { a0: '0', a1: '1', a2: '2', a3: '3' }, source: 'jd' },
      { id: 'C3', name: 'Automation', description: 'd3', priority: 'must', dealbreaker: false, gateMin: 2, weight: 20, anchors: { a0: '0', a1: '1', a2: '2', a3: '3' }, source: 'hm_notes' },
      { id: 'C4', name: 'Ownership', description: 'd4', priority: 'must', dealbreaker: false, gateMin: 2, weight: 15, anchors: { a0: '0', a1: '1', a2: '2', a3: '3' }, source: 'hm_notes' },
      { id: 'C5', name: 'SQL reporting', description: 'd5', priority: 'nice', dealbreaker: false, gateMin: 2, weight: 10, anchors: { a0: '0', a1: '1', a2: '2', a3: '3' }, source: 'jd' },
      { id: 'C6', name: 'Growth domain', description: 'd6', priority: 'nice', dealbreaker: false, gateMin: 2, weight: 10, anchors: { a0: '0', a1: '1', a2: '2', a3: '3' }, source: 'jd' },
      { id: 'C7', name: 'Recent coding', description: 'd7', priority: 'must', dealbreaker: true, gateMin: 2, weight: 0, anchors: { a0: '0', a1: '1', a2: '2', a3: '3' }, source: 'hm_notes' },
    ],
    topPriorities: ['C1', 'C2', 'C3'],
    impactNodes: [
      { id: 'N1', label: 'Lead Routing', workflow: 'w1', criterionIds: ['C1', 'C3'] },
      { id: 'N2', label: 'Campaign Ops', workflow: 'w2', criterionIds: ['C2', 'C3'] },
      { id: 'N3', label: 'Reporting', workflow: 'w3', criterionIds: ['C5', 'C2'] },
      { id: 'N4', label: 'Internal AI', workflow: 'w4', criterionIds: ['C1', 'C4'] },
    ],
    lockedAt: '2026-12-01T00:00:00.000Z',
    hash: 'immutable-hash',
  };
}

function makeProfile(scorecard: Scorecard, scores: Record<string, number>) {
  const criteriaEvals: CriterionEval[] = scorecard.criteria.map((c) => {
    const s = scores[c.id] ?? 0;
    return {
      criterionId: c.id,
      score: s,
      evidenceState: s > 0 ? 'present' : 'absent',
      quote: s > 0 ? `Delivered ${c.id} with 10 workflows.` : '',
      evidenceStrength: s > 0 ? 'concrete_scope_or_metric' : 'none',
      rationale: 'r',
    };
  });
  const verification: CriterionVerification[] = scorecard.criteria.map((c) => {
    const s = scores[c.id] ?? 0;
    return {
      criterionId: c.id,
      quoteState: s > 0 ? 'verified_span' : 'none',
      span: s > 0 ? { start: 0, end: 28, similarity: 1 } : null,
      entailment: s > 0 ? 'entails' : 'no_evidence',
      strength: s > 0 ? 'concrete_scope_or_metric' : 'none',
      artifact: 'none',
    };
  });
  return { criteriaEvals, verification };
}

describe('manual weight sliders (spec §3.12)', () => {
  it('renormalizes active weights to 100, keeps pure weight-0 gates at 0, and re-ranks without mutating baseline scorecard', () => {
    const scorecard = makeScorecardWithGate();
    const originalHash = scorecard.hash;
    const originalC1 = scorecard.criteria[0]!.weight;

    // Push C5 (SQL reporting) from 10 to 50
    const nextWeights = applyManualWeightSlider({
      scorecard,
      currentWeights: getEffectiveWeights(scorecard, null),
      criterionId: 'C5',
      targetWeight: 50,
    });

    // Baseline scorecard completely untouched
    expect(scorecard.hash).toBe(originalHash);
    expect(scorecard.criteria[0]!.weight).toBe(originalC1);

    // Pure gate C7 stays 0
    expect(nextWeights.C7).toBe(0);
    // Requested criterion honored exactly
    expect(nextWeights.C5).toBe(50);

    // All integer, within [1, 60] for active, summing strictly to 100
    const total = Object.values(nextWeights).reduce((a, b) => a + b, 0);
    expect(total).toBe(100);
    for (const c of scorecard.criteria) {
      if (c.weight === 0) {
        expect(nextWeights[c.id]).toBe(0);
      } else {
        expect(Number.isInteger(nextWeights[c.id])).toBe(true);
        expect(nextWeights[c.id]).toBeGreaterThanOrEqual(1);
        expect(nextWeights[c.id]).toBeLessThanOrEqual(60);
      }
    }

    // Re-rank flips SQL specialist ahead of LLM specialist
    const llmSpec = makeProfile(scorecard, { C1: 3, C2: 3, C3: 3, C4: 2, C5: 0, C6: 2, C7: 3 });
    const sqlSpec = makeProfile(scorecard, { C1: 2, C2: 2, C3: 2, C4: 2, C5: 3, C6: 3, C7: 3 });

    const beforeRank = rankCandidates([
      evaluateCandidate({ candidateId: 'llm', scorecard, ...llmSpec }),
      evaluateCandidate({ candidateId: 'sql', scorecard, ...sqlSpec }),
    ]);
    expect(beforeRank[0]!.candidateId).toBe('llm');

    const afterRank = rankCandidates([
      evaluateCandidate({ candidateId: 'llm', scorecard, ...llmSpec, weightsOverride: nextWeights }),
      evaluateCandidate({ candidateId: 'sql', scorecard, ...sqlSpec, weightsOverride: nextWeights }),
    ]);
    expect(afterRank[0]!.candidateId).toBe('sql');
  });

  it('refuses to lift a pure weight-0 dealbreaker gate off 0 and clamps non-gates to [1, 60]', () => {
    const scorecard = makeScorecardWithGate();
    const attemptGate = applyManualWeightSlider({
      scorecard,
      currentWeights: getEffectiveWeights(scorecard, null),
      criterionId: 'C7',
      targetWeight: 30,
    });
    expect(attemptGate.C7).toBe(0);
    expect(Object.values(attemptGate).reduce((a, b) => a + b, 0)).toBe(100);

    const clampHigh = applyManualWeightSlider({
      scorecard,
      currentWeights: getEffectiveWeights(scorecard, null),
      criterionId: 'C1',
      targetWeight: 95,
    });
    expect(clampHigh.C1).toBe(60);
    expect(clampHigh.C7).toBe(0);
    expect(Object.values(clampHigh).reduce((a, b) => a + b, 0)).toBe(100);
  });
});
