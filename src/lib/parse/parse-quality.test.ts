import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseResumeBuffer } from '@/lib/parse/extract';
import { assessParseQuality } from '@/lib/parse/quality';

const CLEAN_RESUME = `
Nadia Haddad — AI-First Full-Stack Engineer
Remote (UTC+2, US Eastern overlap) | nadia.haddad@example.com

Summary
Full-stack TypeScript engineer with five years of production experience shipping Next.js applications, HubSpot webhook automations, and structured LLM features for remote growth teams.

Experience
Senior Product Engineer, Northstar Field Ops (2023-04 to present)
- Built AI automations for lead routing and CRM enrichment in Next.js and TypeScript, reducing manual triage time by 64% across 18 clients.
- Owned webhook reliability pipeline handling 42,000 events monthly with PostgreSQL audit trails and attribution dashboards.
`.trim();

describe('assessParseQuality', () => {
  it('marks clean resume text as ok with no flags', () => {
    const result = assessParseQuality(CLEAN_RESUME, 1);
    expect(result.level).toBe('ok');
    expect(result.flags).toEqual([]);
  });

  it('fails scanned fixture 03-scanned.pdf via unpdf extraction', async () => {
    const fixturePath = path.resolve(
      process.cwd(),
      'public/fixtures/03-scanned.pdf',
    );
    const buffer = await readFile(fixturePath);
    const parsed = await parseResumeBuffer(buffer);
    expect(parsed.kind).toBe('pdf');
    expect(parsed.quality.level).toBe('fail');
    expect(parsed.quality.flags).toContain('too_short');
    expect(parsed.quality.flags).toContain('low_density');
  });

  it('warns on char-split text', () => {
    const splitText =
      'S o f t w a r e   E n g i n e e r   w i t h   T y p e S c r i p t   a n d   N e x t j s   e x p e r i e n c e   '.repeat(
        6,
      );
    const result = assessParseQuality(splitText, 1);
    expect(result.level).toBe('warn');
    expect(result.flags).toContain('char_split');
  });

  it('warns on column-interleaved multi-gap lines', () => {
    const lines = Array.from(
      { length: 20 },
      (_, idx) =>
        `Section ${idx}   Built TypeScript service   202${idx % 5}-01 to present`,
    ).join('\n');
    const result = assessParseQuality(lines, 1);
    expect(result.level).toBe('warn');
    expect(result.flags).toContain('column_interleave');
  });

  it('warns on font encoding artifacts', () => {
    const withCid = `${CLEAN_RESUME}\nBroken glyph (cid:42) in footer.`;
    const result = assessParseQuality(withCid, 1);
    expect(result.level).toBe('warn');
    expect(result.flags).toContain('font_encoding');

    const withReplacement = `${CLEAN_RESUME}\n\uFFFD\uFFFD\uFFFD\uFFFD\uFFFD\uFFFD`;
    const result2 = assessParseQuality(withReplacement, 1);
    expect(result2.level).toBe('warn');
    expect(result2.flags).toContain('font_encoding');
  });

  it('warns on garbled chars between 0.4 and 0.6 and fails below 0.4', () => {
    const warnText = 'abcde12345'.repeat(40); // 50% letters
    const warnResult = assessParseQuality(warnText, 1);
    expect(warnResult.level).toBe('warn');
    expect(warnResult.flags).toContain('garbled_chars');

    const failText = 'ab12345678'.repeat(40); // 20% letters
    const failResult = assessParseQuality(failText, 1);
    expect(failResult.level).toBe('fail');
    expect(failResult.flags).toContain('garbled_chars');
  });
});
