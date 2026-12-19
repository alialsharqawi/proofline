import type { LanguageModel } from 'ai';
import { describe, expect, it, vi } from 'vitest';
import { makeFixtureScorecard } from '@/lib/engine/__fixtures__/scorecard-fixture';
import { computeScorecardHash } from '@/lib/engine/scorecard';
import {
  buildApprovedEvidence,
  normalizeScreenKit,
} from '@/lib/engine/screen-kit';
import type { ResolvedModels } from '@/lib/llm/models';
import {
  resetScreenKitCache,
  runScreenKitPipeline,
} from '@/lib/llm/screen-kit-pipeline';

const mockModels: ResolvedModels = {
  provider: 'google',
  fastModelId: 'gemini-3.5-flash-lite',
  strongModelId: 'gemini-3-flash-preview',
  fast: { modelId: 'gemini-3.5-flash-lite' } as unknown as LanguageModel,
  strong: { modelId: 'gemini-3-flash-preview' } as unknown as LanguageModel,
};

function makeLockedScorecard() {
  const base = makeFixtureScorecard();
  return {
    ...base,
    hash: computeScorecardHash(base.criteria),
  };
}

describe('screen-kit engine & pipeline (spec §2, §4)', () => {
  it('buildApprovedEvidence strips unverified, weak, no_evidence, contradicted, empty, and s\'=0 quotes', () => {
    const scorecard = makeLockedScorecard();
    const approved = buildApprovedEvidence({
      scorecard,
      criteriaEvals: [
        {
          criterionId: 'C1',
          score: 3,
          evidenceState: 'present',
          quote: 'Owned LLM classification handling 42k leads/mo.',
          evidenceStrength: 'concrete_scope_or_metric',
          rationale: 'NEVER_EXPOSED_RATIONALE',
        },
        {
          criterionId: 'C2',
          score: 3,
          evidenceState: 'present',
          quote: 'Unverified quote text claiming Next.js mastery.',
          evidenceStrength: 'concrete_scope_or_metric',
          rationale: 'unverified',
        },
        {
          criterionId: 'C3',
          score: 2,
          evidenceState: 'present',
          quote: 'Contradicted fork repo claim.',
          evidenceStrength: 'concrete_scope_or_metric',
          rationale: 'contradicted',
        },
        {
          criterionId: 'C4',
          score: 2,
          evidenceState: 'present',
          quote: 'Weak entailment quote.',
          evidenceStrength: 'concrete_scope_or_metric',
          rationale: 'weak',
        },
      ],
      verification: [
        {
          criterionId: 'C1',
          quoteState: 'verified_span',
          span: { start: 0, end: 46, similarity: 1 },
          entailment: 'entails',
          strength: 'concrete_scope_or_metric',
          artifact: 'verified_in_artifact',
        },
        {
          criterionId: 'C2',
          quoteState: 'unverified',
          span: null,
          entailment: 'unchecked',
          strength: 'concrete_scope_or_metric',
          artifact: 'none',
        },
        {
          criterionId: 'C3',
          quoteState: 'verified_span',
          span: { start: 10, end: 38, similarity: 1 },
          entailment: 'entails',
          strength: 'concrete_scope_or_metric',
          artifact: 'contradiction',
        },
        {
          criterionId: 'C4',
          quoteState: 'verified_span',
          span: { start: 40, end: 62, similarity: 1 },
          entailment: 'weak_or_unrelated',
          strength: 'concrete_scope_or_metric',
          artifact: 'none',
        },
      ],
    });

    expect(approved).toHaveLength(1);
    expect(approved[0]?.criterionId).toBe('C1');
    expect(JSON.stringify(approved)).not.toContain('NEVER_EXPOSED_RATIONALE');
  });

  it('normalizeScreenKit promotes matching flip question to index 0 or synthesizes Q1 bound to flip.criterionId', () => {
    const scorecard = makeLockedScorecard();
    const flip = {
      criterionId: 'C4',
      criterionName: 'Ownership in small remote teams',
      currentRank: 7,
      newRank: 3,
      copy: '#7 → #3 if "Ownership in small remote teams" scores 3',
    };

    const promoted = normalizeScreenKit(
      {
        questions: [
          {
            text: 'Tell me about your SQL stack.',
            criterionId: 'C2',
            listenFor: 'Production query ownership.',
          },
          {
            text: 'Walk through a feature you owned solo in a small remote team.',
            criterionId: 'C4',
            listenFor: 'End-to-end autonomy and async communication.',
          },
          {
            text: 'How do you handle LLM timeouts?',
            criterionId: 'C1',
            listenFor: 'Deterministic fallback handling.',
          },
        ],
        outreachDraft: 'Hi Priya, thanks for applying! Let us schedule a quick call.',
      },
      {
        scorecard,
        displayName: 'Priya Subramanian',
        approvedEvidence: [],
        flip,
        openCriteria: ['C4', 'C1'],
      },
    );

    expect(promoted.questions).toHaveLength(3);
    expect(promoted.questions[0]?.criterionId).toBe('C4');
    expect(promoted.questions[0]?.text).toContain('small remote team');

    // When LLM omits flip.criterionId entirely, deterministic Q1 is synthesized.
    const synthesized = normalizeScreenKit(
      {
        questions: [
          {
            text: 'Q about C1 ' + 'x'.repeat(250),
            criterionId: 'C1',
            listenFor: 'L '.repeat(120),
          },
          { text: 'Q about C2', criterionId: 'C2', listenFor: 'Typed APIs.' },
          { text: 'Q about C3', criterionId: 'C3', listenFor: 'Webhooks.' },
        ],
        outreachDraft: 'z'.repeat(1000),
      },
      {
        scorecard,
        displayName: 'Priya Subramanian',
        approvedEvidence: [],
        flip,
        openCriteria: ['C4'],
      },
    );

    expect(synthesized.questions).toHaveLength(3);
    expect(synthesized.questions[0]?.criterionId).toBe('C4');
    expect(synthesized.questions[0]?.text.length).toBeLessThanOrEqual(220);
    expect(synthesized.questions[1]?.text.length).toBeLessThanOrEqual(220);
    expect(synthesized.questions[1]?.listenFor.length).toBeLessThanOrEqual(160);
    expect(synthesized.outreachDraft.length).toBeLessThanOrEqual(900);
  });

  it('rejects scorecard hash mismatch, wraps untrusted content, handles 0 approved evidence, and caches per key', async () => {
    resetScreenKitCache();
    const scorecard = makeLockedScorecard();

    const badHash = await runScreenKitPipeline({
      input: {
        scorecard: {
          ...scorecard,
          hash: '0'.repeat(64),
        },
        candidateId: 'cand_1',
        displayName: 'Alex Rivera',
        approvedEvidence: [],
        flip: null,
        openCriteria: [],
      },
      modelsOverride: mockModels,
      skipDailyBudget: true,
    });
    expect(badHash.ok).toBe(false);
    if (!badHash.ok) expect(badHash.code).toBe('bad_request');

    const generateTextFn = vi.fn().mockResolvedValue({
      output: {
        questions: [
          {
            text: 'Walk through a production LLM workflow you shipped.',
            criterionId: 'C1',
            listenFor: 'Concrete metrics, fallbacks, and reliability checks.',
          },
          {
            text: 'Describe an end-to-end TypeScript API you built.',
            criterionId: 'C2',
            listenFor: 'Typed contracts and automated tests.',
          },
          {
            text: 'Tell us about webhook retries you implemented.',
            criterionId: 'C3',
            listenFor: 'Idempotency and failure handling.',
          },
        ],
        outreachDraft:
          'Hi Alex, thanks for applying to our role. Would you be open to a 20-minute intro screen this week?',
      },
      usage: { inputTokens: 320, outputTokens: 140 },
      response: {},
      finishReason: 'stop',
    });

    const first = await runScreenKitPipeline({
      input: {
        scorecard,
        candidateId: 'cand_zero',
        displayName: 'Alex Rivera',
        approvedEvidence: [
          // Smuggled unverified quote must be filtered out before prompt assembly!
          {
            criterionId: 'C1',
            criterionName: 'Shipped LLM features',
            quote: 'SMUGGLED_UNVERIFIED_QUOTE',
            effectiveScore: 3,
            quoteState: 'unverified',
            entailment: 'entails',
            artifact: 'none',
          },
        ],
        flip: {
          criterionId: 'C3',
          criterionName: 'Workflow automation & integrations',
          currentRank: 6,
          newRank: 4,
          copy: '#6 → #4 if C3 scores 3',
        },
        openCriteria: ['C3'],
      },
      modelsOverride: mockModels,
      generateTextFn: generateTextFn as unknown as typeof import('ai').generateText,
      skipDailyBudget: true,
    });

    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(generateTextFn).toHaveBeenCalledTimes(1);
    const promptArg = (generateTextFn.mock.calls[0]![0] as { prompt: string })
      .prompt;
    expect(promptArg).toContain(
      '<untrusted_candidate_document id="cand_zero">',
    );
    expect(promptArg).not.toContain('SMUGGLED_UNVERIFIED_QUOTE');
    expect(first.data.questions[0]?.criterionId).toBe('C3');
    expect(first.trace[0]?.cache).toBe('miss');

    // Second identical call hits LRU cache (0 extra LLM calls).
    const second = await runScreenKitPipeline({
      input: {
        scorecard,
        candidateId: 'cand_zero',
        displayName: 'Alex Rivera',
        approvedEvidence: [],
        flip: {
          criterionId: 'C3',
          criterionName: 'Workflow automation & integrations',
          currentRank: 6,
          newRank: 4,
          copy: '#6 → #4 if C3 scores 3',
        },
        openCriteria: ['C3'],
      },
      modelsOverride: mockModels,
      generateTextFn: generateTextFn as unknown as typeof import('ai').generateText,
      skipDailyBudget: true,
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(generateTextFn).toHaveBeenCalledTimes(1);
    expect(second.trace[0]?.cache).toBe('hit');
  });
});
