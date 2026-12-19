import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  computeScorecardHash,
  normalizeIntake,
  normalizeScorecard,
  normalizeWeights,
} from '@/lib/engine/scorecard';
import { canonicalJson, sha256Hex } from '@/lib/engine/sha256';
import {
  ScorecardSchema,
  type Criterion,
  type ScorecardLLMOutput,
} from '@/lib/schemas';

function makeCriterion(
  overrides: Partial<ScorecardLLMOutput['criteria'][number]> & { id: string },
): ScorecardLLMOutput['criteria'][number] {
  return {
    name: `Criterion ${overrides.id}`,
    description: `Observable evidence for ${overrides.id}`,
    priority: 'must',
    dealbreaker: false,
    gateMin: 2,
    weight: 25,
    anchors: {
      a0: 'No evidence.',
      a1: 'Buzzword mention only.',
      a2: 'Production delivery shown.',
      a3: 'Owned end-to-end with concrete metrics.',
    },
    source: 'jd',
    ...overrides,
  };
}

function makeBaseRawScorecard(
  overrides: Partial<ScorecardLLMOutput> = {},
): ScorecardLLMOutput {
  return {
    roleTitle: 'AI-First Full-Stack Engineer',
    roleFamily: 'Software Engineering',
    seniority: 'senior',
    summary: 'Build and maintain AI-assisted lead-routing and CRM workflows.',
    criteria: [
      makeCriterion({ id: 'C1', name: 'Shipped LLM features', weight: 30 }),
      makeCriterion({ id: 'C2', name: 'TypeScript full-stack', weight: 25 }),
      makeCriterion({ id: 'C3', name: 'Workflow automation', weight: 25 }),
      makeCriterion({
        id: 'C4',
        name: 'Remote ownership',
        priority: 'nice',
        weight: 20,
      }),
    ],
    impactNodes: [
      {
        id: 'N1',
        label: 'Lead Routing',
        workflow: 'Route inbound leads to CRM with LLM qualification.',
        criterionIds: ['C1', 'C3'],
      },
      {
        id: 'N2',
        label: 'Campaign Ops',
        workflow: 'Automate client campaign webhook syncs.',
        criterionIds: ['C2', 'C3'],
      },
      {
        id: 'N3',
        label: 'Client Reporting',
        workflow: 'Maintain full-stack client attribution dashboards.',
        criterionIds: ['C2'],
      },
      {
        id: 'N4',
        label: 'Internal AI Tools',
        workflow: 'Ship internal LLM helper tools for account managers.',
        criterionIds: ['C1', 'C4'],
      },
    ],
    ...overrides,
  };
}

describe('isomorphic sha256Hex & canonicalJson', () => {
  it('matches Node crypto sha256 bit-for-bit across ASCII and Unicode inputs', () => {
    const samples = [
      '',
      'proofline',
      'The quick brown fox jumps over the lazy dog',
      'a'.repeat(1000),
      canonicalJson({ b: 2, a: [1, { z: '✓', y: '🦄' }] }),
    ];

    for (const sample of samples) {
      const expected = createHash('sha256').update(sample, 'utf8').digest('hex');
      expect(sha256Hex(sample)).toBe(expected);
    }
  });
});

describe('normalizeWeights (largest remainder + bounds)', () => {
  it('renormalizes uneven fractional totals to exact integer sum 100 via largest remainder', () => {
    const weights = normalizeWeights([
      { dealbreaker: false, weight: 1 },
      { dealbreaker: false, weight: 1 },
      { dealbreaker: false, weight: 1 },
      { dealbreaker: false, weight: 0 }, // non-gate 0 lifted to >= 1
    ]);
    expect(weights.reduce((a, b) => a + b, 0)).toBe(100);
    expect(weights.every((w) => Number.isInteger(w) && w >= 1 && w <= 60)).toBe(
      true,
    );
  });

  it('allocates remainder to criteria with highest fractional remainders', () => {
    // Targets: 20, 20, 20, 10, 10, 10 -> sum 90 -> scaled: 22.222, 22.222, 22.222, 11.111, 11.111, 11.111
    // Floors sum to 99; top remainder is 0.222 (index 0) -> gets +1 -> 23
    const weights = normalizeWeights([
      { dealbreaker: false, weight: 20 },
      { dealbreaker: false, weight: 20 },
      { dealbreaker: false, weight: 20 },
      { dealbreaker: false, weight: 10 },
      { dealbreaker: false, weight: 10 },
      { dealbreaker: false, weight: 10 },
    ]);
    expect(weights).toEqual([23, 22, 22, 11, 11, 11]);
    expect(weights.reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('clamps weights exceeding 60 and redistributes remaining mass to sum 100', () => {
    const weights = normalizeWeights([
      { dealbreaker: false, weight: 90 },
      { dealbreaker: false, weight: 10 },
      { dealbreaker: false, weight: 10 },
      { dealbreaker: false, weight: 10 },
    ]);
    expect(weights[0]).toBe(60);
    expect(weights).toEqual([60, 14, 13, 13]);
    expect(weights.reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('keeps pure dealbreaker gates at weight 0 while non-gates sum to 100', () => {
    const weights = normalizeWeights([
      { dealbreaker: false, weight: 25 },
      { dealbreaker: false, weight: 20 },
      { dealbreaker: false, weight: 20 },
      { dealbreaker: false, weight: 15 },
      { dealbreaker: false, weight: 10 },
      { dealbreaker: false, weight: 10 },
      { dealbreaker: true, weight: 0 },
    ]);
    expect(weights).toEqual([25, 20, 20, 15, 10, 10, 0]);
    expect(weights.reduce((a, b) => a + b, 0)).toBe(100);
  });
});

describe('normalizeScorecard', () => {
  it('enforces dealbreaker => must, caps at <= 3 dealbreakers, and allows weight 0 only for gates', () => {
    const raw = makeBaseRawScorecard({
      criteria: [
        makeCriterion({
          id: 'crit-a',
          priority: 'nice',
          dealbreaker: true,
          weight: 0,
          gateMin: 5, // should clamp to 3
        }),
        makeCriterion({
          id: 'crit-b',
          priority: 'nice',
          dealbreaker: true,
          weight: 30,
          gateMin: 0, // should clamp to 1
        }),
        makeCriterion({
          id: 'crit-c',
          priority: 'nice',
          dealbreaker: true,
          weight: 25,
          gateMin: 2,
        }),
        makeCriterion({
          id: 'crit-d',
          priority: 'nice',
          dealbreaker: true, // 4th dealbreaker -> downgraded to false
          weight: 0, // non-gate cannot stay 0
        }),
        makeCriterion({
          id: 'crit-e',
          priority: 'must',
          dealbreaker: false,
          weight: 0, // non-gate cannot stay 0
        }),
      ],
      impactNodes: [
        {
          id: 'X1',
          label: 'Lead Routing',
          workflow: 'Qualify and route inbound leads.',
          criterionIds: ['crit-a', 'crit-b'],
        },
        {
          id: 'X2',
          label: 'Campaign Ops',
          workflow: 'Sync campaign events.',
          criterionIds: ['crit-b', 'crit-c'],
        },
        {
          id: 'X3',
          label: 'Reporting',
          workflow: 'Client reporting pipelines.',
          criterionIds: ['crit-d'],
        },
        {
          id: 'X4',
          label: 'Internal AI',
          workflow: 'Internal automation helpers.',
          criterionIds: ['crit-e'],
        },
      ],
    });

    const normalized = normalizeScorecard(raw);
    expect(() => ScorecardSchema.parse(normalized)).not.toThrow();

    // Re-IDs criteria cleanly C1..C5
    expect(normalized.criteria.map((c) => c.id)).toEqual([
      'C1',
      'C2',
      'C3',
      'C4',
      'C5',
    ]);

    // First 3 dealbreakers forced to must; 4th cleared
    expect(normalized.criteria.filter((c) => c.dealbreaker)).toHaveLength(3);
    for (const c of normalized.criteria) {
      if (c.dealbreaker) {
        expect(c.priority).toBe('must');
      }
      if (c.weight === 0) {
        expect(c.dealbreaker).toBe(true);
      }
    }

    // Pure gate stays 0, non-gates lifted >= 1, sum === 100
    expect(normalized.criteria[0].weight).toBe(0);
    expect(normalized.criteria[0].gateMin).toBe(3);
    expect(normalized.criteria[1].gateMin).toBe(1);
    expect(normalized.criteria[3].dealbreaker).toBe(false);
    expect(normalized.criteria[3].weight).toBeGreaterThanOrEqual(1);
    expect(normalized.criteria[4].weight).toBeGreaterThanOrEqual(1);
    expect(
      normalized.criteria.reduce((sum, c) => sum + c.weight, 0),
    ).toBe(100);
  });

  it('drops dangling criterion links from impactNodes and keeps valid remapped links', () => {
    const raw = makeBaseRawScorecard({
      impactNodes: [
        {
          id: 'N1',
          label: 'Lead Routing',
          workflow: 'Qualify leads.',
          criterionIds: ['C1', 'C99', 'NON_EXISTENT'],
        },
        {
          id: 'N2',
          label: 'Campaign Ops',
          workflow: 'Sync webhooks.',
          criterionIds: ['C2', 'C3', 'C88'],
        },
        {
          id: 'N3',
          label: 'Reporting',
          workflow: 'Build dashboards.',
          criterionIds: ['C2', 'C2', 'C4'], // duplicate C2 deduped
        },
        {
          id: 'N4',
          label: 'Internal Tools',
          workflow: 'Ship AI assistants.',
          criterionIds: ['C1'],
        },
        {
          id: 'N5',
          label: 'Orphan Node',
          workflow: 'All dangling links should be dropped.',
          criterionIds: ['C99', 'C77'],
        },
      ],
    });

    const normalized = normalizeScorecard(raw);
    expect(normalized.impactNodes).toHaveLength(4);
    expect(normalized.impactNodes[0].criterionIds).toEqual(['C1']);
    expect(normalized.impactNodes[1].criterionIds).toEqual(['C2', 'C3']);
    expect(normalized.impactNodes[2].criterionIds).toEqual(['C2', 'C4']);
    expect(normalized.impactNodes[3].criterionIds).toEqual(['C1']);
    for (const node of normalized.impactNodes) {
      for (const cid of node.criterionIds) {
        expect(['C1', 'C2', 'C3', 'C4']).toContain(cid);
      }
    }
  });

  it('derives topPriorities from the 3 highest-weight criteria', () => {
    const raw = makeBaseRawScorecard({
      criteria: [
        makeCriterion({ id: 'C1', weight: 10, priority: 'nice' }),
        makeCriterion({ id: 'C2', weight: 35, priority: 'must' }),
        makeCriterion({ id: 'C3', weight: 25, priority: 'must' }),
        makeCriterion({ id: 'C4', weight: 30, priority: 'must' }),
      ],
    });

    const normalized = normalizeScorecard(raw);
    expect(normalized.topPriorities).toEqual(['C2', 'C4', 'C3']);
  });

  it('computes a canonical SHA-256 hash that is stable under object key reordering', () => {
    const normalized = normalizeScorecard(makeBaseRawScorecard());

    // Rebuild criteria with completely reversed property insertion orders (including nested anchors).
    const reorderedCriteria: Criterion[] = normalized.criteria.map((c) => ({
      source: c.source,
      weight: c.weight,
      anchors: {
        a3: c.anchors.a3,
        a2: c.anchors.a2,
        a1: c.anchors.a1,
        a0: c.anchors.a0,
      },
      gateMin: c.gateMin,
      dealbreaker: c.dealbreaker,
      priority: c.priority,
      description: c.description,
      name: c.name,
      id: c.id,
    }));

    expect(computeScorecardHash(reorderedCriteria)).toBe(normalized.hash);
    expect(normalized.hash).toMatch(/^[a-f0-9]{64}$/);

    // Changing any weight changes the hash.
    const tweaked: Criterion[] = normalized.criteria.map((c, idx) =>
      idx === 0
        ? { ...c, weight: c.weight - 1 }
        : idx === 1
          ? { ...c, weight: c.weight + 1 }
          : c,
    );
    expect(computeScorecardHash(tweaked)).not.toBe(normalized.hash);
  });

  it('sets lockedAt cleanly when locking and preserves deterministic hash', () => {
    const unlocked = normalizeScorecard(makeBaseRawScorecard(), {
      lockedAt: null,
    });
    expect(unlocked.lockedAt).toBeNull();

    const lockTimestamp = '2026-12-19T14:30:00.000Z';
    const locked = normalizeScorecard(unlocked, { lockedAt: lockTimestamp });
    expect(locked.lockedAt).toBe(lockTimestamp);
    expect(locked.hash).toBe(unlocked.hash);
  });
});

describe('normalizeIntake', () => {
  it('bounds fields, reconciles recommendedOption to valid options, and normalizes roleFamily', () => {
    const normalized = normalizeIntake({
      roleTitle: '  AI-First Full-Stack Engineer  ',
      roleFamily: 'Software Engineering / AI',
      seniority: 'senior',
      conflicts: [
        {
          jdSays: 'Junior-friendly role requiring 6+ years',
          realitySays: 'HM cares about shipped production automations',
          severity: 'high',
          suggestedResolution: 'Target mid-to-senior builders with shipped LLM work.',
        },
      ],
      vagueClaims: [
        {
          phrase: 'rockstar',
          whyVague: 'Unmeasurable buzzword.',
          sharperRewrite: 'Shipped and maintained full-stack features end-to-end.',
        },
      ],
      unicornAlert: {
        triggered: true,
        reasons: ['5+ years production LLMs combined with junior-friendly leveling'],
        relaxSuggestion: 'Replace years of LLM tenure with shipped production LLM features.',
      },
      framingQuestions: [
        {
          id: 'q 1',
          question: 'Prioritize LLM feature depth or agency marketing ops?',
          whyItMatters: 'Sets top criterion weight.',
          options: ['Shipped LLM features', 'Agency marketing ops'],
          recommendedOption: 'Non-existent option', // should fall back to options[0]
        },
        {
          id: 'Q2',
          question: 'Enforce hands-on coding recency as a dealbreaker gate?',
          whyItMatters: 'Prevents purely managerial profiles from auto-passing.',
          options: ['Yes, gate on last 2 years', 'No, evaluate holistically'],
          recommendedOption: 'Yes, gate on last 2 years',
        },
        {
          id: 'Q3',
          question: 'Treat timezone overlap as must-have or nice-to-have?',
          whyItMatters: 'Matches HM Slack notes on US Eastern overlap.',
          options: ['4h+ US Eastern overlap', 'Async-only'],
          recommendedOption: '4h+ US Eastern overlap',
        },
      ],
    });

    expect(normalized.roleFamily).toBe('software_engineering_ai');
    expect(normalized.unicornAlert.triggered).toBe(true);
    expect(normalized.framingQuestions[0].id).toBe('q1');
    expect(normalized.framingQuestions[0].recommendedOption).toBe(
      'Shipped LLM features',
    );
  });
});
