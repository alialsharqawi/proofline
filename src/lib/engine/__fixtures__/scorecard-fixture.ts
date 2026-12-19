import type { Scorecard } from '@/lib/schemas';

export function makeFixtureScorecard(
  overrides: Partial<Scorecard> = {},
): Scorecard {
  return {
    version: 1,
    roleTitle: 'AI-First Full-Stack Engineer',
    roleFamily: 'software_engineering',
    seniority: 'senior',
    summary: 'Ship production LLM workflows and CRM automations.',
    criteria: [
      {
        id: 'C1',
        name: 'Shipped LLM features in production',
        description: 'Production LLM features with structured outputs or evals.',
        priority: 'must',
        dealbreaker: false,
        gateMin: 2,
        weight: 30,
        anchors: { a0: 'None', a1: 'Buzzword', a2: 'Shipped', a3: 'Owned' },
        source: 'jd',
      },
      {
        id: 'C2',
        name: 'TypeScript full-stack',
        description: 'Next.js and Node.js APIs in production.',
        priority: 'must',
        dealbreaker: false,
        gateMin: 2,
        weight: 30,
        anchors: { a0: 'None', a1: 'Buzzword', a2: 'Shipped', a3: 'Owned' },
        source: 'jd',
      },
      {
        id: 'C3',
        name: 'Workflow automation & CRM webhooks',
        description: 'Reliable webhook and CRM integrations.',
        priority: 'must',
        dealbreaker: false,
        gateMin: 2,
        weight: 20,
        anchors: { a0: 'None', a1: 'Buzzword', a2: 'Shipped', a3: 'Owned' },
        source: 'hm_notes',
      },
      {
        id: 'C4',
        name: 'SQL & attribution reporting',
        description: 'Reporting pipelines and SQL attribution.',
        priority: 'nice',
        dealbreaker: false,
        gateMin: 2,
        weight: 20,
        anchors: { a0: 'None', a1: 'Buzzword', a2: 'Shipped', a3: 'Owned' },
        source: 'jd',
      },
    ],
    topPriorities: ['C1', 'C2', 'C3'],
    impactNodes: [
      {
        id: 'N1',
        label: 'Lead Routing',
        workflow: 'Route leads with LLMs.',
        criterionIds: ['C1', 'C3'],
      },
      {
        id: 'N2',
        label: 'Campaign Ops',
        workflow: 'Sync webhooks.',
        criterionIds: ['C2', 'C3'],
      },
      {
        id: 'N3',
        label: 'Reporting',
        workflow: 'Attribution views.',
        criterionIds: ['C4'],
      },
      {
        id: 'N4',
        label: 'Internal AI',
        workflow: 'Account manager tools.',
        criterionIds: ['C1', 'C2'],
      },
    ],
    lockedAt: '2026-12-19T14:00:00.000Z',
    hash: 'fixturehash1234567890',
    ...overrides,
  };
}
