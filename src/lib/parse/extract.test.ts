import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  isDocxBuffer,
  isPdfBuffer,
  parseResumeBuffer,
  UnsupportedFileError,
} from '@/lib/parse/extract';

describe('parseResumeBuffer (unpdf + mammoth + magic bytes)', () => {
  it('parses fixture 01-strong-builder.pdf cleanly via unpdf', async () => {
    const buffer = await readFile(
      path.resolve(process.cwd(), 'public/fixtures/01-strong-builder.pdf'),
    );
    expect(isPdfBuffer(buffer)).toBe(true);

    const parsed = await parseResumeBuffer(buffer);
    expect(parsed.kind).toBe('pdf');
    expect(parsed.pages).toBe(1);
    expect(parsed.quality.level).toBe('ok');
    expect(parsed.text).toContain('Built AI automations for lead routing');
  });

  it('parses fixture 02-standard.docx cleanly via mammoth', async () => {
    const buffer = await readFile(
      path.resolve(process.cwd(), 'public/fixtures/02-standard.docx'),
    );
    expect(isDocxBuffer(buffer)).toBe(true);

    const parsed = await parseResumeBuffer(buffer);
    expect(parsed.kind).toBe('docx');
    expect(parsed.pages).toBeNull();
    expect(parsed.quality.level).toBe('ok');
    expect(parsed.text).toContain('Devon Okafor');
    expect(parsed.dedupe.emailKey).toBe('devon.okafor@example.com');
  });

  it('rejects non-PDF/non-DOCX files even if they look like plain text or fake ZIP', async () => {
    await expect(
      parseResumeBuffer(Buffer.from('plain text masquerading as pdf')),
    ).rejects.toThrow(UnsupportedFileError);

    // Fake PK header without valid ZIP central directory containing word/document.xml
    await expect(
      parseResumeBuffer(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00])),
    ).rejects.toThrow(UnsupportedFileError);
  });
});
