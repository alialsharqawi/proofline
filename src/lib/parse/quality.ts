import type { ParseQualityFlag } from '@/lib/schemas';

export type ParseQualityResult = {
  level: 'ok' | 'warn' | 'fail';
  flags: ParseQualityFlag[];
};

const CID_PATTERN_RE = /\(cid:\d+\)/i;

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1]! + sorted[mid]!) / 2;
  }
  return sorted[mid]!;
}

export function assessParseQuality(
  text: string,
  pages: number | null,
): ParseQualityResult {
  const trimmed = text.trim();
  const flags: ParseQualityFlag[] = [];
  let failed = false;

  if (trimmed.length < 300) {
    flags.push('too_short');
    failed = true;
  }

  if (pages !== null && pages > 0 && trimmed.length / pages < 200) {
    flags.push('low_density');
    failed = true;
  }

  const nonSpaceChars = trimmed.match(/\S/gu)?.length ?? 0;
  if (nonSpaceChars > 0) {
    const letterChars = trimmed.match(/\p{L}/gu)?.length ?? 0;
    const letterRatio = letterChars / nonSpaceChars;
    if (letterRatio < 0.4) {
      flags.push('garbled_chars');
      failed = true;
    } else if (letterRatio < 0.6) {
      flags.push('garbled_chars');
    }
  }

  const tokens = trimmed.length > 0 ? trimmed.split(/\s+/).filter(Boolean) : [];
  if (tokens.length > 0) {
    const singleCharTokens = tokens.filter((token) => [...token].length === 1).length;
    if (singleCharTokens / tokens.length > 0.35) {
      flags.push('char_split');
    }
  }

  const lines = trimmed
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0);
  if (lines.length > 0) {
    const multiGapLines = lines.filter(
      (line) => (line.match(/ {3,}/g)?.length ?? 0) >= 2,
    ).length;
    const medianLineLength = computeMedian(lines.map((line) => line.trim().length));
    if (
      multiGapLines / lines.length > 0.3 ||
      (medianLineLength < 25 && lines.length > 80)
    ) {
      flags.push('column_interleave');
    }
  }

  const replacementCount = (text.match(/\uFFFD/g) ?? []).length;
  if (replacementCount > 5 || CID_PATTERN_RE.test(text)) {
    flags.push('font_encoding');
  }

  const level: ParseQualityResult['level'] = failed
    ? 'fail'
    : flags.length > 0
      ? 'warn'
      : 'ok';

  return { level, flags };
}
