import { describe, expect, it } from 'vitest';
import {
  BRIEF_MAX_ENCODED_INPUT_CHARS,
  BRIEF_MAX_HASH_CHARS,
  buildTopTwoCompare,
  decodeBriefHash,
  encodeBriefHash,
  renderBriefMarkdown,
} from '@/lib/engine/brief-codec';
import { BriefPayloadSchema, type BriefPayload } from '@/lib/schemas';

function makeValidBrief(): BriefPayload {
  return {
    v: 1,
    role: {
      title: 'AI-First Full-Stack Engineer',
      priorities: [
        { name: 'Shipped LLM features in production', weight: 25 },
        { name: 'TypeScript full-stack (Next.js/APIs)', weight: 20 },
        { name: 'Workflow automation & integrations', weight: 20 },
      ],
    },
    top: [
      {
        rank: 1,
        name: 'Nadia Haddad',
        tier: 'strong_yes',
        fit: 100,
        coverage: 100,
        evidence: [
          {
            c: 'Shipped LLM features',
            q: 'Owned production LLM classification handling 42,000 leads per month.',
            s: 'verified · entails · artifact ✓',
          },
          {
            c: 'TypeScript full-stack',
            q: 'Shipped multi-tenant Next.js APIs serving 12,000 MAU.',
            s: 'verified · entails',
          },
        ],
        flip: null,
        q1: 'Walk through your fallback routing checks on live inbound leads.',
      },
      {
        rank: 2,
        name: 'Devon Okafor',
        tier: 'strong_yes',
        fit: 100,
        coverage: 98,
        evidence: [
          {
            c: 'Workflow automation',
            q: 'Built HubSpot and Salesforce webhooks syncing 110,000 leads/mo.',
            s: 'verified · entails',
          },
        ],
        flip: null,
        q1: 'How do you handle dead-letter replay during schema drift?',
      },
    ],
    compare: buildTopTwoCompare({
      nameA: 'Nadia Haddad',
      nameB: 'Devon Okafor',
      fitA: 100,
      fitB: 100,
      coverageA: 100,
      coverageB: 98,
      criteria: [
        {
          id: 'C1',
          name: 'Shipped LLM features',
          weight: 25,
          effectiveScoreA: 3,
          effectiveScoreB: 3,
        },
        {
          id: 'C4',
          name: 'Ownership in small remote teams',
          weight: 15,
          effectiveScoreA: 3,
          effectiveScoreB: 2,
        },
        {
          id: 'C5',
          name: 'Data & reporting',
          weight: 10,
          effectiveScoreA: 2,
          effectiveScoreB: 3,
        },
      ],
    }),
    watchlist: [
      {
        rank: 7,
        name: 'Priya Subramanian',
        tier: 'needs_human_check',
        fit: 72,
        flip: '#7 → #3 if "Ownership in small remote teams" scores 3 in a 10-min screen',
        q1: 'Describe a feature you owned end-to-end inside a small remote team.',
      },
    ],
    generatedAt: '2026-12-19T20:00:00.000Z',
  };
}

describe('brief-codec (lz-string URL hash codec, spec §2 & §9)', () => {
  it('round-trips a clean brief payload with watchlist and compare intact', () => {
    const brief = makeValidBrief();
    const encoded = encodeBriefHash(brief);

    expect(encoded.hash.startsWith('#d=')).toBe(true);
    expect(encoded.hash.length).toBeLessThanOrEqual(BRIEF_MAX_HASH_CHARS);
    expect(encoded.trimLevel).toBe(0);

    const decoded = decodeBriefHash(encoded.hash);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.payload).toEqual(brief);

    // Markdown export reflects role, top candidates, compare, watchlist, and Q1
    const md = renderBriefMarkdown(decoded.payload);
    expect(md).toContain('AI-First Full-Stack Engineer');
    expect(md).toContain('Nadia Haddad');
    expect(md).toContain('Devon Okafor');
    expect(md).toContain('Priya Subramanian');
    expect(md).toContain('fallback routing checks');
  });

  it('accepts strict Spec §2 payloads without optional watchlist', () => {
    const strictSpec = makeValidBrief();
    delete strictSpec.watchlist;
    expect(BriefPayloadSchema.safeParse(strictSpec).success).toBe(true);

    const encoded = encodeBriefHash(strictSpec);
    const decoded = decodeBriefHash(encoded.hash);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.payload.watchlist).toBeUndefined();
  });

  it('progressively trims a worst-case high-entropy payload to <= 3,500 chars and remains schema-valid', () => {
    // Deterministic pseudo-random printable ASCII entropy that resists LZ compression.
    let seed = 0x12345678;
    const entropy = (len: number) => {
      const alphabet =
        'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ';
      let out = '';
      for (let i = 0; i < len; i += 1) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        out += alphabet[seed % alphabet.length];
      }
      return out;
    };

    const huge: BriefPayload = {
      v: 1,
      role: {
        title: entropy(80),
        priorities: [
          { name: entropy(40), weight: 35 },
          { name: entropy(40), weight: 35 },
          { name: entropy(40), weight: 30 },
        ],
      },
      top: Array.from({ length: 5 }, (_, idx) => ({
        rank: idx + 1,
        name: entropy(60),
        tier: idx < 2 ? 'strong_yes' : 'worth_a_call',
        fit: 95 - idx * 7,
        coverage: 90 - idx * 5,
        evidence: [
          { c: entropy(40), q: entropy(140), s: entropy(40) },
          { c: entropy(40), q: entropy(140), s: entropy(40) },
        ],
        flip: entropy(120),
        q1: entropy(160),
      })),
      compare: {
        a: entropy(60),
        b: entropy(60),
        lines: [entropy(140), entropy(140), entropy(140)],
      },
      watchlist: Array.from({ length: 3 }, (_, idx) => ({
        rank: 6 + idx,
        name: entropy(60),
        tier: 'needs_human_check',
        fit: 65 - idx * 5,
        flip: entropy(120),
        q1: entropy(160),
      })),
      generatedAt: '2026-12-19T20:00:00.000Z',
    };

    const encoded = encodeBriefHash(huge);
    expect(encoded.withinLimit).toBe(true);
    expect(encoded.hash.length).toBeLessThanOrEqual(BRIEF_MAX_HASH_CHARS);
    expect(encoded.trimLevel).toBeGreaterThan(0);

    const decoded = decodeBriefHash(encoded.hash);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(BriefPayloadSchema.safeParse(decoded.payload).success).toBe(true);
    expect(decoded.payload.top).toHaveLength(5);
  });

  it('rejects empty, corrupted, oversized, or schema-invalid hashes safely without throwing', () => {
    expect(decodeBriefHash('').ok).toBe(false);
    expect(decodeBriefHash('#other=abc').ok).toBe(false);
    expect(decodeBriefHash('#d=').ok).toBe(false);
    expect(decodeBriefHash('#d=!!!not-valid-lz!!!').ok).toBe(false);

    const oversized = `#d=${'A'.repeat(BRIEF_MAX_ENCODED_INPUT_CHARS + 1)}`;
    const oversizedRes = decodeBriefHash(oversized);
    expect(oversizedRes.ok).toBe(false);
    if (!oversizedRes.ok) {
      expect(oversizedRes.reason).toBe('too_large');
    }

    // Valid LZ string decoding to invalid schema payload
    const validBrief = makeValidBrief();
    const encoded = encodeBriefHash(validBrief);
    const badVersion = decodeBriefHash(encoded.hash.slice(0, -4) + 'AAAA');
    expect(badVersion.ok).toBe(false);
  });

  it('redacts emails and phone numbers during encoding and never carries raw resume fields', () => {
    const leaky = makeValidBrief();
    leaky.top[0]!.evidence[0]!.q =
      'Reach me at nadia.haddad@example.com or +1 (415) 555-0142 for details.';
    const encoded = encodeBriefHash(leaky);
    const decoded = decodeBriefHash(encoded.hash);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.payload.top[0]!.evidence[0]!.q).not.toContain(
      'nadia.haddad@example.com',
    );
    expect(decoded.payload.top[0]!.evidence[0]!.q).not.toContain('555-0142');
    expect(Object.keys(decoded.payload)).not.toContain('rawText');
    expect(Object.keys(decoded.payload)).not.toContain('parse');
  });
});
