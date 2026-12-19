import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeDedupeKeys } from '@/lib/parse/dedupe';
import { parseResumeBuffer } from '@/lib/parse/extract';

describe('computeDedupeKeys', () => {
  it('extracts normalized email, last 10 phone digits, and alphanumeric sha256 textHash', () => {
    const keysA = computeDedupeKeys(
      'Jane Doe\nEmail: JANE.DOE@Example.com\nPhone: +1 (415) 555-0199\nTypeScript!',
    );
    const keysB = computeDedupeKeys(
      'jane doe email jane.doe@example.com phone 14155550199 typescript',
    );

    expect(keysA.emailKey).toBe('jane.doe@example.com');
    expect(keysA.phoneKey).toBe('4155550199');
    expect(keysA.textHash).toHaveLength(64);
    expect(keysA.textHash).toBe(keysB.textHash);
  });

  it('returns null keys when email and phone are absent', () => {
    const keys = computeDedupeKeys('Built production APIs from 2020-2025.');
    expect(keys.emailKey).toBeNull();
    expect(keys.phoneKey).toBeNull();
  });

  it('matches dedupe keys between fixture 01-strong-builder.pdf and 04-duplicate-of-01.pdf', async () => {
    const [buf1, buf4] = await Promise.all([
      readFile(
        path.resolve(process.cwd(), 'public/fixtures/01-strong-builder.pdf'),
      ),
      readFile(
        path.resolve(process.cwd(), 'public/fixtures/04-duplicate-of-01.pdf'),
      ),
    ]);

    const parsed1 = await parseResumeBuffer(buf1);
    const parsed4 = await parseResumeBuffer(buf4);

    expect(parsed1.quality.level).toBe('ok');
    expect(parsed4.quality.level).toBe('ok');
    expect(parsed1.dedupe.emailKey).toBe('nadia.haddad@example.com');
    expect(parsed4.dedupe.emailKey).toBe(parsed1.dedupe.emailKey);
    expect(parsed1.dedupe.phoneKey).toBe('4155550142');
    expect(parsed4.dedupe.phoneKey).toBe(parsed1.dedupe.phoneKey);
  });
});
