import {
  PostingSchema,
  type PlatformId,
  type PlatformRecommendation,
  type PoolDiagnostics,
  type Posting,
  type PostingChangelogItem,
  type PostingLLMOutput,
  type Region,
  type Scorecard,
  type SignalVsNoise,
} from '@/lib/schemas';

export type PlatformCatalogEntry = {
  label: string;
  regionHint: string;
  defaultSignal: SignalVsNoise;
  defaultWhy: string;
  defaultTip: string;
};

export const REGION_LABELS: Record<Region, string> = {
  global_remote: 'Global Remote',
  india: 'India',
  mena_us: 'MENA + US',
};

export const PLATFORM_CATALOG: Record<PlatformId, PlatformCatalogEntry> = {
  linkedin: {
    label: 'LinkedIn',
    regionHint: 'Global',
    defaultSignal: 'medium',
    defaultWhy: 'Wide reach across experienced candidates; pair with concrete scope to filter noise.',
    defaultTip: 'Lead with the core workflow and ask for one shipped link or repo.',
  },
  wellfound: {
    label: 'Wellfound',
    regionHint: 'Startups & Remote',
    defaultSignal: 'high',
    defaultWhy: 'Strong fit for autonomous builders comfortable owning production end-to-end in small teams.',
    defaultTip: 'State team size, overlap window, and hands-on coding expectations upfront.',
  },
  hn_whos_hiring: {
    label: "HN Who's Hiring",
    regionHint: 'Global Remote',
    defaultSignal: 'high',
    defaultWhy: 'High concentration of hands-on engineers who respond well to direct technical briefs.',
    defaultTip: 'Use the crisp single-line format with stack, overlap, and direct apply link.',
  },
  weworkremotely: {
    label: 'We Work Remotely',
    regionHint: 'Global Remote',
    defaultSignal: 'high',
    defaultWhy: 'Dedicated remote-first audience reducing location mismatch inquiries.',
    defaultTip: 'Clarify timezone overlap hours right after the remote policy.',
  },
  remoteok: {
    label: 'Remote OK',
    regionHint: 'Global Remote',
    defaultSignal: 'medium',
    defaultWhy: 'Broad international remote reach; tag exact stack keywords for cleaner filtering.',
    defaultTip: 'Keep must-have criteria short and tie screening to real artifacts.',
  },
  indeed: {
    label: 'Indeed',
    regionHint: 'Global',
    defaultSignal: 'low',
    defaultWhy: 'High application volume; useful only if screened with clear dealbreaker gates.',
    defaultTip: 'Include one specific application prompt to deter automated mass applies.',
  },
  builtin: {
    label: 'Built In',
    regionHint: 'US & Remote',
    defaultSignal: 'medium',
    defaultWhy: 'Curated tech audience across US hubs and remote engineering teams.',
    defaultTip: 'Highlight product workflows and engineering autonomy over perks.',
  },
  naukri: {
    label: 'Naukri',
    regionHint: 'India',
    defaultSignal: 'low',
    defaultWhy: 'Largest India talent pool; broad reach works best alongside targeted developer boards.',
    defaultTip: 'Screen explicitly for shipped production repos and timezone overlap.',
  },
  instahyre: {
    label: 'Instahyre',
    regionHint: 'India',
    defaultSignal: 'high',
    defaultWhy: 'Curated engineering candidates in India with stronger full-stack signal than mass boards.',
    defaultTip: 'Focus criteria on TypeScript APIs and production integrations.',
  },
  cutshort: {
    label: 'Cutshort',
    regionHint: 'India',
    defaultSignal: 'high',
    defaultWhy: 'Startup-oriented India hiring marketplace with direct technical screening flows.',
    defaultTip: 'Include a brief workflow question tied to your top-weighted criterion.',
  },
  bayt: {
    label: 'Bayt',
    regionHint: 'MENA',
    defaultSignal: 'medium',
    defaultWhy: 'Established regional reach across MENA engineering markets.',
    defaultTip: 'State US Eastern overlap hours and remote setup clearly in the first paragraph.',
  },
  wuzzuf: {
    label: 'Wuzzuf',
    regionHint: 'MENA (Egypt)',
    defaultSignal: 'high',
    defaultWhy: 'Strong software engineering density across Egypt and nearby EMEA time zones.',
    defaultTip: 'Clarify async collaboration expectations and ask for shipped links.',
  },
  gulftalent: {
    label: 'GulfTalent',
    regionHint: 'MENA (Gulf)',
    defaultSignal: 'medium',
    defaultWhy: 'Reaches senior technical talent across GCC markets.',
    defaultTip: 'Emphasize hands-on IC coding scope to distinguish builders from pure managers.',
  },
  github_discussions_communities: {
    label: 'GitHub Discussions & Communities',
    regionHint: 'Developer Communities',
    defaultSignal: 'high',
    defaultWhy: 'Reaches builders already shipping open-source workflows and integrations.',
    defaultTip: 'Share a concrete technical problem statement instead of corporate boilerplate.',
  },
};

const REGIONAL_DEFAULT_PLATFORMS: Record<Region, PlatformId[]> = {
  global_remote: [
    'hn_whos_hiring',
    'weworkremotely',
    'wellfound',
    'github_discussions_communities',
    'linkedin',
  ],
  india: [
    'instahyre',
    'cutshort',
    'wellfound',
    'linkedin',
    'naukri',
  ],
  mena_us: [
    'wuzzuf',
    'wellfound',
    'hn_whos_hiring',
    'bayt',
    'gulftalent',
  ],
};

const COMPENSATION_PLACEHOLDER_RE =
  /^(?:n\/a|na|tbd|tba|none|null|not specified|not listed|not disclosed|unspecified|competitive|market|market rate|doe|negotiable|commensurate.*|to be determined|-+|—+)$/i;

function clip(value: string, maxLen: number, fallback = ''): string {
  const cleaned = value.replace(/\s+/g, ' ').trim();
  if (cleaned.length === 0) return fallback;
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

function normalizeCompensation(raw: string | null): string | null {
  if (raw === null) return null;
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (cleaned.length === 0) return null;
  if (COMPENSATION_PLACEHOLDER_RE.test(cleaned)) return null;
  return clip(cleaned, 120);
}

function normalizeHashtags(rawTags: ReadonlyArray<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of rawTags) {
    const bare = tag.replace(/[#\s]+/g, '').trim();
    if (!bare) continue;
    const formatted = `#${bare}`.slice(0, 30);
    const key = formatted.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(formatted);
    if (out.length >= 3) break;
  }
  return out;
}

function normalizeLineList(
  items: ReadonlyArray<string>,
  maxItems: number,
  maxLen: number,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const cleaned = clip(raw, maxLen);
    const key = cleaned.toLowerCase();
    if (!cleaned || seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= maxItems) break;
  }
  return out;
}

function resolveDiagnosticKey(
  rawKey: string,
  metrics: Record<string, number>,
): string | null {
  const trimmed = rawKey.trim();
  if (!trimmed) return null;

  if (Object.prototype.hasOwnProperty.call(metrics, trimmed)) {
    return trimmed;
  }

  // Case-insensitive exact match against real diagnostic keys
  const lower = trimmed.toLowerCase();
  for (const key of Object.keys(metrics)) {
    if (key.toLowerCase() === lower) {
      return key;
    }
  }

  // Safe alias resolution for bare criterion IDs (e.g. "C4" -> "gapRate_C4" or gate key)
  const critMatch = /^C[1-8]$/i.exec(trimmed);
  if (critMatch) {
    const cid = critMatch[0].toUpperCase();
    const gapKey = `gapRate_${cid}`;
    if (Object.prototype.hasOwnProperty.call(metrics, gapKey)) {
      return gapKey;
    }
    const failKey = `failRate_${cid}`;
    const unknownKey = `unknownRate_${cid}`;
    const hasFail = Object.prototype.hasOwnProperty.call(metrics, failKey);
    const hasUnknown = Object.prototype.hasOwnProperty.call(metrics, unknownKey);
    if (hasFail || hasUnknown) {
      const failVal = hasFail ? (metrics[failKey] ?? 0) : 0;
      const unknownVal = hasUnknown ? (metrics[unknownKey] ?? 0) : 0;
      if (hasFail && (!hasUnknown || failVal >= 0.5 * unknownVal)) {
        return failKey;
      }
      return unknownKey;
    }
  }

  return null;
}

/**
 * Normalizes raw LLM posting output into a strict, schema-valid `Posting`:
 * - Enforces all PostingSchema length & count bounds
 * - Normalizes compensation placeholders ("TBD", "Competitive", "N/A", "") to null
 * - Dedupes platforms, ranks 1..k (3..5), backfills from regional catalog if < 3
 * - Backfills < 4 responsibilities from impactNodes and < 3 mustHaves from must criteria
 * - Clears changelog when diagnostics is null; strictly validates keys against diagnostics.metrics
 */
export function normalizePosting(
  raw: PostingLLMOutput,
  ctx: {
    scorecard: Scorecard;
    region: Region;
    diagnostics: PoolDiagnostics | null;
  },
): Posting {
  const { scorecard, region, diagnostics } = ctx;

  // Responsibilities: 4..7, backfill from impactNodes then criteria descriptions
  const responsibilities = normalizeLineList(
    raw.jobBoard.responsibilities,
    7,
    160,
  );
  if (responsibilities.length < 4) {
    for (const node of scorecard.impactNodes) {
      if (responsibilities.length >= 4) break;
      const candidate = clip(`${node.label}: ${node.workflow}`, 160);
      if (
        candidate &&
        !responsibilities.some((r) => r.toLowerCase() === candidate.toLowerCase())
      ) {
        responsibilities.push(candidate);
      }
    }
    for (const c of scorecard.criteria) {
      if (responsibilities.length >= 4) break;
      const candidate = clip(`${c.name}: ${c.description}`, 160);
      if (
        candidate &&
        !responsibilities.some((r) => r.toLowerCase() === candidate.toLowerCase())
      ) {
        responsibilities.push(candidate);
      }
    }
  }

  // Must-haves: 3..6, backfill from must criteria then remaining criteria
  const mustHaves = normalizeLineList(raw.jobBoard.mustHaves, 6, 140);
  if (mustHaves.length < 3) {
    const orderedCriteria = [
      ...scorecard.criteria.filter((c) => c.priority === 'must'),
      ...scorecard.criteria.filter((c) => c.priority !== 'must'),
    ];
    for (const c of orderedCriteria) {
      if (mustHaves.length >= 3) break;
      const candidate = clip(`${c.name}: ${c.description}`, 140);
      if (
        candidate &&
        !mustHaves.some((m) => m.toLowerCase() === candidate.toLowerCase())
      ) {
        mustHaves.push(candidate);
      }
    }
  }

  const niceToHaves = normalizeLineList(raw.jobBoard.niceToHaves, 4, 140);

  // Platforms: deduped, 3..5, ranked 1..k with regional catalog backfill
  const seenPlatforms = new Set<PlatformId>();
  const dedupedPlatforms: Omit<PlatformRecommendation, 'rank'>[] = [];
  for (const p of raw.platforms) {
    if (seenPlatforms.has(p.platformId)) continue;
    seenPlatforms.add(p.platformId);
    const catalog = PLATFORM_CATALOG[p.platformId];
    dedupedPlatforms.push({
      platformId: p.platformId,
      why: clip(p.why, 200, catalog.defaultWhy),
      signalVsNoise: p.signalVsNoise,
      postingTip: clip(p.postingTip, 140, catalog.defaultTip),
    });
    if (dedupedPlatforms.length >= 5) break;
  }

  for (const fallbackId of REGIONAL_DEFAULT_PLATFORMS[region]) {
    if (dedupedPlatforms.length >= 3) break;
    if (seenPlatforms.has(fallbackId)) continue;
    seenPlatforms.add(fallbackId);
    const catalog = PLATFORM_CATALOG[fallbackId];
    dedupedPlatforms.push({
      platformId: fallbackId,
      why: clip(catalog.defaultWhy, 200),
      signalVsNoise: catalog.defaultSignal,
      postingTip: clip(catalog.defaultTip, 140),
    });
  }

  const platforms: PlatformRecommendation[] = dedupedPlatforms.map((p, idx) => ({
    ...p,
    rank: idx + 1,
  }));

  // Changelog validation against real diagnostics.metrics keys
  let changelog: PostingChangelogItem[] = [];
  if (diagnostics !== null) {
    const seenChange = new Set<string>();
    for (const item of raw.changelog) {
      const resolvedKey = resolveDiagnosticKey(
        item.diagnosticKey,
        diagnostics.metrics,
      );
      if (!resolvedKey) continue;
      const changeText = clip(item.change, 160);
      if (!changeText) continue;
      const dedupeKey = `${resolvedKey}::${changeText.toLowerCase()}`;
      if (seenChange.has(dedupeKey)) continue;
      seenChange.add(dedupeKey);
      changelog.push({
        change: changeText,
        diagnosticKey: resolvedKey.slice(0, 40),
      });
      if (changelog.length >= 6) break;
    }
  }

  const defaultLocationPolicy =
    region === 'india'
      ? 'Remote (India-friendly hours) — confirm overlap expectations during screening.'
      : region === 'mena_us'
        ? 'Remote (MENA / EMEA to US overlap) — confirm working-hour overlap in screening.'
        : 'Remote — confirm required working-hour overlap during screening.';

  const normalizedHn = clip(
    raw.hnLine.replace(/[\r\n]+/g, ' '),
    300,
    `${scorecard.roleTitle} | ${REGION_LABELS[region]} | Remote | Apply with a shipped link`,
  );

  return PostingSchema.parse({
    linkedinPost: {
      hook: clip(raw.linkedinPost.hook, 140, `Hiring: ${scorecard.roleTitle}`),
      body: clip(raw.linkedinPost.body, 1100, scorecard.summary),
      cta: clip(
        raw.linkedinPost.cta,
        140,
        'Share your resume and one shipped link or public repository.',
      ),
      hashtags: normalizeHashtags(raw.linkedinPost.hashtags),
    },
    jobBoard: {
      title: clip(raw.jobBoard.title, 80, scorecard.roleTitle),
      summary: clip(raw.jobBoard.summary, 400, scorecard.summary),
      responsibilities,
      mustHaves,
      niceToHaves,
      compensation: normalizeCompensation(raw.jobBoard.compensation),
      locationPolicy: clip(
        raw.jobBoard.locationPolicy,
        160,
        defaultLocationPolicy,
      ),
      howToApply: clip(
        raw.jobBoard.howToApply,
        200,
        'Share a concise note with one shipped project or repository link.',
      ),
    },
    hnLine: normalizedHn,
    platforms,
    changelog,
  });
}
