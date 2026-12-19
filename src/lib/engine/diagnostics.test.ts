import { describe, expect, it } from 'vitest';
import recordedDemo from '@/fixtures/demo/recorded-demo.json';
import {
  computePoolDiagnostics,
  type DiagnosticsCandidateInput,
} from '@/lib/engine/diagnostics';
import type {
  CriterionEval,
  CriterionVerification,
  Scorecard,
} from '@/lib/schemas';

function makeScorecard(overrides: Partial<Scorecard> = {}): Scorecard {
  return {
    version: 1,
    roleTitle: 'AI-First Full-Stack Engineer',
    roleFamily: 'software_engineering',
    seniority: 'senior',
    summary: 'Diagnostics test scorecard.',
    criteria: [
      {
        id: 'C1',
        name: 'Shipped LLM features',
        description: 'd1',
        priority: 'must',
        dealbreaker: false,
        gateMin: 2,
        weight: 30,
        anchors: { a0: '0', a1: '1', a2: '2', a3: '3' },
        source: 'hm_notes',
      },
      {
        id: 'C2',
        name: 'TypeScript APIs',
        description: 'd2',
        priority: 'must',
        dealbreaker: false,
        gateMin: 2,
        weight: 30,
        anchors: { a0: '0', a1: '1', a2: '2', a3: '3' },
        source: 'jd',
      },
      {
        id: 'C3',
        name: 'Remote ownership',
        description: 'd3',
        priority: 'must',
        dealbreaker: false,
        gateMin: 2,
        weight: 25,
        anchors: { a0: '0', a1: '1', a2: '2', a3: '3' },
        source: 'hm_notes',
      },
      {
        id: 'C4',
        name: 'SQL reporting',
        description: 'd4',
        priority: 'nice',
        dealbreaker: false,
        gateMin: 2,
        weight: 15,
        anchors: { a0: '0', a1: '1', a2: '2', a3: '3' },
        source: 'jd',
      },
      {
        id: 'C5',
        name: 'Recent hands-on coding',
        description: 'd5',
        priority: 'must',
        dealbreaker: true,
        gateMin: 2,
        weight: 0,
        anchors: { a0: '0', a1: '1', a2: '2', a3: '3' },
        source: 'hm_notes',
      },
    ],
    topPriorities: ['C1', 'C2', 'C3'],
    impactNodes: [
      { id: 'N1', label: 'A', workflow: 'w1', criterionIds: ['C1'] },
      { id: 'N2', label: 'B', workflow: 'w2', criterionIds: ['C2'] },
      { id: 'N3', label: 'C', workflow: 'w3', criterionIds: ['C3'] },
      { id: 'N4', label: 'D', workflow: 'w4', criterionIds: ['C4'] },
    ],
    lockedAt: '2026-12-01T00:00:00.000Z',
    hash: 'hash-1',
    ...overrides,
  };
}

function makeScoredCandidate(params: {
  id: string;
  scores: Record<string, number>;
  roleFamily?: string;
  yearsExperience?: number | null;
  gateState?: 'pass' | 'fail' | 'unknown';
  scoredAgainstHash?: string | null;
  parseQuality?: 'ok' | 'warn' | 'fail';
}): DiagnosticsCandidateInput {
  const scorecard = makeScorecard();
  const gateState = params.gateState ?? 'pass';

  const criteria: CriterionEval[] = scorecard.criteria.map((c) => {
    if (c.dealbreaker) {
      if (gateState === 'fail') {
        return {
          criterionId: c.id,
          score: 0,
          evidenceState: 'contradicted',
          quote: 'No hands-on coding since 2020.',
          evidenceStrength: 'concrete_scope_or_metric',
          rationale: 'r',
        };
      }
      if (gateState === 'unknown') {
        return {
          criterionId: c.id,
          score: 0,
          evidenceState: 'absent',
          quote: '',
          evidenceStrength: 'none',
          rationale: 'r',
        };
      }
      return {
        criterionId: c.id,
        score: 3,
        evidenceState: 'present',
        quote: 'Shipped production code through 2026 across 12 workflows.',
        evidenceStrength: 'concrete_scope_or_metric',
        rationale: 'r',
      };
    }

    const s = params.scores[c.id] ?? 0;
    return {
      criterionId: c.id,
      score: s,
      evidenceState: s > 0 ? 'present' : 'absent',
      quote: s > 0 ? `Delivered ${c.id} across 10 workflows.` : '',
      evidenceStrength: s > 0 ? 'concrete_scope_or_metric' : 'none',
      rationale: 'r',
    };
  });

  const verification: CriterionVerification[] = scorecard.criteria.map((c) => {
    const ev = criteria.find((e) => e.criterionId === c.id)!;
    const hasQuote = ev.quote.length > 0;
    return {
      criterionId: c.id,
      quoteState: hasQuote ? 'verified_span' : 'none',
      span: hasQuote ? { start: 0, end: ev.quote.length, similarity: 1 } : null,
      entailment: hasQuote ? 'entails' : 'no_evidence',
      strength: hasQuote ? 'concrete_scope_or_metric' : 'none',
      artifact: 'none',
    };
  });

  return {
    candidateId: params.id,
    status: 'scored',
    duplicateOfId: null,
    parseQuality: params.parseQuality ?? 'ok',
    scoredAgainstHash:
      params.scoredAgainstHash === undefined ? 'hash-1' : params.scoredAgainstHash,
    scoreData: {
      llm: {
        candidate: {
          yearsExperience:
            params.yearsExperience === undefined ? 6 : params.yearsExperience,
          roleFamily: params.roleFamily ?? 'Software Engineering',
        },
        criteria,
      },
      verification,
    },
  };
}

describe('computePoolDiagnostics (spec §3.13)', () => {
  it('returns empty diagnostics with null topLeak when no active scored candidates exist', () => {
    const result = computePoolDiagnostics({
      scorecard: makeScorecard(),
      candidates: [],
    });

    expect(result.poolSize).toBe(0);
    expect(result.signalRatio).toBe(0);
    expect(result.topLeak).toBeNull();
    expect(result.metrics.signalRatio).toBe(0);
    expect(result.metrics.roleMismatchRate).toBe(0);
    expect(result.metrics.seniorityMismatchRate).toBe(0);
    expect(result.mustGaps.map((g) => g.criterionId)).toEqual(['C1', 'C2', 'C3']);
  });

  it('excludes duplicates, parse failures, and mismatched scorecard hashes while counting exclusions separately', () => {
    const scorecard = makeScorecard();
    const result = computePoolDiagnostics({
      scorecard,
      candidates: [
        makeScoredCandidate({
          id: 'c1',
          scores: { C1: 3, C2: 3, C3: 2, C4: 2 },
          yearsExperience: 5, // inclusive lower bound for senior [5, 12]
        }),
        makeScoredCandidate({
          id: 'c2',
          scores: { C1: 1, C2: 2, C3: 1, C4: 0 },
          roleFamily: 'Product Management',
          yearsExperience: null, // unknown, NOT a confirmed mismatch
          gateState: 'unknown',
        }),
        {
          candidateId: 'dup',
          status: 'duplicate',
          duplicateOfId: 'c1',
          parseQuality: 'ok',
          scoredAgainstHash: 'hash-1',
          scoreData: null,
        },
        {
          candidateId: 'bad_parse',
          status: 'parse_failed',
          duplicateOfId: null,
          parseQuality: 'fail',
          scoredAgainstHash: null,
          scoreData: null,
        },
        makeScoredCandidate({
          id: 'stale_hash',
          scores: { C1: 0, C2: 0, C3: 0, C4: 0 },
          scoredAgainstHash: 'other-hash',
        }),
      ],
    });

    expect(result.poolSize).toBe(2);
    expect(result.excludedDuplicates).toBe(1);
    expect(result.excludedParseFailures).toBe(1);
    expect(result.tierMix).toEqual({
      strong_yes: 1,
      worth_a_call: 0,
      needs_human_check: 1,
      not_a_fit: 0,
    });
    expect(result.signalRatio).toBe(0.5);
    expect(result.roleMismatchCount).toBe(1);
    expect(result.roleMismatchRate).toBe(0.5);
    expect(result.seniorityMismatchCount).toBe(0);
    expect(result.seniorityMismatchRate).toBe(0);
    expect(result.seniorityUnknownCount).toBe(1);
    // Dealbreaker C5 must NOT be double-counted in mustGaps
    expect(result.mustGaps.some((g) => g.criterionId === 'C5')).toBe(false);
    expect(result.dealbreakerRates[0]).toMatchObject({
      criterionId: 'C5',
      failCount: 0,
      unknownCount: 1,
      failRate: 0,
      unknownRate: 0.5,
      leakScore: 0.25,
    });
    expect(result.metrics.gapRate_C1).toBe(0.5);
    expect(result.metrics.gapRate_C3).toBe(0.5);
    expect(result.metrics.unknownRate_C5).toBe(0.5);
    expect(result.metrics.failRate_C5).toBe(0);
    // Tie between gapRate_C1 (0.5), gapRate_C3 (0.5), roleMismatchRate (0.5) breaks deterministically to must_gap C1
    expect(result.topLeak).toMatchObject({
      diagnosticKey: 'gapRate_C1',
      score: 0.5,
      kind: 'must_gap',
    });
  });

  it('picks dealbreaker fail+0.5*unknown leak score when it exceeds must gaps and mismatch rates', () => {
    const result = computePoolDiagnostics({
      scorecard: makeScorecard(),
      candidates: [
        makeScoredCandidate({
          id: 'c1',
          scores: { C1: 3, C2: 3, C3: 3, C4: 3 },
          gateState: 'fail',
          yearsExperience: 13, // outside senior [5, 12]
        }),
        makeScoredCandidate({
          id: 'c2',
          scores: { C1: 3, C2: 3, C3: 3, C4: 3 },
          gateState: 'unknown',
          yearsExperience: 12, // inclusive upper bound for senior [5, 12]
        }),
      ],
    });

    expect(result.seniorityMismatchCount).toBe(1);
    expect(result.seniorityMismatchRate).toBe(0.5);
    expect(result.dealbreakerRates[0]?.leakScore).toBeCloseTo(0.75, 6);
    expect(result.topLeak).toMatchObject({
      diagnosticKey: 'failRate_C5',
      kind: 'dealbreaker',
    });
    expect(result.topLeak?.score).toBeCloseTo(0.75, 6);
  });

  it('returns null topLeak when pool is non-empty but every leak metric is 0', () => {
    const result = computePoolDiagnostics({
      scorecard: makeScorecard(),
      candidates: [
        makeScoredCandidate({
          id: 'c1',
          scores: { C1: 3, C2: 3, C3: 3, C4: 3 },
          yearsExperience: 7,
        }),
      ],
    });

    expect(result.poolSize).toBe(1);
    expect(result.signalRatio).toBe(1);
    expect(result.topLeak).toBeNull();
  });

  it('recomputes tiers and signalRatio when weightsOverride shifts a candidate across tier thresholds', () => {
    const scorecard = makeScorecard();
    // Candidate strong on C4 (nice, 15->60 under override) and weak on C1/C2/C3 (1->1)
    const cand = makeScoredCandidate({
      id: 'c1',
      scores: { C1: 1, C2: 1, C3: 1, C4: 3 },
      yearsExperience: 6,
    });

    const baseline = computePoolDiagnostics({
      scorecard,
      candidates: [cand],
    });
    expect(baseline.tierMix.not_a_fit).toBe(1);
    expect(baseline.signalRatio).toBe(0);

    const overridden = computePoolDiagnostics({
      scorecard,
      candidates: [cand],
      weightsOverride: { C1: 10, C2: 15, C3: 15, C4: 60, C5: 0 },
    });
    expect(overridden.tierMix.strong_yes).toBe(1);
    expect(overridden.signalRatio).toBe(1);
  });

  it('matches exact snapshot stats on src/fixtures/demo/recorded-demo.json', () => {
    const scorecard = recordedDemo.scorecard as Scorecard;
    const candidates = recordedDemo.candidates.map((c) => ({
      candidateId: c.id,
      status: c.status,
      duplicateOfId: c.duplicateOfId,
      parseQuality: c.parse.quality.level as 'ok' | 'warn' | 'fail',
      scoredAgainstHash: c.scoredAgainstHash,
      scoreData: c.scoreData as DiagnosticsCandidateInput['scoreData'],
    }));

    const diag = computePoolDiagnostics({ scorecard, candidates });

    expect(diag.poolSize).toBe(10);
    expect(diag.excludedDuplicates).toBe(1);
    expect(diag.excludedParseFailures).toBe(1);
    expect(diag.signalRatio).toBe(0.6);
    expect(diag.topLeak?.diagnosticKey).toBe('gapRate_C4');
    expect(diag.topLeak?.score).toBe(0.6);
    expect(diag.metrics.gapRate_C4).toBe(0.6);
    expect(diag.mustGaps.some((g) => g.criterionId === 'C7')).toBe(false);
    expect(diag.seniorityUnknownCount).toBe(1); // Elena Rostova yearsExperience: null
  });
});
