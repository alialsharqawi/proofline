import { describe, expect, it } from 'vitest';
import { applyLinkVerdicts } from './artifacts';
import { evaluateCandidate } from './score';
import type {
  CriterionEval,
  CriterionVerification,
  LinkVerdict,
  Scorecard,
} from '@/lib/schemas';

const baseScorecard: Scorecard = {
  version: 1,
  roleTitle: 'AI-First Full-Stack Engineer',
  roleFamily: 'software_engineering',
  seniority: 'mid',
  summary: 'Ship LLM workflows and TypeScript full-stack features.',
  criteria: [
    {
      id: 'C1',
      name: 'Shipped LLM features',
      description: 'Built and shipped LLM features in production',
      priority: 'must',
      dealbreaker: false,
      gateMin: 2,
      weight: 40,
      anchors: { a0: 'None', a1: 'Buzz', a2: 'Demo', a3: 'Prod' },
      source: 'jd',
    },
    {
      id: 'C2',
      name: 'TypeScript full-stack',
      description: 'Next.js and Node APIs',
      priority: 'must',
      dealbreaker: false,
      gateMin: 2,
      weight: 30,
      anchors: { a0: 'None', a1: 'Basic', a2: 'Solid', a3: 'Strong' },
      source: 'jd',
    },
    {
      id: 'C3',
      name: 'Reporting',
      description: 'SQL and attribution',
      priority: 'nice',
      dealbreaker: false,
      gateMin: 2,
      weight: 30,
      anchors: { a0: 'None', a1: 'Basic', a2: 'Solid', a3: 'Strong' },
      source: 'hm_notes',
    },
  ],
  topPriorities: ['C1', 'C2', 'C3'],
  impactNodes: [
    { id: 'N1', label: 'AI Tools', workflow: 'Ship AI features', criterionIds: ['C1'] },
    { id: 'N2', label: 'Web', workflow: 'Build APIs', criterionIds: ['C2'] },
    { id: 'N3', label: 'Ops', workflow: 'Reporting', criterionIds: ['C3'] },
    { id: 'N4', label: 'Core', workflow: 'Full stack', criterionIds: ['C1', 'C2'] },
  ],
  lockedAt: '2026-12-19T12:00:00.000Z',
  hash: 'abc123',
};

const baseEvals: CriterionEval[] = [
  {
    criterionId: 'C1',
    score: 3,
    evidenceState: 'present',
    quote: 'Built AI automations for 120 clients',
    evidenceStrength: 'concrete_scope_or_metric',
    rationale: 'Clear shipped claim.',
  },
  {
    criterionId: 'C2',
    score: 3,
    evidenceState: 'present',
    quote: 'Built Next.js APIs serving 50k requests',
    evidenceStrength: 'concrete_scope_or_metric',
    rationale: 'Strong TS.',
  },
  {
    criterionId: 'C3',
    score: 2,
    evidenceState: 'present',
    quote: 'Maintained weekly SQL attribution dashboards',
    evidenceStrength: 'concrete_scope_or_metric',
    rationale: 'Solid reporting.',
  },
];

const baseVerification: CriterionVerification[] = baseEvals.map((e) => ({
  criterionId: e.criterionId,
  quoteState: 'verified_span',
  span: { start: 0, end: e.quote.length, similarity: 1 },
  entailment: 'entails',
  strength: 'concrete_scope_or_metric',
  artifact: 'none',
}));

function makeVerdict(partial: Partial<LinkVerdict>): LinkVerdict {
  return {
    url: 'https://github.com/demo/repo',
    kind: 'github_repo',
    verdict: 'claim_only',
    reasons: [],
    signals: {
      fork: null,
      ownerCommitsInLast5: null,
      hasReadme: null,
      hasTests: null,
      primaryLanguage: null,
      pushedAt: null,
      languageMatch: null,
      httpStatus: 200,
    },
    criterionIds: ['C1'],
    cache: 'snapshot',
    ...partial,
  };
}

describe('applyLinkVerdicts', () => {
  it('forces s\' = 0 and downgrade trigger on contradiction without tainting unrelated criteria', () => {
    const updated = applyLinkVerdicts(
      baseVerification,
      [makeVerdict({ verdict: 'contradiction', criterionIds: ['C1'] })],
      baseEvals,
    );

    expect(updated.find((v) => v.criterionId === 'C1')?.artifact).toBe('contradiction');
    expect(updated.find((v) => v.criterionId === 'C2')?.artifact).toBe('none');
    expect(updated.find((v) => v.criterionId === 'C3')?.artifact).toBe('none');

    const result = evaluateCandidate({
      candidateId: 'marcus',
      scorecard: baseScorecard,
      criteriaEvals: baseEvals,
      verification: updated,
    });

    const c1 = result.perCriterion.find((c) => c.criterionId === 'C1')!;
    const c2 = result.perCriterion.find((c) => c.criterionId === 'C2')!;
    expect(c1.effectiveScore).toBe(0);
    expect(c1.downgradeTriggered).toBe(true);
    expect(c2.effectiveScore).toBe(3);
    expect(result.tier).toBe('needs_human_check');
  });

  it('sets strength to artifact_verified and q = 1 on verified_in_artifact', () => {
    const partialVerif = baseVerification.map((v) =>
      v.criterionId === 'C1'
        ? { ...v, entailment: 'partial' as const, strength: 'buzzword_only' as const }
        : v,
    );
    const updated = applyLinkVerdicts(
      partialVerif,
      [makeVerdict({ verdict: 'verified_in_artifact', criterionIds: ['C1'] })],
      baseEvals,
    );

    const c1Verif = updated.find((v) => v.criterionId === 'C1')!;
    expect(c1Verif.artifact).toBe('verified_in_artifact');
    expect(c1Verif.strength).toBe('artifact_verified');

    const result = evaluateCandidate({
      candidateId: 'nadia',
      scorecard: baseScorecard,
      criteriaEvals: baseEvals,
      verification: updated,
    });
    expect(result.perCriterion.find((c) => c.criterionId === 'C1')?.evidenceQuality).toBe(1);
  });

  it('gives contradiction precedence over verified_in_artifact on the same criterion', () => {
    const updated = applyLinkVerdicts(
      baseVerification,
      [
        makeVerdict({ url: 'https://github.com/a/good', verdict: 'verified_in_artifact', criterionIds: ['C1'] }),
        makeVerdict({ url: 'https://github.com/a/fork', verdict: 'contradiction', criterionIds: ['C1'] }),
      ],
      baseEvals,
    );
    expect(updated.find((v) => v.criterionId === 'C1')?.artifact).toBe('contradiction');
  });

  it('never marks profile_only, reachable, unreachable, or blocked as verified or contradiction', () => {
    const updated = applyLinkVerdicts(
      baseVerification,
      [
        makeVerdict({ kind: 'github_profile', verdict: 'profile_only', criterionIds: ['C1'] }),
        makeVerdict({ kind: 'web', verdict: 'reachable', criterionIds: ['C2'] }),
        makeVerdict({ kind: 'web', verdict: 'blocked', criterionIds: ['C3'] }),
      ],
      baseEvals,
    );

    for (const v of updated) {
      expect(v.artifact).toBe('none');
    }
  });
});
