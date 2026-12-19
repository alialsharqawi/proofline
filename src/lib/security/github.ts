import type { LinkSignals, LinkVerdict } from '@/lib/schemas';

const GITHUB_API_BASE = 'https://api.github.com';
const DEFAULT_TIMEOUT_MS = 3000;
const MAX_RESPONSE_BYTES = 256 * 1024;
const OWNER_RE = /^[A-Za-z0-9-]{1,39}$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
const CLAIM_BUILT_RE = /\b(built|shipped|launched|created|authored|developed)\b/i;
const TEST_FILE_RE =
  /^(test|tests|__tests__|spec)$|\.(test|spec)\.|^vitest\.config\.|^jest\.config\.|^pytest\.ini$/i;

export type GitHubTarget =
  | {
      kind: 'github_repo';
      owner: string;
      repo: string;
      canonicalUrl: string;
    }
  | {
      kind: 'github_profile';
      owner: string;
      canonicalUrl: string;
    };

export type InspectGitHubDeps = {
  fetchFn?: typeof fetch;
  token?: string | null;
  timeoutMs?: number;
  now?: () => number;
};

function emptySignals(httpStatus: number | null = null): LinkSignals {
  return {
    fork: null,
    ownerCommitsInLast5: null,
    hasReadme: null,
    hasTests: null,
    primaryLanguage: null,
    pushedAt: null,
    languageMatch: null,
    httpStatus,
  };
}

export function parseGitHubUrl(rawUrl: string): GitHubTarget | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== 'github.com' && host !== 'www.github.com') {
    return null;
  }

  const segments = parsed.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0) return null;

  const owner = segments[0]!;
  if (!OWNER_RE.test(owner)) return null;

  if (segments.length >= 2) {
    const repo = segments[1]!.replace(/\.git$/i, '');
    if (repo === '.' || repo === '..' || !REPO_RE.test(repo)) {
      return null;
    }
    return {
      kind: 'github_repo',
      owner,
      repo,
      canonicalUrl: `https://github.com/${owner}/${repo}`,
    };
  }

  return {
    kind: 'github_profile',
    owner,
    canonicalUrl: `https://github.com/${owner}`,
  };
}

function buildGitHubHeaders(token: string | null | undefined): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': 'proofline-verifier',
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token && token.trim().length > 0) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  return headers;
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string | null> {
  const reader = response.body?.getReader();
  if (!reader) {
    try {
      const text = await response.text();
      if (new TextEncoder().encode(text).byteLength > maxBytes) {
        return null;
      }
      return text;
    } catch {
      return null;
    }
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          return null;
        }
        chunks.push(value);
      }
    }
  } catch {
    return null;
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

async function readBoundedJson(response: Response, maxBytes: number): Promise<unknown | null> {
  const text = await readBoundedText(response, maxBytes);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function safeFetch(
  fetchFn: typeof fetch,
  url: string,
  headers: Record<string, string>,
  deadline: number,
  now: () => number,
): Promise<Response | null> {
  const remaining = deadline - now();
  if (remaining <= 0) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1, Math.floor(remaining)));
  try {
    return await fetchFn(url, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function matchesClaimedStack(
  primaryLanguage: string | null,
  claimedStack: ReadonlyArray<string>,
): boolean | null {
  if (claimedStack.length === 0) return null;
  if (!primaryLanguage) return false;
  const lang = primaryLanguage.toLowerCase();
  return claimedStack.some((raw) => {
    const token = raw.trim().toLowerCase();
    if (!token) return false;
    return token === lang || token.includes(lang) || lang.includes(token);
  });
}

function isRateLimitedStatus(status: number): boolean {
  return status === 403 || status === 429;
}

export async function inspectGitHubLink(
  params: {
    url: string;
    claimText?: string;
    criterionIds?: string[];
    claimedStack?: string[];
  },
  deps: InspectGitHubDeps = {},
): Promise<LinkVerdict | null> {
  const target = parseGitHubUrl(params.url);
  if (!target) return null;

  const fetchFn = deps.fetchFn ?? fetch;
  const now = deps.now ?? Date.now;
  const deadline = now() + (deps.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const headers = buildGitHubHeaders(deps.token);
  const criterionIds = params.criterionIds ?? [];
  const claimedStack = params.claimedStack ?? [];
  const claimText = params.claimText ?? '';

  if (target.kind === 'github_profile') {
    const res = await safeFetch(
      fetchFn,
      `${GITHUB_API_BASE}/users/${encodeURIComponent(target.owner)}/repos?type=owner&sort=pushed&per_page=10`,
      headers,
      deadline,
      now,
    );

    if (!res) {
      return {
        url: target.canonicalUrl,
        kind: 'github_profile',
        verdict: 'profile_only',
        reasons: ['GitHub profile could not be fetched within timeout.'],
        signals: emptySignals(null),
        criterionIds,
        cache: 'live',
      };
    }

    if (isRateLimitedStatus(res.status)) {
      await res.body?.cancel().catch(() => undefined);
      return {
        url: target.canonicalUrl,
        kind: 'github_profile',
        verdict: 'profile_only',
        reasons: ['GitHub API rate limit reached; profile left unverified.'],
        signals: emptySignals(res.status),
        criterionIds,
        cache: 'rate_limited',
      };
    }

    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      return {
        url: target.canonicalUrl,
        kind: 'github_profile',
        verdict: 'profile_only',
        reasons: ['GitHub profile not publicly inspectable.'],
        signals: emptySignals(res.status),
        criterionIds,
        cache: 'live',
      };
    }

    const reposData = await readBoundedJson(res, MAX_RESPONSE_BYTES);
    const repos = Array.isArray(reposData) ? reposData : [];
    const nonForks = repos.filter(
      (r) => typeof r === 'object' && r !== null && (r as { fork?: unknown }).fork !== true,
    );
    const langCounts = new Map<string, number>();
    let latestPush: string | null = null;

    for (const r of nonForks) {
      const rec = r as { language?: unknown; pushed_at?: unknown };
      if (typeof rec.language === 'string' && rec.language.length > 0) {
        langCounts.set(rec.language, (langCounts.get(rec.language) ?? 0) + 1);
      }
      if (typeof rec.pushed_at === 'string' && (!latestPush || rec.pushed_at > latestPush)) {
        latestPush = rec.pushed_at;
      }
    }

    const topLanguages = [...langCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([lang]) => lang);

    return {
      url: target.canonicalUrl,
      kind: 'github_profile',
      verdict: 'profile_only',
      reasons: [
        `${nonForks.length} non-fork repo(s) in recent activity${topLanguages.length > 0 ? ` (${topLanguages.join(', ')})` : ''}.`,
        'Profile links are never marked verified_in_artifact or contradiction.',
      ].slice(0, 5),
      signals: {
        ...emptySignals(res.status),
        primaryLanguage: topLanguages[0] ?? null,
        pushedAt: latestPush,
      },
      criterionIds,
      cache: 'live',
    };
  }

  // ---------- GitHub repository inspection (4 calls, short-circuit on 403/404/429) ----------
  const repoBase = `${GITHUB_API_BASE}/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}`;

  const metaRes = await safeFetch(fetchFn, repoBase, headers, deadline, now);
  if (!metaRes) {
    return {
      url: target.canonicalUrl,
      kind: 'github_repo',
      verdict: 'claim_only',
      reasons: ['GitHub API request timed out or failed.'],
      signals: emptySignals(null),
      criterionIds,
      cache: 'live',
    };
  }

  if (isRateLimitedStatus(metaRes.status)) {
    await metaRes.body?.cancel().catch(() => undefined);
    return {
      url: target.canonicalUrl,
      kind: 'github_repo',
      verdict: 'claim_only',
      reasons: ['GitHub API rate limit reached (claim only).'],
      signals: emptySignals(metaRes.status),
      criterionIds,
      cache: 'rate_limited',
    };
  }

  if (metaRes.status === 404 || !metaRes.ok) {
    await metaRes.body?.cancel().catch(() => undefined);
    return {
      url: target.canonicalUrl,
      kind: 'github_repo',
      verdict: 'claim_only',
      reasons: [
        metaRes.status === 404
          ? 'Repository is not publicly inspectable (404 or private).'
          : `GitHub API returned HTTP ${metaRes.status}.`,
      ],
      signals: emptySignals(metaRes.status),
      criterionIds,
      cache: 'live',
    };
  }

  const metaJson = (await readBoundedJson(metaRes, MAX_RESPONSE_BYTES)) as {
    fork?: unknown;
    size?: unknown;
    language?: unknown;
    pushed_at?: unknown;
  } | null;

  const isFork = metaJson?.fork === true;
  const repoSize = typeof metaJson?.size === 'number' ? metaJson.size : 0;
  const primaryLanguage =
    typeof metaJson?.language === 'string' && metaJson.language.length > 0
      ? metaJson.language
      : null;
  const pushedAt = typeof metaJson?.pushed_at === 'string' ? metaJson.pushed_at : null;

  let rateLimited = false;

  // Call 2: README existence — check HTTP 200 without failing on oversized README body
  const readmeRes = await safeFetch(fetchFn, `${repoBase}/readme`, headers, deadline, now);
  let hasReadme: boolean | null = null;
  if (readmeRes) {
    if (isRateLimitedStatus(readmeRes.status)) {
      rateLimited = true;
    } else {
      hasReadme = readmeRes.status === 200;
    }
    await readmeRes.body?.cancel().catch(() => undefined);
  }

  // Call 3: Recent commits (HTTP 409 = empty repository => 0 commits)
  let ownerCommitsInLast5: number | null = null;
  let totalRecentCommits = 0;
  if (!rateLimited) {
    const commitsRes = await safeFetch(
      fetchFn,
      `${repoBase}/commits?per_page=5`,
      headers,
      deadline,
      now,
    );
    if (commitsRes) {
      if (isRateLimitedStatus(commitsRes.status)) {
        rateLimited = true;
        await commitsRes.body?.cancel().catch(() => undefined);
      } else if (commitsRes.status === 409) {
        ownerCommitsInLast5 = 0;
        totalRecentCommits = 0;
        await commitsRes.body?.cancel().catch(() => undefined);
      } else if (commitsRes.ok) {
        const commitsJson = await readBoundedJson(commitsRes, MAX_RESPONSE_BYTES);
        const commits = Array.isArray(commitsJson) ? commitsJson : [];
        totalRecentCommits = commits.length;
        const ownerLower = target.owner.toLowerCase();
        let ownerCount = 0;
        for (const c of commits) {
          if (typeof c !== 'object' || c === null) continue;
          const entry = c as {
            author?: { login?: unknown } | null;
            committer?: { login?: unknown } | null;
          };
          const authorLogin =
            typeof entry.author?.login === 'string' ? entry.author.login.toLowerCase() : null;
          const committerLogin =
            typeof entry.committer?.login === 'string'
              ? entry.committer.login.toLowerCase()
              : null;
          if (authorLogin === ownerLower || committerLogin === ownerLower) {
            ownerCount += 1;
          }
        }
        ownerCommitsInLast5 = ownerCount;
      } else {
        await commitsRes.body?.cancel().catch(() => undefined);
      }
    }
  }

  // Call 4: Root contents for test detection
  let hasTests: boolean | null = null;
  if (!rateLimited) {
    const contentsRes = await safeFetch(fetchFn, `${repoBase}/contents/`, headers, deadline, now);
    if (contentsRes) {
      if (isRateLimitedStatus(contentsRes.status)) {
        rateLimited = true;
        await contentsRes.body?.cancel().catch(() => undefined);
      } else if (contentsRes.ok) {
        const contentsJson = await readBoundedJson(contentsRes, MAX_RESPONSE_BYTES);
        const entries = Array.isArray(contentsJson) ? contentsJson : [];
        hasTests = entries.some((entry) => {
          if (typeof entry !== 'object' || entry === null) return false;
          const name = (entry as { name?: unknown }).name;
          return typeof name === 'string' && TEST_FILE_RE.test(name);
        });
      } else {
        await contentsRes.body?.cancel().catch(() => undefined);
      }
    }
  }

  const languageMatch = matchesClaimedStack(primaryLanguage, claimedStack);
  const claimsBuilt = CLAIM_BUILT_RE.test(claimText);
  const isContradiction =
    (isFork && ownerCommitsInLast5 === 0) || (repoSize === 0 && claimsBuilt);

  const isVerified =
    !isContradiction &&
    repoSize > 0 &&
    hasReadme === true &&
    totalRecentCommits >= 1 &&
    (claimedStack.length === 0 || languageMatch === true);

  const reasons: string[] = [];
  if (isFork && ownerCommitsInLast5 === 0) {
    reasons.push('Repository is a fork with 0 owner commits in the last 5 commits.');
  } else if (repoSize === 0 && claimsBuilt) {
    reasons.push('Repository is empty (size 0) despite a built/shipped claim.');
  } else if (isVerified) {
    reasons.push(`Non-fork/active repo with ${totalRecentCommits} recent commit(s) and README.`);
    if (hasTests) reasons.push('Test configuration or test directory detected.');
    if (languageMatch === true && primaryLanguage) {
      reasons.push(`Primary language ${primaryLanguage} matches claimed stack.`);
    }
  } else {
    reasons.push('Repository exists but lacks sufficient signals to verify the claim.');
  }

  return {
    url: target.canonicalUrl,
    kind: 'github_repo',
    verdict: isContradiction ? 'contradiction' : isVerified ? 'verified_in_artifact' : 'claim_only',
    reasons: reasons.slice(0, 5),
    signals: {
      fork: isFork,
      ownerCommitsInLast5,
      hasReadme,
      hasTests,
      primaryLanguage,
      pushedAt,
      languageMatch,
      httpStatus: metaRes.status,
    },
    criterionIds,
    cache: rateLimited ? 'rate_limited' : 'live',
  };
}
