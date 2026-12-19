import rawSnapshots from '@/fixtures/github-snapshots.json';
import type { LinkKind, LinkSignals, LinkVerdict, LinkVerdictValue } from '@/lib/schemas';
import { parseGitHubUrl } from './github';

type SnapshotEntry = {
  url: string;
  kind: LinkKind;
  verdict: LinkVerdictValue;
  reasons: string[];
  signals: LinkSignals;
  cache: 'snapshot';
};

const SNAPSHOT_ENTRIES = rawSnapshots as Record<string, SnapshotEntry>;

export function normalizeSnapshotKey(rawUrl: string): string {
  const gh = parseGitHubUrl(rawUrl);
  if (gh) {
    return gh.canonicalUrl.toLowerCase();
  }
  try {
    const parsed = new URL(rawUrl.trim());
    parsed.hash = '';
    const normalized = parsed.toString().replace(/\/$/, '');
    return normalized.toLowerCase();
  } catch {
    return rawUrl.trim().replace(/\/$/, '').toLowerCase();
  }
}

const SNAPSHOT_BY_KEY = new Map<string, SnapshotEntry>(
  Object.entries(SNAPSHOT_ENTRIES).map(([url, entry]) => [
    normalizeSnapshotKey(url),
    entry,
  ]),
);

export function lookupSnapshotVerdict(
  rawUrl: string,
  criterionIds: string[] = [],
): LinkVerdict | null {
  const entry = SNAPSHOT_BY_KEY.get(normalizeSnapshotKey(rawUrl));
  if (!entry) return null;
  return {
    url: entry.url,
    kind: entry.kind,
    verdict: entry.verdict,
    reasons: [...entry.reasons],
    signals: { ...entry.signals },
    criterionIds: [...criterionIds],
    cache: 'snapshot',
  };
}
