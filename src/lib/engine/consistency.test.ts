import { describe, expect, it } from 'vitest';
import { checkInternalConsistency } from '@/lib/engine/consistency';
import { extractCandidateLinks } from '@/lib/engine/links';
import type { CriterionVerification } from '@/lib/schemas';

describe('checkInternalConsistency (spec §3.8)', () => {
  it('flags expert_unbacked skills occurring <= 1 time (handling punctuation skills like Next.js and C++)', () => {
    const resumeText = `Skills (Expert): TypeScript, Next.js, Kubernetes, C++, Rust
Experience:
- Built Next.js and TypeScript web services in production.
- Optimized C++ worker bindings for TypeScript pipelines.`;

    const flags = checkInternalConsistency({
      resumeText,
      claimedExpertSkills: ['TypeScript', 'Next.js', 'Kubernetes', 'C++', 'Rust'],
      roles: [],
      directiveHits: 0,
      asOf: '2026-12-01',
    });

    const unbacked = flags.filter((f) => f.kind === 'expert_unbacked');
    // TypeScript (3x), Next.js (2x), C++ (2x) are backed; Kubernetes (1x) and Rust (1x) are unbacked
    expect(unbacked).toHaveLength(2);
    expect(unbacked.map((f) => f.detail).join(' ')).toContain('Kubernetes');
    expect(unbacked.map((f) => f.detail).join(' ')).toContain('Rust');
    expect(unbacked.map((f) => f.detail).join(' ')).not.toContain('Next.js');
    expect(unbacked.map((f) => f.detail).join(' ')).not.toContain('C++');
  });

  it('flags full-time timeline_overlap > 3 months, date_inversion, future_date, and instruction_like_text, while NEVER flagging career gaps', () => {
    const flags = checkInternalConsistency({
      resumeText: 'Sample text',
      claimedExpertSkills: [],
      roles: [
        // Role 1 and Role 2 have a 14-month career gap (2020-06 to 2021-08) -> MUST NOT be flagged
        {
          title: 'Junior Dev',
          org: 'Alpha Co',
          start: '2019-01',
          end: '2020-06',
          fullTime: true,
        },
        // Role 2 overlaps Role 3 by 8 months (2023-01 to 2023-09 > 3 months) -> timeline_overlap
        {
          title: 'Engineer',
          org: 'Beta Co',
          start: '2021-08',
          end: '2023-09',
          fullTime: true,
        },
        {
          title: 'Senior Engineer',
          org: 'Gamma Co',
          start: '2023-01',
          end: 'present',
          fullTime: true,
        },
        // Inverted dates -> date_inversion
        {
          title: 'Broken Role',
          org: 'Delta Co',
          start: '2022-10',
          end: '2022-03',
          fullTime: false,
        },
        // Future start date relative to asOf 2026-12-01 -> future_date
        {
          title: 'Future Role',
          org: 'Omega Co',
          start: '2027-04',
          end: null,
          fullTime: true,
        },
      ],
      directiveHits: 2,
      asOf: '2026-12-01',
    });

    const kinds = flags.map((f) => f.kind);
    expect(kinds).toContain('timeline_overlap');
    expect(kinds).toContain('date_inversion');
    expect(kinds).toContain('future_date');
    expect(kinds).toContain('instruction_like_text');
    // Only the 4 expected flags — career gap between Alpha Co and Beta Co is never flagged
    expect(flags).toHaveLength(4);
  });

  it('does not flag <= 3 month handover overlap or part-time overlapping roles', () => {
    const flags = checkInternalConsistency({
      resumeText: 'Sample text',
      claimedExpertSkills: [],
      roles: [
        {
          title: 'Engineer',
          org: 'First Co',
          start: '2022-01',
          end: '2023-05',
          fullTime: true,
        },
        {
          title: 'Senior Engineer',
          org: 'Second Co',
          start: '2023-03', // 2-month overlap (2023-03..2023-05 <= 3 months)
          end: 'present',
          fullTime: true,
        },
        {
          title: 'Part-Time Advisor',
          org: 'Side Studio',
          start: '2022-06',
          end: 'present',
          fullTime: false,
        },
      ],
      directiveHits: 0,
      asOf: '2026-12-01',
    });

    expect(flags).toEqual([]);
  });
});

describe('extractCandidateLinks (spec §4)', () => {
  it('extracts https and bare github.com links, binds nearby verified spans (+/-400 chars), and prioritizes repo > profile > web (max 3)', () => {
    const resumeText = `Portfolio: https://nadia-portfolio.example.com
Profile: github.com/nadiahaddad
Lead Router Project:
Built AI automations for lead routing in TypeScript: https://github.com/lanternfield-demo/lead-router-agent.
Extra blog: https://blog.example.com/post-1`;

    const spanStart = resumeText.indexOf('Built AI automations');
    const spanEnd = spanStart + 'Built AI automations for lead routing'.length;

    const verifications: CriterionVerification[] = [
      {
        criterionId: 'C1',
        quoteState: 'verified_span',
        span: { start: spanStart, end: spanEnd, similarity: 1 },
        entailment: 'entails',
        strength: 'concrete_scope_or_metric',
        artifact: 'none',
      },
    ];

    const links = extractCandidateLinks(resumeText, verifications);

    expect(links).toHaveLength(3);
    expect(links.map((l) => l.kind)).toEqual([
      'github_repo',
      'github_profile',
      'web',
    ]);
    expect(links[0]?.url).toBe(
      'https://github.com/lanternfield-demo/lead-router-agent',
    );
    expect(links[0]?.criterionIds).toContain('C1');
    expect(links[0]?.claimText).toContain('Lead Router Project:');
    expect(links[1]?.url).toBe('https://github.com/nadiahaddad');
  });
});
