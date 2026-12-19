import { describe, expect, it } from 'vitest';
import {
  formatProofChips,
  selectTopEvidence,
} from '@/lib/engine/evidence';
import { makeFixtureScorecard } from '@/lib/engine/__fixtures__/scorecard-fixture';
import type {
  CriterionEval,
  CriterionVerification,
} from '@/lib/schemas';

describe('selectTopEvidence (spec §3.9)', () => {
  it('sorts verified evidence by w_i * s\'_i * q_i desc and tie-breaks entails > partial > unchecked', () => {
    const scorecard = makeFixtureScorecard(); // C1=30, C2=30, C3=20, C4=20
    const evals: CriterionEval[] = [
      // C1: w=30, s'=2, q=0.8 (unchecked) => 30 * 2 * 0.8 = 48
      { criterionId: 'C1', score: 2, evidenceState: 'present', quote: 'Shipped 2 internal LLM bots.', evidenceStrength: 'concrete_scope_or_metric', rationale: 'r1' },
      // C2: w=30, s'=2, q=1.0 (entails) => 60
      { criterionId: 'C2', score: 2, evidenceState: 'present', quote: 'Built Next.js APIs for 12 clients.', evidenceStrength: 'concrete_scope_or_metric', rationale: 'r2' },
      // C3: w=20, s'=3, q=1.0 (entails) => 60 (TIED with C2 on product & entails! Should break tie by criterionId or remain stable)
      { criterionId: 'C3', score: 3, evidenceState: 'present', quote: 'Automated 18 HubSpot webhooks with 99.9% SLA.', evidenceStrength: 'concrete_scope_or_metric', rationale: 'r3' },
      // C4: w=20, s'=3, q=0.6 (partial) => 36
      { criterionId: 'C4', score: 3, evidenceState: 'present', quote: 'Owned SQL attribution views across channels.', evidenceStrength: 'concrete_scope_or_metric', rationale: 'r4' },
    ];

    const verifs: CriterionVerification[] = [
      { criterionId: 'C1', quoteState: 'verified_span', span: { start: 0, end: 28, similarity: 1 }, entailment: 'unchecked', strength: 'concrete_scope_or_metric', artifact: 'none' },
      { criterionId: 'C2', quoteState: 'verified_span', span: { start: 0, end: 34, similarity: 1 }, entailment: 'entails', strength: 'concrete_scope_or_metric', artifact: 'none' },
      { criterionId: 'C3', quoteState: 'verified_span', span: { start: 0, end: 45, similarity: 1 }, entailment: 'entails', strength: 'concrete_scope_or_metric', artifact: 'verified_in_artifact' },
      { criterionId: 'C4', quoteState: 'verified_span', span: { start: 0, end: 44, similarity: 1 }, entailment: 'partial', strength: 'concrete_scope_or_metric', artifact: 'none' },
    ];

    const top = selectTopEvidence({
      scorecard,
      criteriaEvals: evals,
      verification: verifs,
    });

    expect(top).toHaveLength(3);
    expect(top.map((item) => item.criterionId)).toEqual(['C2', 'C3', 'C1']);
    expect(top.every((item) => !item.isWarning)).toBe(true);
    expect(top[1]!.chips.artifact).toBe('artifact ✓');
    expect(top[0]!.chips.span).toBe('✓ span');
    expect(top[0]!.chips.entailment).toBe('entails');
    expect(top[2]!.chips.entailment).toBe('unchecked');
  });

  it('breaks exact product ties by entails > partial > unchecked', () => {
    const scorecard = makeFixtureScorecard(); // C1=30, C2=30, C3=20, C4=20
    const evals: CriterionEval[] = [
      // C1: w=30, s'=3, q=0.6 (partial) => 54
      { criterionId: 'C1', score: 3, evidenceState: 'present', quote: 'Built LLM workflows across 3 apps.', evidenceStrength: 'concrete_scope_or_metric', rationale: 'r1' },
      // C2: w=30, s'=2, q=0.8 (unchecked) => 48 (Wait: let's make C2 also 54 via override w=30, s'=3, partial vs C3 w=27, s'=2, entails!)
      { criterionId: 'C2', score: 3, evidenceState: 'present', quote: 'Built TypeScript APIs across 5 services.', evidenceStrength: 'concrete_scope_or_metric', rationale: 'r2' },
      { criterionId: 'C3', score: 2, evidenceState: 'present', quote: 'Built webhook sync for 10 teams.', evidenceStrength: 'concrete_scope_or_metric', rationale: 'r3' },
      { criterionId: 'C4', score: 0, evidenceState: 'absent', quote: '', evidenceStrength: 'none', rationale: 'r4' },
    ];
    const verifs: CriterionVerification[] = [
      { criterionId: 'C1', quoteState: 'verified_span', span: { start: 0, end: 34, similarity: 1 }, entailment: 'partial', strength: 'concrete_scope_or_metric', artifact: 'none' },
      { criterionId: 'C2', quoteState: 'verified_span', span: { start: 0, end: 40, similarity: 1 }, entailment: 'partial', strength: 'concrete_scope_or_metric', artifact: 'none' },
      { criterionId: 'C3', quoteState: 'verified_span', span: { start: 0, end: 32, similarity: 1 }, entailment: 'entails', strength: 'concrete_scope_or_metric', artifact: 'none' },
      { criterionId: 'C4', quoteState: 'none', span: null, entailment: 'no_evidence', strength: 'none', artifact: 'none' },
    ];
    // Override weights so C1 (w=30, s'=3, partial=0.6 -> 54) == C3 (w=27, s'=2, entails=1.0 -> 54)
    const top = selectTopEvidence({
      scorecard,
      criteriaEvals: evals,
      verification: verifs,
      weightsOverride: { C1: 30, C2: 30, C3: 27, C4: 13 },
    });

    expect(top.map((item) => item.criterionId)).toEqual(['C3', 'C1', 'C2']);
  });

  it('fills fewer than 3 verified slots honestly with unverified or flagged non-empty quotes marked warning', () => {
    const scorecard = makeFixtureScorecard();
    const evals: CriterionEval[] = [
      { criterionId: 'C1', score: 3, evidenceState: 'present', quote: 'Built AI automations cutting triage by 64%.', evidenceStrength: 'concrete_scope_or_metric', rationale: 'r1' },
      { criterionId: 'C2', score: 2, evidenceState: 'present', quote: 'Claimed Next.js mastery not found verbatim.', evidenceStrength: 'concrete_scope_or_metric', rationale: 'r2' },
      { criterionId: 'C3', score: 3, evidenceState: 'present', quote: 'Built AI automations with empty fork repo.', evidenceStrength: 'concrete_scope_or_metric', rationale: 'r3' },
      { criterionId: 'C4', score: 0, evidenceState: 'absent', quote: '', evidenceStrength: 'none', rationale: 'r4' },
    ];
    const verifs: CriterionVerification[] = [
      { criterionId: 'C1', quoteState: 'verified_span', span: { start: 0, end: 43, similarity: 1 }, entailment: 'entails', strength: 'concrete_scope_or_metric', artifact: 'claim_only' },
      { criterionId: 'C2', quoteState: 'unverified', span: null, entailment: 'no_evidence', strength: 'concrete_scope_or_metric', artifact: 'none' },
      { criterionId: 'C3', quoteState: 'verified_span', span: { start: 0, end: 42, similarity: 1 }, entailment: 'weak_or_unrelated', strength: 'concrete_scope_or_metric', artifact: 'contradiction' },
      { criterionId: 'C4', quoteState: 'none', span: null, entailment: 'no_evidence', strength: 'none', artifact: 'none' },
    ];

    const top = selectTopEvidence({
      scorecard,
      criteriaEvals: evals,
      verification: verifs,
    });

    expect(top).toHaveLength(3);
    // Slot 1: clean verified C1
    expect(top[0]!.criterionId).toBe('C1');
    expect(top[0]!.isWarning).toBe(false);
    expect(top[0]!.chips.artifact).toBe('claim only');

    // Remaining 2 slots filled honestly with flagged C3 (weak + contradiction) and unverified C2
    const warningIds = top.slice(1).map((item) => item.criterionId);
    expect(warningIds).toContain('C2');
    expect(warningIds).toContain('C3');
    expect(top[1]!.isWarning).toBe(true);
    expect(top[2]!.isWarning).toBe(true);

    const c2Item = top.find((t) => t.criterionId === 'C2')!;
    expect(c2Item.chips.span).toBe('⚠ unverified');

    const c3Chips = formatProofChips(verifs[2]!);
    expect(c3Chips.entailment).toBe('weak');
    expect(c3Chips.artifact).toBe('✗ contradiction');
  });
});
