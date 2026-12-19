import { describe, expect, it, vi } from 'vitest';
import { inspectGitHubLink, parseGitHubUrl } from './github';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('parseGitHubUrl', () => {
  it('normalizes repo and profile URLs and strips .git', () => {
    expect(parseGitHubUrl('https://www.github.com/Acme/App.git/')).toEqual({
      kind: 'github_repo',
      owner: 'Acme',
      repo: 'App',
      canonicalUrl: 'https://github.com/Acme/App',
    });
    expect(parseGitHubUrl('https://github.com/alice-dev/')).toEqual({
      kind: 'github_profile',
      owner: 'alice-dev',
      canonicalUrl: 'https://github.com/alice-dev',
    });
    expect(parseGitHubUrl('https://github.com/acme/..')).toBeNull();
    expect(parseGitHubUrl('https://evil.example/acme/app')).toBeNull();
  });
});

describe('inspectGitHubLink', () => {
  it('marks a fork with 0 owner commits as contradiction', async () => {
    const fetchFn = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = String(input);
      expect(new Headers(init?.headers).get('user-agent')).toBe('proofline-verifier');
      if (url.endsWith('/repos/marcus/ai-fork')) {
        return jsonResponse({
          fork: true,
          size: 420,
          language: 'Python',
          pushed_at: '2026-09-01T00:00:00Z',
        });
      }
      if (url.endsWith('/readme')) {
        return new Response('x', { status: 200 });
      }
      if (url.includes('/commits?per_page=5')) {
        return jsonResponse([
          { author: { login: 'upstream-author' }, committer: { login: 'upstream-author' } },
        ]);
      }
      if (url.endsWith('/contents/')) {
        return jsonResponse([{ name: 'README.md', type: 'file' }]);
      }
      return jsonResponse({}, 404);
    });

    const verdict = await inspectGitHubLink(
      { url: 'https://github.com/marcus/ai-fork', criterionIds: ['C1'] },
      { fetchFn, token: null },
    );

    expect(verdict?.verdict).toBe('contradiction');
    expect(verdict?.signals.fork).toBe(true);
    expect(verdict?.signals.ownerCommitsInLast5).toBe(0);
    expect(verdict?.cache).toBe('live');
  });

  it('marks an original repo with README, commits, and matching language as verified_in_artifact even with oversized README', async () => {
    const hugeBody = 'a'.repeat(300 * 1024);
    const fetchFn = vi.fn(async (input: URL | RequestInfo) => {
      const url = String(input);
      if (url.endsWith('/repos/nadia/lead-router')) {
        return jsonResponse({
          fork: false,
          size: 1200,
          language: 'TypeScript',
          pushed_at: '2026-11-10T00:00:00Z',
        });
      }
      if (url.endsWith('/readme')) {
        return new Response(hugeBody, { status: 200 });
      }
      if (url.includes('/commits?per_page=5')) {
        return jsonResponse([
          { author: { login: 'Nadia' }, committer: { login: 'nadia' } },
          { author: null, committer: { login: 'NADIA' } },
        ]);
      }
      if (url.endsWith('/contents/')) {
        return jsonResponse([
          { name: 'README.md', type: 'file' },
          { name: 'vitest.config.ts', type: 'file' },
        ]);
      }
      return jsonResponse({}, 404);
    });

    const verdict = await inspectGitHubLink(
      {
        url: 'https://github.com/nadia/lead-router',
        claimedStack: ['TypeScript', 'Next.js'],
        criterionIds: ['C1'],
      },
      { fetchFn, token: null },
    );

    expect(verdict?.verdict).toBe('verified_in_artifact');
    expect(verdict?.signals.hasReadme).toBe(true);
    expect(verdict?.signals.hasTests).toBe(true);
    expect(verdict?.signals.ownerCommitsInLast5).toBe(2);
    expect(verdict?.signals.languageMatch).toBe(true);
  });

  it('treats 409 empty commits response as 0 commits', async () => {
    const fetchFn = vi.fn(async (input: URL | RequestInfo) => {
      const url = String(input);
      if (url.endsWith('/repos/demo/empty')) {
        return jsonResponse({
          fork: false,
          size: 0,
          language: null,
          pushed_at: null,
        });
      }
      if (url.endsWith('/readme')) return new Response('', { status: 404 });
      if (url.includes('/commits?per_page=5')) return jsonResponse({ message: 'Git Repository is empty.' }, 409);
      if (url.endsWith('/contents/')) return jsonResponse([], 404);
      return jsonResponse({}, 404);
    });

    const verdict = await inspectGitHubLink(
      { url: 'https://github.com/demo/empty', claimText: 'Built and shipped a SaaS app' },
      { fetchFn },
    );

    expect(verdict?.verdict).toBe('contradiction');
    expect(verdict?.signals.ownerCommitsInLast5).toBe(0);
  });

  it('short-circuits on 404 and 403/429 with only 1 API call', async () => {
    const fetch404 = vi.fn(async () => jsonResponse({ message: 'Not Found' }, 404));
    const v404 = await inspectGitHubLink(
      { url: 'https://github.com/demo/private-repo' },
      { fetchFn: fetch404 },
    );
    expect(v404?.verdict).toBe('claim_only');
    expect(v404?.cache).toBe('live');
    expect(fetch404).toHaveBeenCalledTimes(1);

    const fetch403 = vi.fn(async () => jsonResponse({ message: 'rate limit' }, 403));
    const v403 = await inspectGitHubLink(
      { url: 'https://github.com/demo/limited-repo' },
      { fetchFn: fetch403 },
    );
    expect(v403?.verdict).toBe('claim_only');
    expect(v403?.cache).toBe('rate_limited');
    expect(fetch403).toHaveBeenCalledTimes(1);

    const fetch429 = vi.fn(async () => jsonResponse({ message: 'too many requests' }, 429));
    const v429 = await inspectGitHubLink(
      { url: 'https://github.com/demo/limited-repo-2' },
      { fetchFn: fetch429 },
    );
    expect(v429?.verdict).toBe('claim_only');
    expect(v429?.cache).toBe('rate_limited');
    expect(fetch429).toHaveBeenCalledTimes(1);
  });

  it('always returns profile_only for profile links', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse([
        { fork: false, language: 'TypeScript', pushed_at: '2026-10-01T00:00:00Z' },
        { fork: true, language: 'Python', pushed_at: '2026-09-01T00:00:00Z' },
      ]),
    );

    const verdict = await inspectGitHubLink(
      { url: 'https://github.com/priya-dev', criterionIds: ['C2'] },
      { fetchFn },
    );

    expect(verdict?.kind).toBe('github_profile');
    expect(verdict?.verdict).toBe('profile_only');
    expect(verdict?.signals.primaryLanguage).toBe('TypeScript');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});
