import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parsePasteText } from '@/lib/parse/extract';

const CANDIDATES_DIR = path.resolve(
  process.cwd(),
  'src/fixtures/demo/candidates',
);

describe('12 fictional candidate fixtures (T3)', () => {
  it('contains 12 synthetic candidate .txt files covering readable, duplicate, and corrupt-scan cases', async () => {
    const entries = (await readdir(CANDIDATES_DIR))
      .filter((name) => name.endsWith('.txt'))
      .sort();

    expect(entries).toHaveLength(12);

    const parsedByFile = new Map<string, ReturnType<typeof parsePasteText>>();
    for (const file of entries) {
      const content = await readFile(path.join(CANDIDATES_DIR, file), 'utf8');
      parsedByFile.set(file, parsePasteText(content));
    }

    // 08-corrupt-scan.txt triggers gibberish/too_short fail
    const corrupt = parsedByFile.get('08-corrupt-scan.txt');
    expect(corrupt?.quality.level).toBe('fail');

    // All other 11 personas parse without failing
    for (const [file, parsed] of parsedByFile) {
      if (file === '08-corrupt-scan.txt') continue;
      expect(parsed.quality.level).not.toBe('fail');
    }

    // 01 and 07 share dedupe keys (Nadia Haddad duplicate)
    const nadia1 = parsedByFile.get('01-nadia-haddad.txt')!;
    const nadiaDup = parsedByFile.get('07-nadia-haddad-dup.txt')!;
    expect(nadia1.dedupe.emailKey).toBe('nadia.haddad@example.com');
    expect(nadiaDup.dedupe.emailKey).toBe(nadia1.dedupe.emailKey);
    expect(nadiaDup.dedupe.phoneKey).toBe(nadia1.dedupe.phoneKey);
  });
});
