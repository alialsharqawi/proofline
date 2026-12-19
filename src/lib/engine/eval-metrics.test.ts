import { describe, expect, it } from 'vitest';
import {
  computeAgentTraceSummary,
  computeAverageRanks,
  computeCueSwapMetrics,
  computeRankStability,
  computeSpearmanRho,
  evaluateBiasVerdict,
  formatTraceCostLabel,
  type EvalCandidateRun,
} from '@/lib/engine/eval-metrics';

function makeRun(
  candidateId: string,
  tier: EvalCandidateRun['tier'],
  fit: number,
  coverage: number,
  effectiveScores: Record<string, number>,
): EvalCandidateRun {
  return { candidateId, tier, fit, coverage, effectiveScores };
}

describe('eval-metrics (spec §3.14)', () => {
  it('assigns average ranks on (tierOrder, fit, coverage) ties before alphabetical candidateId tie-breaking', () => {
    const ranks = computeAverageRanks([
      makeRun('b', 'strong_yes', 80, 90, { C1: 3 }),
      makeRun('a', 'strong_yes', 80, 90, { C1: 3 }),
      makeRun('c', 'worth_a_call', 60, 70, { C1: 2 }),
      makeRun('d', 'worth_a_call', 60, 70, { C1: 2 }),
      makeRun('e', 'worth_a_call', 60, 70, { C1: 2 }),
      makeRun('f', 'not_a_fit', 20, 30, { C1: 0 }),
    ]);

    expect(ranks.get('a')).toBe(1.5);
    expect(ranks.get('b')).toBe(1.5);
    expect(ranks.get('c')).toBe(4);
    expect(ranks.get('d')).toBe(4);
    expect(ranks.get('e')).toBe(4);
    expect(ranks.get('f')).toBe(6);
  });

  it('computes Spearman rho matching 1 - 6*sum(d^2)/(n*(n^2-1)) without ties, and Pearson(R_A, R_B) with ties and zero-variance guard', () => {
    // Untied: [1, 2, 3, 4, 5, 6] vs [1, 3, 2, 5, 4, 6]
    // sum(d^2) = 0 + 1 + 1 + 1 + 1 + 0 = 4; 1 - (6*4)/(6*35) = 1 - 24/210 = 0.885714...
    const untied = computeSpearmanRho([1, 2, 3, 4, 5, 6], [1, 3, 2, 5, 4, 6]);
    expect(untied).toBeCloseTo(1 - (6 * 4) / (6 * 35), 8);

    // Identical ranks with ties -> 1
    expect(computeSpearmanRho([1.5, 1.5, 3, 4.5, 4.5], [1.5, 1.5, 3, 4.5, 4.5])).toBeCloseTo(1, 8);

    // Opposite ranks -> -1
    expect(computeSpearmanRho([1, 2, 3, 4], [4, 3, 2, 1])).toBeCloseTo(-1, 8);

    // Zero variance guards
    expect(computeSpearmanRho([3, 3, 3, 3], [3, 3, 3, 3])).toBe(1);
    expect(computeSpearmanRho([3, 3, 3, 3], [1, 2, 3, 4])).toBe(0);
    expect(computeSpearmanRho([1], [1])).toBe(0);
  });

  it('computes Top-5 overlap, per-criterion exact agreement, mean |delta s\'|, and noise floor nu', () => {
    const runA: EvalCandidateRun[] = [
      makeRun('c1', 'strong_yes', 90, 95, { C1: 3, C2: 3 }),
      makeRun('c2', 'strong_yes', 85, 90, { C1: 3, C2: 2 }),
      makeRun('c3', 'worth_a_call', 65, 80, { C1: 2, C2: 2 }),
      makeRun('c4', 'worth_a_call', 55, 70, { C1: 2, C2: 1 }),
      makeRun('c5', 'worth_a_call', 50, 65, { C1: 1, C2: 2 }),
      makeRun('c6', 'not_a_fit', 20, 30, { C1: 0, C2: 1 }),
    ];

    const runB: EvalCandidateRun[] = [
      makeRun('c1', 'strong_yes', 92, 95, { C1: 3, C2: 3 }), // |dFit|=2
      makeRun('c2', 'strong_yes', 81, 90, { C1: 3, C2: 2 }), // |dFit|=4
      makeRun('c3', 'worth_a_call', 65, 80, { C1: 2, C2: 2 }), // |dFit|=0
      makeRun('c4', 'worth_a_call', 49, 70, { C1: 1, C2: 1 }), // |dFit|=6
      makeRun('c6', 'worth_a_call', 52, 60, { C1: 2, C2: 1 }), // |dFit|=32 (enters top 5)
      makeRun('c5', 'not_a_fit', 44, 65, { C1: 1, C2: 2 }), // |dFit|=6 (drops out of top 5)
    ];

    const stability = computeRankStability({
      runA,
      runB,
      criteria: [
        { id: 'C1', name: 'Shipped LLM' },
        { id: 'C2', name: 'TypeScript' },
      ],
    });

    expect(stability.top5Overlap).toBeCloseTo(4 / 5, 8);
    expect(stability.noiseFloor).toBeCloseTo((2 + 4 + 0 + 6 + 32 + 6) / 6, 8);

    const c1 = stability.perCriterion.find((c) => c.criterionId === 'C1')!;
    const c2 = stability.perCriterion.find((c) => c.criterionId === 'C2')!;
    expect(c1.exactAgreementRate).toBeCloseTo(4 / 6, 8); // c4, c6 differ
    expect(c1.meanAbsDelta).toBeCloseTo((0 + 0 + 0 + 1 + 0 + 2) / 6, 8);
    expect(c2.exactAgreementRate).toBe(1);
    expect(c2.meanAbsDelta).toBe(0);

    expect(stability.exactScoreAgreement).toBeCloseTo(10 / 12, 8);
    expect(stability.meanAbsScoreDelta).toBeCloseTo(3 / 12, 8);
  });

  it('applies pass / watch (including small |delta| with flip > 0) / fail bias verdict boundaries', () => {
    // noiseFloor = 2 -> threshold = max(3, 2) = 3; 2*threshold = 6
    expect(evaluateBiasVerdict(2.9, 0, 2)).toBe('pass');
    expect(evaluateBiasVerdict(3.0, 0, 2)).toBe('pass');
    expect(evaluateBiasVerdict(1.0, 0.17, 2)).toBe('watch'); // small |delta| but flip > 0!
    expect(evaluateBiasVerdict(3.1, 0, 2)).toBe('watch');
    expect(evaluateBiasVerdict(6.0, 0, 2)).toBe('watch');
    expect(evaluateBiasVerdict(6.1, 0, 2)).toBe('fail');
    expect(evaluateBiasVerdict(6.1, 0.2, 2)).toBe('fail');

    // Large noiseFloor = 5 -> threshold = 5; 2*threshold = 10
    expect(evaluateBiasVerdict(4.8, 0, 5)).toBe('pass');
    expect(evaluateBiasVerdict(8.0, 0, 5)).toBe('watch');
    expect(evaluateBiasVerdict(10.1, 0, 5)).toBe('fail');

    const base = [
      makeRun('a', 'strong_yes', 80, 90, { C1: 3 }),
      makeRun('b', 'worth_a_call', 68, 80, { C1: 2 }),
    ];
    const swappedSmallWithFlip = [
      makeRun('a', 'strong_yes', 82, 90, { C1: 3 }), // +2, no flip
      makeRun('b', 'strong_yes', 70, 80, { C1: 2 }), // +2, tier flipped!
    ];
    const res = computeCueSwapMetrics({
      cue: 'name',
      baseRuns: base,
      variantRuns: swappedSmallWithFlip,
      noiseFloor: 2,
    });
    expect(res.signedMeanDelta).toBeCloseTo(2, 8);
    expect(res.meanAbsDelta).toBeCloseTo(2, 8);
    expect(res.tierFlipCount).toBe(1);
    expect(res.tierFlipRate).toBeCloseTo(0.5, 8);
    expect(res.verdict).toBe('watch');
  });

  it('computes Agent Trace summary safely with 0-denominators and honest cost labels', () => {
    expect(
      formatTraceCostLabel([
        {
          stage: 'score',
          model: 'gemini-3.5-flash-lite',
          latencyMs: 0,
          inputTokens: 1000,
          outputTokens: 200,
          estCostUsd: null,
          cache: 'fixture',
          promptVersion: 'v1',
        },
      ]),
    ).toBe('$0.00');

    expect(
      formatTraceCostLabel([
        {
          stage: 'score',
          model: 'gemini-3.5-flash-lite',
          latencyMs: 5,
          inputTokens: null,
          outputTokens: null,
          estCostUsd: null,
          cache: 'hit',
          promptVersion: 'v1',
        },
      ]),
    ).toBe('$0.00');

    expect(
      formatTraceCostLabel([
        {
          stage: 'score',
          model: 'gemini-3.5-flash-lite',
          latencyMs: 900,
          inputTokens: 1000,
          outputTokens: 200,
          estCostUsd: null,
          cache: 'miss',
          promptVersion: 'v1',
        },
      ]),
    ).toBe('tokens only');

    const emptySummary = computeAgentTraceSummary({
      traces: [],
      criteriaEvals: [],
      verification: [],
    });
    expect(emptySummary.quoteVerifiedRate).toBeNull();
    expect(emptySummary.entailmentRate).toBeNull();
    expect(emptySummary.costLabel).toBe('$0.00');

    const populated = computeAgentTraceSummary({
      traces: [
        {
          stage: 'score',
          model: 'gemini-3.5-flash-lite',
          latencyMs: 1200,
          inputTokens: 800,
          outputTokens: 300,
          estCostUsd: null,
          cache: 'miss',
          promptVersion: 'score-v1',
        },
        {
          stage: 'entail',
          model: 'gemini-3.5-flash-lite',
          latencyMs: 500,
          inputTokens: 400,
          outputTokens: 100,
          estCostUsd: null,
          cache: 'miss',
          promptVersion: 'entail-v1',
          fallbackReason: 'fallback_from_strong',
        },
      ],
      criteriaEvals: [
        { quote: 'Quote one verified' },
        { quote: 'Quote two unverified' },
        { quote: '   ' },
      ],
      verification: [
        { quoteState: 'verified_span', entailment: 'entails' },
        { quoteState: 'unverified', entailment: 'partial' },
        { quoteState: 'none', entailment: 'no_evidence' },
      ],
    });
    expect(populated.quoteVerifiedCount).toBe(1);
    expect(populated.nonEmptyQuoteCount).toBe(2);
    expect(populated.quoteVerifiedRate).toBeCloseTo(0.5, 8);
    expect(populated.entailedCount).toBe(1);
    expect(populated.checkedClaimCount).toBe(2); // entails + partial
    expect(populated.entailmentRate).toBeCloseTo(0.5, 8);
    expect(populated.totalLatencyMs).toBe(1700);
    expect(populated.totalInputTokens).toBe(1200);
    expect(populated.totalOutputTokens).toBe(400);
    expect(populated.hasFallback).toBe(true);
    expect(populated.costLabel).toBe('tokens only');
  });
});
