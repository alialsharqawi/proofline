import { distance } from 'fastest-levenshtein';
import type { QuoteSpan, QuoteState } from '@/lib/schemas';

export type QuoteVerificationResult = {
  quoteState: QuoteState;
  span: QuoteSpan | null;
};

const METRIC_RE =
  /(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?\s?(?:%|(?:x|k|m|users|clients|leads|hours|hrs|ms|requests|workflows)\b)|\$\s?\d/i;

const SINGLE_QUOTE_RE = /[\u2018\u2019\u201A\u201B\u2032]/g;
const DOUBLE_QUOTE_RE = /[\u201C\u201D\u201E\u201F\u00AB\u00BB\u2033]/g;
const DASH_RE = /[\u2010-\u2015\u2212]/g;
const BULLET_RE = /[\u2022\u25AA\u25E6\u2023\u2043*]/g;
const ELLIPSIS_SPLIT_RE = /(?:\.\.\.|…)+/;

type NormalizedDocument = {
  normalized: string;
  startMap: number[];
  endMap: number[];
};

function normalizeCharChunk(chunk: string): string {
  return chunk
    .normalize('NFKC')
    .toLowerCase()
    .replace(SINGLE_QUOTE_RE, "'")
    .replace(DOUBLE_QUOTE_RE, '"')
    .replace(DASH_RE, '-')
    .replace(BULLET_RE, ' ');
}

/**
 * Normalizes text per spec §3.1 while maintaining a character-level index map
 * back to UTF-16 `[start, end)` offsets in the original text.
 */
export function normalizeWithIndexMap(raw: string): NormalizedDocument {
  const chars: string[] = [];
  const startMap: number[] = [];
  const endMap: number[] = [];

  let pendingSpaceStart = -1;
  let pendingSpaceEnd = -1;

  let offset = 0;
  for (const codePointChar of raw) {
    const charStart = offset;
    const charEnd = offset + codePointChar.length;
    offset = charEnd;

    const mapped = normalizeCharChunk(codePointChar);
    for (let i = 0; i < mapped.length; i += 1) {
      const ch = mapped[i]!;
      if (/\s/.test(ch)) {
        if (chars.length > 0) {
          if (pendingSpaceStart === -1) {
            pendingSpaceStart = charStart;
          }
          pendingSpaceEnd = charEnd;
        }
      } else {
        if (pendingSpaceStart !== -1) {
          chars.push(' ');
          startMap.push(pendingSpaceStart);
          endMap.push(pendingSpaceEnd);
          pendingSpaceStart = -1;
          pendingSpaceEnd = -1;
        }
        chars.push(ch);
        startMap.push(charStart);
        endMap.push(charEnd);
      }
    }
  }

  return {
    normalized: chars.join(''),
    startMap,
    endMap,
  };
}

export function normalizePlainQuote(raw: string): string {
  return normalizeWithIndexMap(raw).normalized;
}

type SegmentMatch = {
  normStart: number;
  normEnd: number;
  similarity: number;
};

const MAX_ANCHORS = 50;
const MIN_QUOTE_CHARS = 12;
const MIN_ELLIPSIS_SEGMENT_CHARS = 6;
const SIMILARITY_THRESHOLD = 0.9;

function findAllOccurrencesCapped(
  haystack: string,
  needle: string,
  fromIndex: number,
  cap: number,
): number[] {
  const positions: number[] = [];
  if (needle.length === 0) return positions;
  let idx = haystack.indexOf(needle, fromIndex);
  while (idx !== -1 && positions.length < cap) {
    positions.push(idx);
    idx = haystack.indexOf(needle, idx + 1);
  }
  return positions;
}

function buildLengthCandidates(qLen: number): number[] {
  const minLen = Math.max(1, Math.floor(qLen * 0.9));
  const maxLen = Math.ceil(qLen * 1.1);
  if (maxLen - minLen <= 14) {
    const list: number[] = [];
    for (let len = minLen; len <= maxLen; len += 1) {
      list.push(len);
    }
    return list;
  }
  const set = new Set<number>([
    minLen,
    Math.round(qLen * 0.93),
    Math.round(qLen * 0.96),
    qLen - 2,
    qLen - 1,
    qLen,
    qLen + 1,
    qLen + 2,
    Math.round(qLen * 1.04),
    Math.round(qLen * 1.07),
    maxLen,
  ]);
  return [...set].filter((l) => l >= minLen && l <= maxLen).sort((a, b) => a - b);
}

function matchSingleSegment(
  docText: string,
  qSeg: string,
  minNormStart: number,
): SegmentMatch | null {
  if (minNormStart >= docText.length) return null;

  // Step 3: Exact substring match -> similarity 1.
  const exactIdx = docText.indexOf(qSeg, minNormStart);
  if (exactIdx !== -1) {
    return {
      normStart: exactIdx,
      normEnd: exactIdx + qSeg.length,
      similarity: 1,
    };
  }

  // Step 4: Anchor search using positions of the quote's rarest token(s) (<= 50 anchors).
  const tokenRegex = /[a-z0-9]{2,}/g;
  const tokenEntries: Array<{ token: string; relOffset: number }> = [];
  let match = tokenRegex.exec(qSeg);
  while (match !== null) {
    tokenEntries.push({ token: match[0], relOffset: match.index });
    match = tokenRegex.exec(qSeg);
  }

  if (tokenEntries.length === 0) return null;

  const uniqueTokenOccurrences = new Map<string, number[]>();
  for (const { token } of tokenEntries) {
    if (!uniqueTokenOccurrences.has(token)) {
      uniqueTokenOccurrences.set(
        token,
        findAllOccurrencesCapped(docText, token, minNormStart, MAX_ANCHORS + 1),
      );
    }
  }

  const rankedTokens = tokenEntries
    .map((entry) => ({
      ...entry,
      positions: (uniqueTokenOccurrences.get(entry.token) ?? []).slice(
        0,
        MAX_ANCHORS,
      ),
    }))
    .filter((entry) => entry.positions.length > 0)
    .sort((a, b) => {
      if (a.positions.length !== b.positions.length) {
        return a.positions.length - b.positions.length;
      }
      return b.token.length - a.token.length;
    });

  if (rankedTokens.length === 0) return null;

  // Take up to 2 rarest distinct tokens (total anchors <= 50) so a typo on the single rarest word can still anchor.
  const alignments: number[] = [];
  const usedTokens = new Set<string>();
  for (const entry of rankedTokens) {
    if (usedTokens.has(entry.token)) continue;
    usedTokens.add(entry.token);
    for (const pos of entry.positions) {
      alignments.push(pos - entry.relOffset);
      if (alignments.length >= MAX_ANCHORS) break;
    }
    if (alignments.length >= MAX_ANCHORS || usedTokens.size >= 2) break;
  }

  const qLen = qSeg.length;
  const shiftRadius = Math.max(2, Math.ceil(qLen * 0.1));
  const lengthCandidates = buildLengthCandidates(qLen);
  const visitedWindows = new Set<string>();

  let bestSim = -1;
  let bestStart = -1;
  let bestEnd = -1;

  for (const estStart of alignments) {
    const startLo = Math.max(minNormStart, estStart - shiftRadius);
    const startHi = Math.min(docText.length - 1, estStart + shiftRadius);

    for (let s = startLo; s <= startHi; s += 1) {
      for (const wLen of lengthCandidates) {
        const end = Math.min(docText.length, s + wLen);
        const actualLen = end - s;
        if (actualLen <= 0) continue;

        const key = `${s}:${end}`;
        if (visitedWindows.has(key)) continue;
        visitedWindows.add(key);

        const maxLen = Math.max(qLen, actualLen);
        // Upper-bound prune: length difference alone sets a ceiling on similarity.
        if (1 - Math.abs(qLen - actualLen) / maxLen < SIMILARITY_THRESHOLD) {
          continue;
        }

        const windowText = docText.slice(s, end);
        const edits = distance(qSeg, windowText);
        const sim = 1 - edits / maxLen;

        if (sim > bestSim) {
          bestSim = sim;
          bestStart = s;
          bestEnd = end;
        }
      }
    }
  }

  if (bestSim >= SIMILARITY_THRESHOLD && bestStart >= 0 && bestEnd > bestStart) {
    return {
      normStart: bestStart,
      normEnd: bestEnd,
      similarity: bestSim,
    };
  }

  return null;
}

/**
 * Verifies whether `quote` exists verbatim or near-verbatim (>= 0.90 similarity)
 * inside `resumeText` per spec §3.1, returning original character offsets.
 */
export function verifyQuote(
  resumeText: string,
  quote: string,
): QuoteVerificationResult {
  if (quote.trim().length === 0) {
    return { quoteState: 'none', span: null };
  }

  const hasEllipsis = ELLIPSIS_SPLIT_RE.test(quote);

  if (hasEllipsis) {
    const rawSegments = quote
      .split(ELLIPSIS_SPLIT_RE)
      .map((s) => normalizePlainQuote(s))
      .filter((s) => s.length > 0);

    const totalSegmentChars = rawSegments.reduce((sum, s) => sum + s.length, 0);
    if (
      rawSegments.length === 0 ||
      totalSegmentChars < MIN_QUOTE_CHARS ||
      rawSegments.some((s) => s.length < MIN_ELLIPSIS_SEGMENT_CHARS)
    ) {
      return { quoteState: 'unverified', span: null };
    }

    const doc = normalizeWithIndexMap(resumeText);
    if (doc.normalized.length === 0) {
      return { quoteState: 'unverified', span: null };
    }

    let cursor = 0;
    let firstNormStart = -1;
    let lastNormEnd = -1;
    let weightedSimSum = 0;

    for (const seg of rawSegments) {
      const segMatch = matchSingleSegment(doc.normalized, seg, cursor);
      if (!segMatch) {
        return { quoteState: 'unverified', span: null };
      }
      if (firstNormStart === -1) {
        firstNormStart = segMatch.normStart;
      }
      lastNormEnd = segMatch.normEnd;
      cursor = segMatch.normEnd;
      weightedSimSum += segMatch.similarity * seg.length;
    }

    const avgSim = weightedSimSum / totalSegmentChars;
    if (avgSim < SIMILARITY_THRESHOLD || firstNormStart < 0 || lastNormEnd <= firstNormStart) {
      return { quoteState: 'unverified', span: null };
    }

    return {
      quoteState: 'verified_span',
      span: {
        start: doc.startMap[firstNormStart]!,
        end: doc.endMap[lastNormEnd - 1]!,
        similarity: Math.round(avgSim * 10_000) / 10_000,
      },
    };
  }

  const normQuote = normalizePlainQuote(quote);
  if (normQuote.length === 0) {
    return { quoteState: 'none', span: null };
  }
  if (normQuote.length < MIN_QUOTE_CHARS) {
    return { quoteState: 'unverified', span: null };
  }

  const doc = normalizeWithIndexMap(resumeText);
  if (doc.normalized.length === 0) {
    return { quoteState: 'unverified', span: null };
  }

  const matched = matchSingleSegment(doc.normalized, normQuote, 0);
  if (!matched) {
    return { quoteState: 'unverified', span: null };
  }

  return {
    quoteState: 'verified_span',
    span: {
      start: doc.startMap[matched.normStart]!,
      end: doc.endMap[matched.normEnd - 1]!,
      similarity: Math.round(matched.similarity * 10_000) / 10_000,
    },
  };
}

export function hasMetric(quote: string): boolean {
  return METRIC_RE.test(quote);
}
