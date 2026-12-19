import type { LanguageModel } from 'ai';
import { describe, expect, it, vi } from 'vitest';
import { computeScorecardHash } from '@/lib/engine/scorecard';
import { makeFixtureScorecard } from '@/lib/engine/__fixtures__/scorecard-fixture';
import type { ResolvedModels } from '@/lib/llm/models';
import { runScorePipeline } from '@/lib/llm/score-pipeline';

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

describe('/api/score two-pass pipeline (spec §3.7 & §4)', () => {
  it('rejects requests whose scorecard hash does not match canonical criteria+weights hash', async () => {
    const tampered = {
      ...makeLockedScorecard(),
      hash: '0000000000000000000000000000000000000000000000000000000000000000',
    };

    const res = await runScorePipeline({
      input: {
        scorecard: tampered,
        candidateId: 'cand_1',
        text: 'A'.repeat(400),
        parseQuality: 'ok',
        directiveHits: 0,
      },
      modelsOverride: mockModels,
      skipCache: true,
      skipDailyBudget: true,
    });

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe('bad_request');
  });

  it('runs Pass 1 (score) + quote verification + blind Pass 2 (entail) with zero name/score leakage and records missing criteria', async () => {
    const scorecard = makeLockedScorecard();
    const resumeText = `NADIA HADDAD
Senior Engineer — Northstar Field Ops (2023-04 to present)
- Built AI automations for lead routing cutting manual triage time by 64% across 18 clients.
- Shipped multi-tenant Next.js and TypeScript APIs serving 12,000 monthly active users.
Repo: https://github.com/lanternfield-demo/lead-router-agent`;

    const generateTextFn = vi
      .fn()
      // Pass 1: deliberately omits C4 to test missing-criterion default
      .mockResolvedValueOnce({
        output: {
          candidate: {
            displayName: 'Nadia Haddad',
            headline: 'Senior Full-Stack Engineer',
            yearsExperience: 5,
            location: 'Remote',
            roleFamily: 'Software Engineering',
          },
          criteria: [
            {
              criterionId: 'C1',
              score: 3,
              evidenceState: 'present',
              quote:
                'Built AI automations for lead routing cutting manual triage time by 64% across 18 clients.',
              evidenceStrength: 'concrete_scope_or_metric',
              rationale: 'Owned production LLM routing.',
            },
            {
              criterionId: 'C2',
              score: 3,
              evidenceState: 'present',
              quote:
                'Shipped multi-tenant Next.js and TypeScript APIs serving 12,000 monthly active users.',
              evidenceStrength: 'concrete_scope_or_metric',
              rationale: 'Strong TS full-stack.',
            },
            {
              criterionId: 'C3',
              score: 0,
              evidenceState: 'absent',
              quote: '',
              evidenceStrength: 'none',
              rationale: 'No explicit webhook line quoted.',
            },
          ],
          roles: [
            {
              title: 'Senior Engineer',
              org: 'Northstar Field Ops',
              start: '2023-04',
              end: 'present',
              fullTime: true,
            },
          ],
          claimedExpertSkills: [],
          whyLine: 'Strong C1 and C2 production evidence.',
        },
        usage: { inputTokens: 800, outputTokens: 250 },
        response: {},
        finishReason: 'stop',
      })
      // Pass 2: blind entailment
      .mockResolvedValueOnce({
        output: {
          results: [
            {
              claimId: 'C1',
              entailment: 'entails',
              reason: 'Directly demonstrates production LLM lead routing.',
            },
            {
              claimId: 'C2',
              entailment: 'entails',
              reason: 'Directly demonstrates production Next.js/TS APIs.',
            },
          ],
        },
        usage: { inputTokens: 350, outputTokens: 90 },
        response: {},
        finishReason: 'stop',
      });

    const res = await runScorePipeline({
      input: {
        scorecard,
        candidateId: 'cand_nadia',
        text: resumeText,
        parseQuality: 'ok',
        directiveHits: 0,
        asOf: '2026-12-01',
      },
      modelsOverride: mockModels,
      generateTextFn: generateTextFn as unknown as typeof import('ai').generateText,
      skipCache: true,
      skipDailyBudget: true,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(generateTextFn).toHaveBeenCalledTimes(2);
    // Verify Pass 1 wrapped document in <untrusted_candidate_document>
    const pass1Prompt = (
      generateTextFn.mock.calls[0][0] as { prompt: string }
    ).prompt;
    expect(pass1Prompt).toContain(
      '<untrusted_candidate_document id="cand_nadia">',
    );

    // Verify Pass 2 is blind: does NOT contain Pass-1 rationale or candidate displayName header
    const pass2Prompt = (
      generateTextFn.mock.calls[1][0] as { prompt: string }
    ).prompt;
    expect(pass2Prompt).not.toContain('Owned production LLM routing.');
    expect(pass2Prompt).not.toContain('Strong TS full-stack.');

    // Missing C4 was defaulted to score 0 and recorded
    expect(res.data.missingCriterionIds).toEqual(['C4']);
    expect(
      res.data.llm.criteria.find((c) => c.criterionId === 'C4')?.score,
    ).toBe(0);

    // Verification & links populated
    expect(
      res.data.verification.find((v) => v.criterionId === 'C1')?.entailment,
    ).toBe('entails');
    expect(res.data.links[0]?.url).toBe(
      'https://github.com/lanternfield-demo/lead-router-agent',
    );
    expect(res.trace.map((t) => t.stage)).toEqual(['score', 'entail']);
  });

  it('skips Pass 2 blind entailment when provisional tier is not_a_fit', async () => {
    const scorecard = makeLockedScorecard();
    const resumeText = `ALEX RIVERA
WordPress Content Designer (2021-01 to present)
- Maintained marketing WordPress themes and CSS templates for 6 local blogs.
- Collaborated with copywriters on newsletter layouts and brand assets across 4 campaigns.`;

    const generateTextFn = vi.fn().mockResolvedValueOnce({
      output: {
        candidate: {
          displayName: 'Alex Rivera',
          headline: 'WordPress Designer',
          yearsExperience: 4,
          location: 'Remote',
          roleFamily: 'design',
        },
        // All criteria score 1 (Fit = 33.3 < 45) with verified quotes (q = 0.8 >= 0.6 => Upside = 33.3 < 70)
        // => provisional tier is not_a_fit!
        criteria: scorecard.criteria.map((c) => ({
          criterionId: c.id,
          score: 1,
          evidenceState: 'present',
          quote:
            'Maintained marketing WordPress themes and CSS templates for 6 local blogs.',
          evidenceStrength: 'concrete_scope_or_metric',
          rationale: 'Minimal overlap.',
        })),
        roles: [],
        claimedExpertSkills: [],
        whyLine: 'Low rubric alignment across C1-C4.',
      },
      usage: { inputTokens: 500, outputTokens: 180 },
      response: {},
      finishReason: 'stop',
    });

    const res = await runScorePipeline({
      input: {
        scorecard,
        candidateId: 'cand_low',
        text: resumeText,
        parseQuality: 'ok',
        directiveHits: 0,
      },
      modelsOverride: mockModels,
      generateTextFn: generateTextFn as unknown as typeof import('ai').generateText,
      skipCache: true,
      skipDailyBudget: true,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // Only Pass 1 called — Pass 2 skipped!
    expect(generateTextFn).toHaveBeenCalledTimes(1);
    expect(res.trace.map((t) => t.stage)).toEqual(['score']);
  });
});
