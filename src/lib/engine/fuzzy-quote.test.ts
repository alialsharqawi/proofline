import { describe, expect, it } from 'vitest';
import { hasMetric, verifyQuote } from '@/lib/engine/quote';

const SAMPLE_RESUME = `NADIA HADDAD
Senior Product Engineer — Northstar Field Ops (Remote) | 2023–04 to present
• Built AI automations for lead routing and HubSpot CRM enrichment in Next.js
  and TypeScript, cutting manual triage time by 64% across 18 local service clients.
• Owned “webhook reliability” pipeline processing 42,000 lead events per month with
  idempotent retries, PostgreSQL audit logs, and automated Slack alerts.
• Integrated customer’s Salesforce & Stripe workflows saving $14,500 monthly.`;

describe('verifyQuote (spec §3.1)', () => {
  it('returns quoteState="none" and null span for empty or whitespace-only quotes', () => {
    expect(verifyQuote(SAMPLE_RESUME, '')).toEqual({
      quoteState: 'none',
      span: null,
    });
    expect(verifyQuote(SAMPLE_RESUME, '   \n\t  ')).toEqual({
      quoteState: 'none',
      span: null,
    });
  });

  it('rejects quotes shorter than 12 normalized characters as unverified', () => {
    const short = verifyQuote(SAMPLE_RESUME, 'Next.js app'); // 11 chars
    expect(short).toEqual({
      quoteState: 'unverified',
      span: null,
    });
  });

  it('verifies exact substring match with similarity 1 and accurate original span indices', () => {
    const target =
      'cutting manual triage time by 64% across 18 local service clients.';
    const res = verifyQuote(SAMPLE_RESUME, target);

    expect(res.quoteState).toBe('verified_span');
    expect(res.span).not.toBeNull();
    if (!res.span) return;
    expect(res.span.similarity).toBe(1);
    expect(SAMPLE_RESUME.slice(res.span.start, res.span.end)).toBe(target);
  });

  it('normalizes curly quotes, en/em dashes, bullets, and multi-line whitespace while mapping back to original text', () => {
    const variantQuote =
      'Owned "webhook reliability" pipeline processing 42,000 lead events per month with idempotent retries';
    const res = verifyQuote(SAMPLE_RESUME, variantQuote);

    expect(res.quoteState).toBe('verified_span');
    expect(res.span).not.toBeNull();
    if (!res.span) return;
    expect(res.span.similarity).toBe(1);

    const extractedOriginal = SAMPLE_RESUME.slice(res.span.start, res.span.end);
    expect(extractedOriginal).toContain('Owned “webhook reliability” pipeline');
    expect(extractedOriginal).toContain('idempotent retries');

    // Dash + apostrophe variant
    const dashAndApostrophe =
      "Senior Product Engineer - Northstar Field Ops (Remote) | 2023-04 to present";
    const resDash = verifyQuote(SAMPLE_RESUME, dashAndApostrophe);
    expect(resDash.quoteState).toBe('verified_span');
    expect(resDash.span?.similarity).toBe(1);
  });

  it('verifies ellipsis-joined segments only when every segment verifies in strictly increasing order', () => {
    const inOrder =
      'Built AI automations for lead routing ... cutting manual triage time by 64%';
    const resOk = verifyQuote(SAMPLE_RESUME, inOrder);
    expect(resOk.quoteState).toBe('verified_span');
    expect(resOk.span).not.toBeNull();
    if (resOk.span) {
      const slice = SAMPLE_RESUME.slice(resOk.span.start, resOk.span.end);
      expect(slice.startsWith('Built AI automations')).toBe(true);
      expect(slice.endsWith('cutting manual triage time by 64%')).toBe(true);
    }

    // Reversed segment order must fail
    const outOfOrder =
      'cutting manual triage time by 64% … Built AI automations for lead routing';
    expect(verifyQuote(SAMPLE_RESUME, outOfOrder)).toEqual({
      quoteState: 'unverified',
      span: null,
    });

    // Hallucinated second segment must fail
    const hallucinatedTail =
      'Built AI automations for lead routing ... deployed Kubernetes cluster across 40 regions';
    expect(verifyQuote(SAMPLE_RESUME, hallucinatedTail)).toEqual({
      quoteState: 'unverified',
      span: null,
    });
  });

  it('enforces the 0.90 Levenshtein similarity boundary (0.90 passes, <0.90 fails)', () => {
    // 50-char exact segment in resume:
    // "Built AI automations for lead routing and HubSpot" (49 chars) -> let's test a controlled 40-char resume line
    const controlledResume =
      'Candidate summary:\nImplemented distributed queue workers in TypeScript for billing events.\n';
    // Exact 40-char phrase in resume: "distributed queue workers in TypeScript" (39 chars)
    // Let's use an exact 40-char phrase: "distributed queue workers in TypeScript." (40 chars)
    expect(
      'distributed queue workers in TypeScript.'.length,
    ).toBe(40);

    // 4 edits out of 40 chars => similarity = 1 - 4/40 = 0.90 -> MUST PASS
    const atBoundary90 = 'distributed queue workerX in TypeScriXYZ';
    const passRes = verifyQuote(controlledResume, atBoundary90);
    expect(passRes.quoteState).toBe('verified_span');
    expect(passRes.span).not.toBeNull();
    expect(passRes.span!.similarity).toBeGreaterThanOrEqual(0.9);

    // 5 edits out of 40 chars => similarity = 1 - 5/40 = 0.875 (< 0.90) -> MUST FAIL
    const belowBoundary875 = 'distributed queue workWXYZ in TypeScrXYZ';
    const failRes = verifyQuote(controlledResume, belowBoundary875);
    expect(failRes.quoteState).toBe('unverified');
    expect(failRes.span).toBeNull();
  });
  it('verifies >120-char quotes near the 0.90 fuzzy threshold without anchor-parity skips', () => {
    const longLine =
      'Architected and maintained a multi-tenant event-driven lead qualification service in TypeScript processing forty thousand inbound webhook requests monthly with strict schema validation.';
    const doc = `HEADER\n${longLine}\nFOOTER`;
    // 185-char quote with 4 small typos (~0.978 similarity, > 120 chars with odd shiftRadius)
    const slightlyFuzzyLongQuote =
      'Architected and maintained a multi-tenant event-driven lead qualification servce in TypeScript procesing forty thousand inbound webhook requests monthly with strict schema validaton.';
    expect(slightlyFuzzyLongQuote.length).toBeGreaterThan(120);

    const res = verifyQuote(doc, slightlyFuzzyLongQuote);
    expect(res.quoteState).toBe('verified_span');
    expect(res.span).not.toBeNull();
    expect(res.span!.similarity).toBeGreaterThanOrEqual(0.9);
  });
});

describe('hasMetric (spec §3.2)', () => {
  it('detects standalone percentages ("64%."), multipliers, k/m counts, domain units, and dollar figures', () => {
    expect(hasMetric('cutting manual triage time by 64%.')).toBe(true);
    expect(hasMetric('achieved 99.8% webhook delivery')).toBe(true);
    expect(hasMetric('cutting manual triage time by 64% across 18 clients')).toBe(
      true,
    );
    expect(hasMetric('improved throughput 3.5x in production')).toBe(true);
    expect(hasMetric('serving 12k active accounts')).toBe(true);
    expect(hasMetric('processing 42000 requests with p95 under 120 ms')).toBe(
      true,
    );
    expect(hasMetric('automated 18 workflows saving $14,500')).toBe(true);
    expect(
      hasMetric('Experienced rockstar passionate about scalable AI architecture'),
    ).toBe(false);
  });
});
