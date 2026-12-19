import { describe, expect, it } from 'vitest';
import { computeFlipCondition } from '@/lib/engine/flip';
import { evaluateCandidate, rankCandidates } from '@/lib/engine/score';
import { makeFixtureScorecard } from '@/lib/engine/__fixtures__/scorecard-fixture';
import type {
  CriterionEval,
  CriterionVerification,
  Scorecard,
} from '@/lib/schemas';

function buildFullProfile(
  scorecard: Scorecard,
  scores: Record<string, number>,
  overrides?: {
    entailment?: Record<string, CriterionVerification['entailment']>;
    quoteState?: Record<string, CriterionVerification['quoteState']>;
    evidenceState?: Record<string, CriterionEval['evidenceState']>;
    strength?: Record<string, CriterionEval['evidenceStrength']>;
    artifact?: Record<string, CriterionVerification['artifact']>;
  },
) {
  const criteriaEvals: CriterionEval[] = scorecard.criteria.map((c) => {
    const score = scores[c.id] ?? 0;
    const evidenceState =
      overrides?.evidenceState?.[c.id] ?? (score > 0 ? 'present' : 'absent');
    const quote =
      evidenceState === 'absent'
        ? ''
        : `Shipped production work for ${c.id} with 24 workflows.`;
    return {
      criterionId: c.id,
      score,
      evidenceState,
      quote,
      evidenceStrength:
        overrides?.strength?.[c.id] ??
        (quote ? 'concrete_scope_or_metric' : 'none'),
      rationale: 'Fixture profile.',
    };
  });

  const verification: CriterionVerification[] = scorecard.criteria.map((c) => {
    const ev = criteriaEvals.find((e) => e.criterionId === c.id)!;
    const quoteState =
      overrides?.quoteState?.[c.id] ??
      (ev.quote ? 'verified_span' : 'none');
    const entailment =
      overrides?.entailment?.[c.id] ??
      (quoteState === 'verified_span' ? 'entails' : 'no_evidence');
    const artifact = overrides?.artifact?.[c.id] ?? 'none';
    return {
      criterionId: c.id,
      quoteState,
      span:
        quoteState === 'verified_span'
          ? { start: 0, end: ev.quote.length, similarity: 1 }
          : null,
      entailment,
      strength:
        artifact === 'verified_in_artifact'
          ? 'artifact_verified'
          : ev.evidenceStrength,
      artifact,
    };
  });

  return { criteriaEvals, verification };
}

function makeLanternfieldScorecard(): Scorecard {
  return {
    version: 1,
    roleTitle: 'AI-First Full-Stack Engineer',
    roleFamily: 'software_engineering',
    seniority: 'senior',
    summary: 'Lanternfield demo scorecard.',
    criteria: [
      { id: 'C1', name: 'Shipped LLM features', description: 'LLM in prod', priority: 'must', dealbreaker: false, gateMin: 2, weight: 25, anchors: { a0: '0', a1: '1', a2: '2', a3: '3' }, source: 'hm_notes' },
      { id: 'C2', name: 'TypeScript full-stack', description: 'Next.js APIs', priority: 'must', dealbreaker: false, gateMin: 2, weight: 20, anchors: { a0: '0', a1: '1', a2: '2', a3: '3' }, source: 'jd' },
      { id: 'C3', name: 'Workflow automation', description: 'CRM webhooks', priority: 'must', dealbreaker: false, gateMin: 2, weight: 20, anchors: { a0: '0', a1: '1', a2: '2', a3: '3' }, source: 'hm_notes' },
      { id: 'C4', name: 'Small remote ownership', description: 'Autonomous shipping', priority: 'must', dealbreaker: false, gateMin: 2, weight: 15, anchors: { a0: '0', a1: '1', a2: '2', a3: '3' }, source: 'hm_notes' },
      { id: 'C5', name: 'Data & reporting', description: 'SQL attribution', priority: 'nice', dealbreaker: false, gateMin: 2, weight: 10, anchors: { a0: '0', a1: '1', a2: '2', a3: '3' }, source: 'jd' },
      { id: 'C6', name: 'Growth domain', description: 'Marketing agency', priority: 'nice', dealbreaker: false, gateMin: 2, weight: 10, anchors: { a0: '0', a1: '1', a2: '2', a3: '3' }, source: 'jd' },
      { id: 'C7', name: 'Recent coding gate', description: 'Hands-on last 2 yrs', priority: 'must', dealbreaker: true, gateMin: 2, weight: 0, anchors: { a0: '0', a1: '1', a2: '2', a3: '3' }, source: 'hm_notes' },
    ],
    topPriorities: ['C1', 'C2', 'C3'],
    impactNodes: [
      { id: 'N1', label: 'Lead Routing', workflow: 'Qualify leads', criterionIds: ['C3', 'C1'] },
      { id: 'N2', label: 'Campaign Ops', workflow: 'Sync webhooks', criterionIds: ['C3', 'C2'] },
      { id: 'N3', label: 'Client Reporting', workflow: 'SQL views', criterionIds: ['C5', 'C2'] },
      { id: 'N4', label: 'Internal AI', workflow: 'QA helpers', criterionIds: ['C1', 'C4'] },
    ],
    lockedAt: '2026-12-01T00:00:00.000Z',
    hash: 'lanternfield-hash',
  };
}

describe('computeFlipCondition (spec §3.11)', () => {
  it('emits "#7 → #2 if \\"Shipped LLM features\\" scores 3 in a 10-min screen" on a fixture-like pool', () => {
    const scorecard = makeLanternfieldScorecard();

    const pool = [
      // #1 strong_yes Fit=100
      { id: 'c1', ...buildFullProfile(scorecard, { C1: 3, C2: 3, C3: 3, C4: 3, C5: 3, C6: 3, C7: 3 }) },
      // #2 strong_yes Fit=80 (C1=2, C2=3, C3=3, C4=2, C5=2, C6=2) => (50+60+60+30+20+20)/3 = 240/3 = 80
      { id: 'c2', ...buildFullProfile(scorecard, { C1: 2, C2: 3, C3: 3, C4: 2, C5: 2, C6: 2, C7: 3 }) },
      // #3 strong_yes Fit=76.67
      { id: 'c3', ...buildFullProfile(scorecard, { C1: 2, C2: 3, C3: 3, C4: 2, C5: 1, C6: 2, C7: 3 }) },
      // #4 strong_yes Fit=75
      { id: 'c4', ...buildFullProfile(scorecard, { C1: 3, C2: 2, C3: 2, C4: 2, C5: 2, C6: 2, C7: 3 }) },
      // #5 strong_yes Fit=73.33
      { id: 'c5', ...buildFullProfile(scorecard, { C1: 2, C2: 2, C3: 3, C4: 2, C5: 2, C6: 2, C7: 3 }) },
      // #6 strong_yes Fit=71.67
      { id: 'c6', ...buildFullProfile(scorecard, { C1: 2, C2: 2, C3: 2, C4: 3, C5: 2, C6: 2, C7: 3 }) },
      // #7 worth_a_call Fit=58.33 (C1=0 absent! If C1->3 => Fit=83.33, Cov>=80 => strong_yes #2!)
      { id: 'c7', ...buildFullProfile(scorecard, { C1: 0, C2: 3, C3: 3, C4: 2, C5: 2, C6: 0, C7: 3 }) },
    ];
    // Adjust c3 so c2 is 80 and c3..c6 are strictly < 83.33 (specifically make c1=100, c2=80, c3=78, c4=75, c5=73, c6=71)
    pool[2] = { id: 'c3', ...buildFullProfile(scorecard, { C1: 2, C2: 3, C3: 3, C4: 2, C5: 1, C6: 2, C7: 3 }) }; // (50+60+60+30+10+20)/3 = 76.67
    pool[6] = { id: 'c7', ...buildFullProfile(scorecard, { C1: 0, C2: 3, C3: 3, C4: 2, C5: 2, C6: 0, C7: 3 }) }; // (0+60+60+30+20+0)/3 = 56.67, Cov=65 -> worth_a_call; +25 => 81.67 -> strong_yes #2!

    const evaluations = pool.map((p) =>
      evaluateCandidate({
        candidateId: p.id,
        scorecard,
        criteriaEvals: p.criteriaEvals,
        verification: p.verification,
      }),
    );
    const ranked = rankCandidates(evaluations);
    expect(ranked.find((r) => r.candidateId === 'c7')?.rank).toBe(7);

    const flip = computeFlipCondition({
      candidateId: 'c7',
      scorecard,
      candidates: pool.map((p) => ({
        candidateId: p.id,
        criteriaEvals: p.criteriaEvals,
        verification: p.verification,
        parseQuality: 'ok' as const,
        duplicateOf: null,
      })),
    });

    expect(flip).not.toBeNull();
    expect(flip!.currentRank).toBe(7);
    expect(flip!.newRank).toBe(2);
    expect(flip!.criterionId).toBe('C1');
    expect(flip!.copy).toBe('#7 → #2 if "Shipped LLM features" scores 3 in a 10-min screen');
  });

  it('skips candidates with a confirmed fail dealbreaker gate and skips non-borderline #1 strong_yes', () => {
    const scorecard = makeLanternfieldScorecard();
    const pool = [
      { id: 'top1', ...buildFullProfile(scorecard, { C1: 3, C2: 3, C3: 3, C4: 3, C5: 3, C6: 2, C7: 3 }) },
      { id: 'top2', ...buildFullProfile(scorecard, { C1: 3, C2: 3, C3: 2, C4: 3, C5: 2, C6: 2, C7: 3 }) },
      {
        id: 'gate-fail',
        ...buildFullProfile(
          scorecard,
          { C1: 3, C2: 3, C3: 3, C4: 3, C5: 3, C6: 3, C7: 0 },
          { evidenceState: { C7: 'contradicted' }, entailment: { C7: 'entails' } },
        ),
      },
    ];

    expect(
      computeFlipCondition({
        candidateId: 'gate-fail',
        scorecard,
        candidates: pool.map((p) => ({
          candidateId: p.id,
          criteriaEvals: p.criteriaEvals,
          verification: p.verification,
        })),
      }),
    ).toBeNull();

    expect(
      computeFlipCondition({
        candidateId: 'top1',
        scorecard,
        candidates: pool.map((p) => ({
          candidateId: p.id,
          criteriaEvals: p.criteriaEvals,
          verification: p.verification,
        })),
      }),
    ).toBeNull();
  });

  it('breaks ties by highest weight then lowest criterionId and returns null when there is no rank gain', () => {
    const scorecard = makeFixtureScorecard(); // C1=30, C2=30, C3=20, C4=20
    const leader = {
      candidateId: 'leader',
      ...buildFullProfile(scorecard, { C1: 3, C2: 3, C3: 3, C4: 3 }),
    };
    // Challenger has C1=0, C2=0 (tied w=30!), C3=2, C4=2 => Fit = 26.67, Upside = 86.67, Cov = 40 -> worth_a_call #2
    // Flipping either C1 or C2 gives Fit=56.67, Cov=70 -> still #2 (no rank gain, no tier improvement -> null)!
    // Wait: if we have 3rd candidate at #2 with Fit=50 (worth_a_call), flipping C1 OR C2 jumps challenger from #3 -> #2, tie-breaking by max weight (30) then lowest id ('C1')!
    const mid = {
      candidateId: 'mid',
      ...buildFullProfile(scorecard, { C1: 2, C2: 1, C3: 2, C4: 1 }), // Fit=(60+30+40+20)/3=50, Cov=100 -> worth_a_call #2
    };
    const challenger = {
      candidateId: 'chal',
      ...buildFullProfile(scorecard, { C1: 0, C2: 0, C3: 2, C4: 2 }), // Fit=(40+40)/3=26.67, Cov=40, Upside=86.67 -> worth_a_call #3
    };

    const tieFlip = computeFlipCondition({
      candidateId: 'chal',
      scorecard,
      candidates: [leader, mid, challenger],
    });
    expect(tieFlip).not.toBeNull();
    expect(tieFlip!.criterionId).toBe('C1');
    expect(tieFlip!.currentRank).toBe(3);
    expect(tieFlip!.newRank).toBe(2);

    // No rank gain or tier improvement: leader (Fit 100) + slightly behind worth_a_call #2
    // Only C4=2 (q=0.8 unchecked) can move to 3, raising Fit from 60 to 66.67 (still #2 worth_a_call)!
    const noFlipCand = {
      candidateId: 'noflip',
      ...buildFullProfile(
        scorecard,
        { C1: 2, C2: 2, C3: 1, C4: 2 },
        { entailment: { C1: 'entails', C2: 'entails', C3: 'entails', C4: 'unchecked' } },
      ),
    };
    // Wait: Fit = (60+60+20+40)/3 = 60, Cov = 30+30+20+16 = 96 -> worth_a_call #2.
    // Flipping C4 (only item with q < 1) -> Fit = (60+60+20+60)/3 = 66.67 (< 70!), still worth_a_call #2!
    const noFlipRes = computeFlipCondition({
      candidateId: 'noflip',
      scorecard,
      candidates: [leader, noFlipCand],
    });
    expect(noFlipRes).toBeNull();
  });

  it('clears unknown dealbreaker gate and downgrade trigger on hypothetical criterion', () => {
    const scorecard = makeLanternfieldScorecard();
    const pool = [
      { id: 'c1', ...buildFullProfile(scorecard, { C1: 3, C2: 3, C3: 3, C4: 3, C5: 3, C6: 3, C7: 3 }) },
      { id: 'c2', ...buildFullProfile(scorecard, { C1: 2, C2: 2, C3: 2, C4: 2, C5: 1, C6: 1, C7: 3 }) }, // Fit=60 worth_a_call #2
      {
        id: 'ambig',
        ...buildFullProfile(
          scorecard,
          { C1: 3, C2: 3, C3: 3, C4: 3, C5: 2, C6: 2, C7: 0 },
          { evidenceState: { C7: 'absent' } },
        ),
      },
    ];
    // C7 is unknown gate => ambig is needs_human_check (#3). Hypothetical C7 -> pass jumps #3 → #2 (strong_yes)!
    const flip = computeFlipCondition({
      candidateId: 'ambig',
      scorecard,
      candidates: pool.map((p) => ({
        candidateId: p.id,
        criteriaEvals: p.criteriaEvals,
        verification: p.verification,
      })),
    });
    expect(flip).not.toBeNull();
    expect(flip!.criterionId).toBe('C7');
    expect(flip!.currentRank).toBe(3);
    expect(flip!.newRank).toBe(2);
    expect(flip!.tierImproved).toBe(true);
    expect(flip!.newTier).toBe('strong_yes');
    expect(flip!.copy).toBe('#3 → #2 if "Recent coding gate" scores 3 in a 10-min screen');
  });
});
