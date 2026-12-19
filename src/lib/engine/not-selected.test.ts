import { describe, expect, it } from 'vitest';
import {
  composeNotSelectedMessage,
  normalizeGreetingName,
} from '@/lib/engine/not-selected';

describe('composeNotSelectedMessage (zero-gap invariant, spec §4)', () => {
  it('normalizes ALL-CAPS and titled names for the salutation', () => {
    expect(normalizeGreetingName('CAMILA VEGA')).toBe('Camila');
    expect(normalizeGreetingName('JORDAN BLAKE')).toBe('Jordan');
    expect(normalizeGreetingName('Dr. Arjun Mehta')).toBe('Arjun');
    expect(normalizeGreetingName('Nadia Haddad')).toBe('Nadia');
    expect(normalizeGreetingName("  O'CONNOR, MAYA  ")).toBe("O'Connor");
    expect(normalizeGreetingName('')).toBe('there');
  });

  it('includes at most 1 verified non-gate strength and emits zero gap, weakness, score, or gate text', () => {
    const draft = composeNotSelectedMessage({
      roleTitle: 'AI-First Full-Stack Engineer',
      displayName: 'CAMILA VEGA',
      criteria: [
        {
          criterionId: 'C7',
          criterionName: 'Hands-on coding in last 2 years',
          weight: 0,
          dealbreaker: true,
          effectiveScore: 3,
          quoteState: 'verified_span',
          entailment: 'entails',
          artifact: 'none',
        },
        {
          criterionId: 'C1',
          criterionName: 'Shipped LLM features in production',
          weight: 25,
          dealbreaker: false,
          effectiveScore: 0,
          quoteState: 'unverified',
          entailment: 'weak_or_unrelated',
          artifact: 'contradiction',
        },
        {
          criterionId: 'C2',
          criterionName: 'TypeScript full-stack (Next.js/APIs)',
          weight: 20,
          dealbreaker: false,
          effectiveScore: 2,
          quoteState: 'verified_span',
          entailment: 'partial',
          artifact: 'none',
        },
        {
          criterionId: 'C3',
          criterionName: 'Workflow automation & integrations',
          weight: 20,
          dealbreaker: false,
          effectiveScore: 3,
          quoteState: 'verified_span',
          entailment: 'entails',
          artifact: 'verified_in_artifact',
        },
      ],
    });

    expect(draft.greetingName).toBe('Camila');
    expect(draft.selectedStrengthCriterionId).toBe('C3');
    expect(draft.selectedStrengthCriterionName).toBe(
      'Workflow automation & integrations',
    );
    expect(draft.message).toContain('Hi Camila,');
    expect(draft.message).toContain('AI-First Full-Stack Engineer');
    expect(draft.message).toContain('Workflow automation & integrations');

    // Must mention at most 1 strength (C2 omitted).
    expect(draft.message).not.toContain('TypeScript full-stack');

    // Zero gap / gate / score / tier leakage.
    expect(draft.message).not.toContain('Shipped LLM features in production');
    expect(draft.message).not.toContain('Hands-on coding in last 2 years');
    expect(draft.message).not.toMatch(
      /\b(gap|gaps|weak|weakness|missing|lacked|lack|failed|fail|gate|dealbreaker|contradiction|unverified|not a fit|needs human check|worth a call|score|fit|coverage|upside|tier|rank)\b/i,
    );
    expect(draft.message).not.toMatch(/\d/);
  });

  it('omits the strength sentence smoothly when only unverified, buzzword-capped, weak, or gate items exist', () => {
    const draft = composeNotSelectedMessage({
      roleTitle: 'AI-First Full-Stack Engineer',
      displayName: 'Marcus Vance',
      criteria: [
        {
          criterionId: 'C1',
          criterionName: 'Shipped LLM features in production',
          weight: 25,
          dealbreaker: false,
          effectiveScore: 3,
          quoteState: 'unverified',
          entailment: 'entails',
          artifact: 'none',
        },
        {
          criterionId: 'C2',
          criterionName: 'TypeScript full-stack (Next.js/APIs)',
          weight: 20,
          dealbreaker: false,
          effectiveScore: 1, // buzzword cap
          quoteState: 'verified_span',
          entailment: 'entails',
          artifact: 'none',
        },
        {
          criterionId: 'C3',
          criterionName: 'Workflow automation & integrations',
          weight: 20,
          dealbreaker: false,
          effectiveScore: 3,
          quoteState: 'verified_span',
          entailment: 'weak_or_unrelated',
          artifact: 'none',
        },
        {
          criterionId: 'C4',
          criterionName: 'Ownership in small remote teams',
          weight: 15,
          dealbreaker: false,
          effectiveScore: 3,
          quoteState: 'verified_span',
          entailment: 'entails',
          artifact: 'contradiction',
        },
        {
          criterionId: 'C7',
          criterionName: 'Hands-on coding in last 2 years',
          weight: 0,
          dealbreaker: true,
          effectiveScore: 3,
          quoteState: 'verified_span',
          entailment: 'entails',
          artifact: 'none',
        },
      ],
    });

    expect(draft.selectedStrengthCriterionId).toBeNull();
    expect(draft.selectedStrengthCriterionName).toBeNull();
    expect(draft.message).toContain('Hi Marcus,');
    expect(draft.message).toContain('AI-First Full-Stack Engineer');
    expect(draft.message).not.toContain('appreciated seeing your verified');
    expect(draft.message).not.toContain('Shipped LLM features');
    expect(draft.message).not.toContain('Hands-on coding');
    expect(draft.message).not.toContain('  ');
    expect(draft.message).not.toMatch(/\d/);
  });

  it('ignores extra fields passed at runtime (whyLine, rationale, tier, gateStatus)', () => {
    const poisoned = {
      roleTitle: 'AI-First Full-Stack Engineer',
      displayName: 'Richard Sterling',
      criteria: [],
      whyLine: 'SECRET_GAP_WHY_LINE',
      rationale: 'SECRET_RATIONALE',
      tier: 'not_a_fit',
      fit: 12,
      gateStatus: 'fail',
    } as unknown as Parameters<typeof composeNotSelectedMessage>[0];

    const draft = composeNotSelectedMessage(poisoned);
    expect(draft.message).not.toContain('SECRET_GAP_WHY_LINE');
    expect(draft.message).not.toContain('SECRET_RATIONALE');
    expect(draft.message).not.toContain('not_a_fit');
    expect(draft.message).not.toContain('12');
  });
});
