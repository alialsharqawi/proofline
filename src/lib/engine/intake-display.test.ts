import { describe, expect, it } from 'vitest';
import recordedDemo from '../../fixtures/demo/recorded-demo.json';
import roleFixture from '../../fixtures/demo/role.json';
import type { Scorecard } from '../schemas';
import {
  deriveConflictTopic,
  extractConfirmedConstraints,
  formatDisplayName,
  formatRoleFamilyLabel,
  formatWorkflowTracePill,
} from './intake-display';

describe('formatDisplayName', () => {
  it('normalizes ALL-CAPS and all-lower display names while keeping mixed-case intact', () => {
    expect(formatDisplayName('CAMILA VEGA')).toBe('Camila Vega');
    expect(formatDisplayName('JORDAN BLAKE')).toBe('Jordan Blake');
    expect(formatDisplayName('jean-luc picard')).toBe('Jean-Luc Picard');
    expect(formatDisplayName('Dr. Arjun Mehta')).toBe('Dr. Arjun Mehta');
    expect(formatDisplayName('Nadia Haddad')).toBe('Nadia Haddad');
  });
});

describe('formatRoleFamilyLabel', () => {
  it('converts snake_case and kebab-case role families with acronym casing', () => {
    expect(formatRoleFamilyLabel('software_engineering')).toBe(
      'Software Engineering',
    );
    expect(formatRoleFamilyLabel('ai-ml_engineering')).toBe(
      'AI ML Engineering',
    );
    expect(formatRoleFamilyLabel('gtm_revops')).toBe('GTM RevOps');
    expect(formatRoleFamilyLabel('llm_qa-ui_ux_sql_api_crm_hr_devops')).toBe(
      'LLM QA UI UX SQL API CRM HR DevOps',
    );
    expect(formatRoleFamilyLabel('  ')).toBe('General');
  });
});

describe('deriveConflictTopic', () => {
  it('derives distinct camera-ready headers for all 4 Lanternfield recorded conflicts', () => {
    const topics = recordedDemo.intake.conflicts.map((conflict, idx) =>
      deriveConflictTopic(conflict, idx),
    );
    expect(topics).toEqual([
      'CS Degree',
      'LLM Tenure',
      'Remote Policy',
      'Leveling',
    ]);
    expect(new Set(topics).size).toBe(topics.length);
  });

  it('maps general conflicts cleanly and falls back to Requirement N', () => {
    expect(
      deriveConflictTopic(
        {
          jdSays: 'Salary band $110k–$125k',
          realitySays: 'HM approved $150k OTE compensation.',
        },
        0,
      ),
    ).toBe('Compensation');
    expect(
      deriveConflictTopic(
        {
          jdSays: 'Visa sponsorship available',
          realitySays: 'No sponsorship; location limited to US citizens.',
        },
        1,
      ),
    ).toBe('Visa & Location');
    expect(
      deriveConflictTopic(
        {
          jdSays: 'Internal tooling ownership',
          realitySays: 'External client handoffs every Friday.',
        },
        2,
      ),
    ).toBe('Requirement 3');
  });
});

describe('extractConfirmedConstraints', () => {
  it('surfaces explicit dealbreaker and remote overlap constraint from Lanternfield hmNotes while excluding negated lines', () => {
    const items = extractConfirmedConstraints({
      hmNotes: roleFixture.hmNotes,
    });

    expect(items.length).toBe(2);
    expect(items.length).toBeLessThanOrEqual(4);
    for (const item of items) {
      expect(item.label.length).toBeLessThanOrEqual(160);
    }

    const dealbreaker = items.find((item) => item.kind === 'dealbreaker');
    expect(dealbreaker?.label).toMatch(/hands-on production code/i);
    expect(dealbreaker?.label).toMatch(/last 2 years/i);

    const overlap = items.find((item) => item.kind === 'constraint');
    expect(overlap?.label).toMatch(/>=\s*4\s*h/i);
    expect(overlap?.label).toMatch(/US Eastern/i);
    expect(overlap?.label).toMatch(/100%\s*remote/i);

    const combined = items.map((i) => i.label).join(' ');
    expect(combined).not.toMatch(/SQL\/attribution/i);
    expect(combined).not.toMatch(/not dealbreakers/i);
    expect(combined).not.toMatch(/CS degree/i);
    expect(combined).not.toMatch(/5\+ years/i);
  });

  it('falls back to scorecard dealbreaker criteria when hmNotes yields no constraints', () => {
    const criteria = recordedDemo.scorecard
      .criteria as unknown as Scorecard['criteria'];
    const items = extractConfirmedConstraints({
      hmNotes: 'No extra notes beyond the template.',
      scorecard: {
        criteria: [
          {
            ...criteria[0],
            dealbreaker: false,
          },
          {
            ...criteria[6],
            dealbreaker: true,
          },
        ],
      },
    });

    expect(items).toEqual([
      {
        label:
          'Must have written hands-on production code within the last 2 years (not purely executive oversight).',
        kind: 'dealbreaker',
      },
    ]);
  });

  it('caps output at 4 concise items (<= 160 chars each)', () => {
    const longDetail = 'x'.repeat(220);
    const items = extractConfirmedConstraints({
      hmNotes: [
        `- Hard dealbreaker: ${longDetail}`,
        '- Must have SOC2 incident response experience.',
        '- Non-negotiable: licensed to practice in California.',
        '- Actually require >= 6 h overlap with CET.',
        '- Must have production Go experience.',
      ].join('\n'),
    });

    expect(items.length).toBe(4);
    for (const item of items) {
      expect(item.label.length).toBeLessThanOrEqual(160);
    }
  });
});

describe('formatWorkflowTracePill', () => {
  it('formats fixture, hit, and miss traces concisely while preserving exact ms in title', () => {
    expect(formatWorkflowTracePill({ latencyMs: 0, cache: 'fixture' })).toEqual(
      {
        text: 'fixture · $0',
        title: '0 ms (fixture)',
      },
    );
    expect(formatWorkflowTracePill({ latencyMs: 0, cache: 'hit' })).toEqual({
      text: '0.0s · cached',
      title: '0 ms (hit)',
    });
    expect(formatWorkflowTracePill({ latencyMs: 240, cache: 'hit' })).toEqual({
      text: '0.2s · cached',
      title: '240 ms (hit)',
    });
    expect(
      formatWorkflowTracePill({ latencyMs: 11995, cache: 'miss' }),
    ).toEqual({
      text: '12.0s · live',
      title: '11,995 ms (miss)',
    });
    expect(
      formatWorkflowTracePill({ latencyMs: 11420, cache: 'miss' }),
    ).toEqual({
      text: '11.4s · live',
      title: '11,420 ms (miss)',
    });
    expect(formatWorkflowTracePill({ latencyMs: 30, cache: 'miss' })).toEqual({
      text: '0.1s · live',
      title: '30 ms (miss)',
    });
  });
});
