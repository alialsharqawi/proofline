import {
  errorJson,
  MAX_JSON_BODY_BYTES,
  okJson,
  readBoundedJson,
} from '@/lib/api/envelope';
import { getEnv } from '@/lib/env';
import {
  type LinkVerdict,
  type TraceStage,
  VerifyLinksRequestSchema,
} from '@/lib/schemas';
import { inspectGitHubLink, parseGitHubUrl } from '@/lib/security/github';
import { checkRouteRateLimit } from '@/lib/security/rate-limit';
import { lookupSnapshotVerdict } from '@/lib/security/snapshots';
import { checkWebUrl } from '@/lib/security/ssrf';

export const runtime = 'nodejs';
export const maxDuration = 30;

const VERIFY_LINKS_LIMIT_PER_10_MIN = 20;
const TEN_MINUTES_MS = 10 * 60 * 1000;
const PROMPT_VERSION = 't4-verify-links-v1';

export async function POST(request: Request) {
  const limitCheck = checkRouteRateLimit(
    request,
    'verify-links',
    VERIFY_LINKS_LIMIT_PER_10_MIN,
    TEN_MINUTES_MS,
  );
  if (!limitCheck.allowed) {
    return errorJson(
      'rate_limited',
      'Link verification rate limit reached (20 requests per 10 minutes). Please wait before retrying.',
      429,
      true,
      { 'Retry-After': String(limitCheck.retryAfterSeconds) },
    );
  }

  const jsonResult = await readBoundedJson(request, MAX_JSON_BODY_BYTES);
  if (!jsonResult.ok) {
    return errorJson(
      jsonResult.code,
      jsonResult.message,
      jsonResult.status,
      false,
    );
  }

  const parsedReq = VerifyLinksRequestSchema.safeParse(jsonResult.body);
  if (!parsedReq.success) {
    const firstIssue =
      parsedReq.error.issues[0]?.message ??
      'Invalid /api/verify-links request payload.';
    return errorJson('bad_request', firstIssue, 400, false);
  }

  const startedAt = Date.now();
  const { links, claimedStack } = parsedReq.data;
  const githubToken = getEnv().githubToken;
  const verdicts: LinkVerdict[] = [];
  let allSnapshots = links.length > 0;

  for (const link of links) {
    const snapshot = lookupSnapshotVerdict(link.url, link.criterionIds);
    if (snapshot) {
      verdicts.push(snapshot);
      continue;
    }

    allSnapshots = false;

    const ghTarget = parseGitHubUrl(link.url);
    if (ghTarget) {
      const ghVerdict = await inspectGitHubLink(
        {
          url: link.url,
          claimText: link.claimText,
          criterionIds: link.criterionIds,
          claimedStack,
        },
        { token: githubToken },
      );
      if (ghVerdict) {
        verdicts.push(ghVerdict);
        continue;
      }
    }

    const webRes = await checkWebUrl(link.url);
    verdicts.push({
      url: link.url,
      kind: 'web',
      verdict: webRes.verdict,
      reasons: webRes.reasons.slice(0, 5),
      signals: {
        fork: null,
        ownerCommitsInLast5: null,
        hasReadme: null,
        hasTests: null,
        primaryLanguage: null,
        pushedAt: null,
        languageMatch: null,
        httpStatus: webRes.httpStatus,
      },
      criterionIds: link.criterionIds,
      cache: 'live',
    });
  }

  const trace: TraceStage[] = [
    {
      stage: 'verify_links',
      model: null,
      latencyMs: Math.max(0, Date.now() - startedAt),
      inputTokens: null,
      outputTokens: null,
      estCostUsd: null,
      cache: allSnapshots ? 'fixture' : 'miss',
      promptVersion: PROMPT_VERSION,
    },
  ];

  return okJson(verdicts, trace);
}
