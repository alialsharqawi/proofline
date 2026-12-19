import type {
  CriterionVerification,
  ExtractedLink,
  LinkKind,
} from '@/lib/schemas';

const MAX_EXTRACTED_LINKS = 3;
const SPAN_PROXIMITY_CHARS = 400;

const URL_OR_GITHUB_RE =
  /https?:\/\/[^\s<>()"'[\]]+|(?<![A-Za-z0-9/.-])github\.com\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)?/gi;

const RESERVED_GITHUB_ROOTS = new Set([
  'about',
  'blog',
  'collections',
  'contact',
  'customer-stories',
  'enterprise',
  'events',
  'explore',
  'features',
  'gist',
  'issues',
  'login',
  'marketplace',
  'notifications',
  'orgs',
  'pricing',
  'pulls',
  'readme',
  'search',
  'security',
  'settings',
  'signup',
  'site',
  'sponsors',
  'team',
  'topics',
  'trending',
]);

const KIND_PRIORITY: Record<LinkKind, number> = {
  github_repo: 0,
  github_profile: 1,
  web: 2,
};

function stripTrailingPunctuation(rawUrl: string): string {
  return rawUrl.replace(/[.,;:!?)'"\]]+$/g, '');
}

function classifyAndNormalizeUrl(
  rawMatch: string,
): { url: string; canonicalKey: string; kind: LinkKind } | null {
  const cleaned = stripTrailingPunctuation(rawMatch.trim());
  if (cleaned.length === 0 || cleaned.length > 2048) return null;

  const withScheme = /^https?:\/\//i.test(cleaned)
    ? cleaned
    : `https://${cleaned}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (host === 'github.com' || host === 'www.github.com') {
    const segments = parsed.pathname
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);

    if (segments.length >= 1) {
      const owner = segments[0]!;
      if (
        !RESERVED_GITHUB_ROOTS.has(owner.toLowerCase()) &&
        /^[A-Za-z0-9-]{1,39}$/.test(owner)
      ) {
        if (segments.length >= 2) {
          const rawRepo = segments[1]!.replace(/\.git$/i, '');
          if (/^[A-Za-z0-9._-]{1,100}$/.test(rawRepo)) {
            const canonicalRepoUrl = `https://github.com/${owner}/${rawRepo}`;
            return {
              url: canonicalRepoUrl,
              canonicalKey: canonicalRepoUrl.toLowerCase(),
              kind: 'github_repo',
            };
          }
        }
        const canonicalProfileUrl = `https://github.com/${owner}`;
        return {
          url: canonicalProfileUrl,
          canonicalKey: canonicalProfileUrl.toLowerCase(),
          kind: 'github_profile',
        };
      }
    }
  }

  parsed.hash = '';
  const normalizedUrl = parsed.toString().replace(/\/$/, '');
  return {
    url: normalizedUrl,
    canonicalKey: normalizedUrl.toLowerCase(),
    kind: 'web',
  };
}

function buildLineOffsets(text: string): Array<{ start: number; end: number; text: string }> {
  const lines = text.split('\n');
  const result: Array<{ start: number; end: number; text: string }> = [];
  let cursor = 0;
  for (const line of lines) {
    const start = cursor;
    const end = cursor + line.length;
    result.push({ start, end, text: line });
    cursor = end + 1;
  }
  return result;
}

function extractClaimTextForOffset(
  lines: ReadonlyArray<{ start: number; end: number; text: string }>,
  offset: number,
): string {
  let lineIdx = lines.findIndex((l) => offset >= l.start && offset <= l.end);
  if (lineIdx === -1) {
    lineIdx = Math.max(0, lines.length - 1);
  }
  const currentLine = lines[lineIdx]?.text.trim() ?? '';
  let prevLine = '';
  for (let i = lineIdx - 1; i >= 0; i -= 1) {
    const candidate = lines[i]!.text.trim();
    if (candidate.length > 0) {
      prevLine = candidate;
      break;
    }
  }
  const combined = prevLine.length > 0 ? `${prevLine}\n${currentLine}` : currentLine;
  return combined.slice(0, 500);
}

function intervalsWithinRadius(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
  radius: number,
): boolean {
  if (aEnd < bStart) {
    return bStart - aEnd <= radius;
  }
  if (bEnd < aStart) {
    return aStart - bEnd <= radius;
  }
  return true;
}

/**
 * Extracts candidate links without an LLM per spec §4:
 * - Regex for `https?://...` and bare `github.com/...`
 * - `claimText` = containing line + previous non-empty line
 * - `criterionIds` = criteria whose verified span falls within +/-400 chars of the link
 * - Priority: `github_repo` > `github_profile` > `web`, max 3
 */
export function extractCandidateLinks(
  resumeText: string,
  verifications: ReadonlyArray<CriterionVerification>,
): ExtractedLink[] {
  const lines = buildLineOffsets(resumeText);

  type RawCandidateLink = ExtractedLink & {
    order: number;
  };

  const byKey = new Map<string, RawCandidateLink>();
  let order = 0;

  for (const match of resumeText.matchAll(URL_OR_GITHUB_RE)) {
    const rawStr = match[0];
    const matchStart = match.index ?? 0;
    const matchEnd = matchStart + rawStr.length;

    const classified = classifyAndNormalizeUrl(rawStr);
    if (!classified) continue;

    // Skip mailto-like accidental domains or example placeholders? Wait: keep real/fixture URLs, only skip email substrings (already guarded by https?:// or github.com/).
    const linkedCriteria: string[] = [];
    for (const verif of verifications) {
      if (verif.quoteState !== 'verified_span' || !verif.span) continue;
      if (
        intervalsWithinRadius(
          matchStart,
          matchEnd,
          verif.span.start,
          verif.span.end,
          SPAN_PROXIMITY_CHARS,
        )
      ) {
        if (!linkedCriteria.includes(verif.criterionId)) {
          linkedCriteria.push(verif.criterionId);
        }
      }
    }

    const existing = byKey.get(classified.canonicalKey);
    if (existing) {
      for (const cid of linkedCriteria) {
        if (!existing.criterionIds.includes(cid)) {
          existing.criterionIds.push(cid);
        }
      }
      continue;
    }

    byKey.set(classified.canonicalKey, {
      url: classified.url,
      kind: classified.kind,
      claimText: extractClaimTextForOffset(lines, matchStart),
      criterionIds: linkedCriteria,
      order: order++,
    });
  }

  return [...byKey.values()]
    .sort((a, b) => {
      const prioDiff = KIND_PRIORITY[a.kind] - KIND_PRIORITY[b.kind];
      if (prioDiff !== 0) return prioDiff;
      return a.order - b.order;
    })
    .slice(0, MAX_EXTRACTED_LINKS)
    .map(({ url, kind, claimText, criterionIds }) => ({
      url,
      kind,
      claimText,
      criterionIds,
    }));
}
