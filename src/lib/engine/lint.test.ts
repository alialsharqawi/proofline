import { describe, expect, it } from 'vitest';
import { lintPosting } from '@/lib/engine/lint';
import type { IntakeConflict, Posting } from '@/lib/schemas';

function makeCleanPosting(overrides: Partial<Posting> = {}): Posting {
  return {
    linkedinPost: {
      hook: 'Building practical LLM lead-routing workflows for a 14-person remote team.',
      body: 'Lanternfield Growth is hiring a senior full-stack engineer to own TypeScript APIs, CRM webhooks, and production AI helpers across North American clients.',
      cta: 'Send a link to a shipped workflow or repo you built recently.',
      hashtags: ['#RemoteJobs', '#TypeScript', '#FullStack'],
    },
    jobBoard: {
      title: 'AI-First Full-Stack Engineer',
      summary:
        'Own production LLM routing workflows, Next.js/TypeScript APIs, and CRM webhook integrations for a 14-person fully remote growth agency.',
      responsibilities: [
        'Build and operate inbound lead-routing pipelines using LLM classification and CRM webhooks.',
        'Maintain reliable ad-platform, landing-page, and CRM sync workflows across accounts.',
        'Deliver TypeScript and SQL attribution dashboards showing pipeline conversion.',
        'Ship small internal AI helpers that streamline manual QA for account managers.',
      ],
      mustHaves: [
        'Shipped production LLM workflows with structured outputs and fallbacks.',
        'Production TypeScript, Next.js, and Node.js API delivery.',
        'Hands-on CRM webhook and automation integration experience.',
        'Recent hands-on production coding within the last 2 years.',
      ],
      niceToHaves: [
        'SQL reporting and marketing attribution dashboards.',
        'Growth agency or lead-generation domain familiarity.',
      ],
      compensation: '$140,000 - $165,000 USD',
      locationPolicy: '100% remote — no in-office or relocation required; >= 4h US Eastern overlap.',
      howToApply: 'Share your resume and one shipped link or public repository.',
    },
    hnLine:
      'Lanternfield Growth | AI-First Full-Stack Engineer | Remote (>=4h ET overlap) | $140k-$165k | https://lanternfield.example/apply',
    platforms: [
      {
        platformId: 'hn_whos_hiring',
        rank: 1,
        why: 'High concentration of hands-on full-stack builders.',
        signalVsNoise: 'high',
        postingTip: 'Lead with stack and overlap window.',
      },
      {
        platformId: 'weworkremotely',
        rank: 2,
        why: 'Strong remote-first engineering pool.',
        signalVsNoise: 'high',
        postingTip: 'Keep must-haves focused on shipped work.',
      },
      {
        platformId: 'wellfound',
        rank: 3,
        why: 'Attracts builders comfortable in small teams.',
        signalVsNoise: 'medium',
        postingTip: 'Highlight direct ownership.',
      },
    ],
    changelog: [],
    ...overrides,
  };
}

describe('lintPosting (spec §7)', () => {
  it('passes a clean posting with zero active findings and separates scrubbedConflicts', () => {
    const conflicts: IntakeConflict[] = [
      {
        jdSays: 'Occasional in-office days in Austin, TX',
        realitySays: '100% remote with >= 4h US Eastern overlap',
        severity: 'high',
        suggestedResolution: 'State fully remote with ET overlap requirement.',
      },
    ];

    const result = lintPosting(makeCleanPosting(), { intakeConflicts: conflicts });

    expect(result.findings).toEqual([]);
    expect(result.errorCount).toBe(0);
    expect(result.warningCount).toBe(0);
    expect(result.infoCount).toBe(0);
    expect(result.scrubbedConflicts).toEqual(conflicts);
  });

  it('flags inclusive-lexicon buzzwords without false positives on "this team" or "she will"', () => {
    const base = makeCleanPosting();
    const posting = makeCleanPosting({
      linkedinPost: {
        ...base.linkedinPost,
        hook: 'Hiring a rockstar builder for this team; she will own lead routing.',
      },
    });

    const result = lintPosting(posting);
    const lexiconFindings = result.findings.filter((f) => f.rule === 'inclusive_lexicon');

    expect(lexiconFindings).toHaveLength(1);
    expect(lexiconFindings[0]?.match?.toLowerCase()).toBe('rockstar');
    expect(lexiconFindings[0]?.severity).toBe('warning');
  });

  it('flags "he will" and "his team" when used as standalone gendered phrases', () => {
    const base = makeCleanPosting();
    const posting = makeCleanPosting({
      jobBoard: {
        ...base.jobBoard,
        summary: 'He will scale his team across client accounts.',
      },
    });

    const result = lintPosting(posting);
    const matches = result.findings
      .filter((f) => f.rule === 'inclusive_lexicon')
      .map((f) => f.match?.toLowerCase())
      .sort();

    expect(matches).toEqual(['he will', 'his team']);
  });

  it('detects junior/entry-level + >= 5 years contradiction while ignoring "mentor junior" and "data entry"', () => {
    const base = makeCleanPosting();
    const contradictory = makeCleanPosting({
      jobBoard: {
        ...base.jobBoard,
        summary: 'Junior-friendly role requiring 6+ years of production TypeScript.',
      },
    });
    const flagged = lintPosting(contradictory);
    expect(
      flagged.findings.some(
        (f) => f.rule === 'seniority_contradiction' && f.severity === 'error',
      ),
    ).toBe(true);

    const benign = makeCleanPosting({
      jobBoard: {
        ...base.jobBoard,
        summary: 'Senior builder with 6+ years who can mentor junior engineers on data entry pipelines.',
      },
    });
    const clean = lintPosting(benign);
    expect(
      clean.findings.some((f) => f.rule === 'seniority_contradiction'),
    ).toBe(false);
  });

  it('flags remote + un-negated in-office/relocation while suppressing clause-local negations and respecting sentence boundaries', () => {
    const base = makeCleanPosting();
    const remotePlusOffice = makeCleanPosting({
      jobBoard: {
        ...base.jobBoard,
        locationPolicy: 'Remote-first with occasional in-office days in Austin.',
      },
    });
    expect(
      lintPosting(remotePlusOffice).findings.some(
        (f) => f.rule === 'location_contradiction' && f.severity === 'error',
      ),
    ).toBe(true);

    const negatedRemote = makeCleanPosting({
      jobBoard: {
        ...base.jobBoard,
        locationPolicy: '100% remote — no in-office or relocation required.',
      },
    });
    expect(
      lintPosting(negatedRemote).findings.some(
        (f) => f.rule === 'location_contradiction',
      ),
    ).toBe(false);

    // Negation in prior sentence must NOT suppress contradiction in the next sentence
    const crossSentence = makeCleanPosting({
      jobBoard: {
        ...base.jobBoard,
        locationPolicy: 'Remote role. No CS degree required. Occasional in-office days in Austin.',
      },
    });
    expect(
      lintPosting(crossSentence).findings.some(
        (f) => f.rule === 'location_contradiction' && f.severity === 'error',
      ),
    ).toBe(true);
  });

  it('emits an info pay-transparency nudge when compensation is null or blank', () => {
    const base = makeCleanPosting();
    const nullComp = makeCleanPosting({
      jobBoard: {
        ...base.jobBoard,
        compensation: null,
      },
    });

    const result = lintPosting(nullComp);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]).toMatchObject({
      rule: 'pay_transparency',
      severity: 'info',
    });
    expect(result.infoCount).toBe(1);
    expect(result.errorCount).toBe(0);
  });

  it('emits a wishlist warning when mustHaves exceeds 8 items', () => {
    const base = makeCleanPosting();
    const result = lintPosting({
      ...base,
      jobBoard: {
        ...base.jobBoard,
        mustHaves: Array.from({ length: 9 }, (_, i) => `Requirement ${i + 1}`),
      },
    });

    expect(
      result.findings.some(
        (f) => f.rule === 'wishlist_warning' && f.severity === 'warning',
      ),
    ).toBe(true);
  });
});
