import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  buildApprovedEvidence,
  buildScreenKitStoreKey,
} from '../src/lib/engine/screen-kit.ts';
import { canonicalJson, sha256Hex } from '../src/lib/engine/sha256.ts';

const ROOT = process.cwd();
const ROLE_FIXTURE_PATH = path.join(ROOT, 'src/fixtures/demo/role.json');
const CANDIDATES_DIR = path.join(ROOT, 'src/fixtures/demo/candidates');
const OUTPUT_PATH = path.join(ROOT, 'src/fixtures/demo/recorded-demo.json');

const BASE_URL = (process.env.RECORD_BASE_URL ?? 'http://127.0.0.1:3000').replace(
  /\/+$/,
  '',
);
const PACE_MS = 1800;

type TraceStage = {
  stage: string;
  model: string | null;
  latencyMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  estCostUsd: number | null;
  cache: 'miss' | 'hit' | 'fixture';
  promptVersion: string;
  fallbackReason?: string;
};

type ApiEnvelope<T> =
  | { ok: true; data: T; trace: TraceStage[] }
  | {
      ok: false;
      error: { code: string; message: string; retryable: boolean };
    };

type ParseResult = {
  text: string;
  truncated: boolean;
  pages: number | null;
  kind: 'pdf' | 'docx' | 'paste';
  quality: { level: 'ok' | 'warn' | 'fail'; flags: string[] };
  sanitizer: { removedChars: number; directiveHits: number };
  dedupe: {
    emailKey: string | null;
    phoneKey: string | null;
    textHash: string;
  };
};

type CriterionVerification = {
  criterionId: string;
  quoteState: 'verified_span' | 'unverified' | 'none';
  span: { start: number; end: number; similarity: number } | null;
  entailment:
    | 'entails'
    | 'partial'
    | 'weak_or_unrelated'
    | 'no_evidence'
    | 'unchecked';
  entailmentReason?: string | null;
  strength:
    | 'concrete_scope_or_metric'
    | 'buzzword_only'
    | 'artifact_verified'
    | 'none';
  artifact: 'verified_in_artifact' | 'claim_only' | 'contradiction' | 'none';
};

type LinkVerdict = {
  url: string;
  kind: 'github_repo' | 'github_profile' | 'web';
  verdict:
    | 'verified_in_artifact'
    | 'claim_only'
    | 'contradiction'
    | 'profile_only'
    | 'reachable'
    | 'unverified_reachable'
    | 'unreachable'
    | 'blocked';
  reasons: string[];
  signals: Record<string, unknown>;
  criterionIds: string[];
  cache: 'live' | 'snapshot' | 'rate_limited';
};

type ScoreResponseData = {
  llm: {
    candidate: {
      displayName: string;
      headline: string;
      yearsExperience: number | null;
      location: string | null;
      roleFamily: string;
    };
    criteria: Array<{
      criterionId: string;
      score: number;
      evidenceState: 'present' | 'absent' | 'contradicted';
      quote: string;
      evidenceStrength: 'concrete_scope_or_metric' | 'buzzword_only' | 'none';
      rationale: string;
    }>;
    roles: unknown[];
    claimedExpertSkills: string[];
    whyLine: string;
  };
  verification: CriterionVerification[];
  consistency: Array<{ kind: string; detail: string }>;
  links: Array<{
    url: string;
    kind: 'github_repo' | 'github_profile' | 'web';
    claimText: string;
    criterionIds: string[];
  }>;
  missingCriterionIds: string[];
};

type RecordedCandidate = {
  id: string;
  filename: string;
  status: 'scored' | 'duplicate' | 'parse_failed';
  parse: ParseResult;
  duplicateOfId: string | null;
  duplicateOfLabel: string | null;
  scoreData: ScoreResponseData | null;
  linkVerdicts: LinkVerdict[];
  scoredAgainstHash: string | null;
  traces: TraceStage[];
};

type Region = 'global_remote' | 'india' | 'mena_us';

type Posting = {
  linkedinPost: {
    hook: string;
    body: string;
    cta: string;
    hashtags: string[];
  };
  jobBoard: {
    title: string;
    summary: string;
    responsibilities: string[];
    mustHaves: string[];
    niceToHaves: string[];
    compensation: string | null;
    locationPolicy: string;
    howToApply: string;
  };
  hnLine: string;
  platforms: Array<{
    platformId: string;
    rank: number;
    why: string;
    signalVsNoise: 'high' | 'medium' | 'low';
    postingTip: string;
  }>;
  changelog: Array<{
    change: string;
    diagnosticKey: string;
  }>;
};

type RecordedPostings = {
  scorecardHash: string;
  baseline: Partial<Record<Region, Posting>>;
  rewritten: Partial<Record<Region, Posting>>;
  traces: {
    baseline: Partial<Record<Region, TraceStage[]>>;
    rewritten: Partial<Record<Region, TraceStage[]>>;
  };
};

type ScreenKit = {
  questions: Array<{
    text: string;
    criterionId: string;
    listenFor: string;
  }>;
  outreachDraft: string;
};

type RecordedScreenKitEntry = {
  candidateId: string;
  scorecardHash: string;
  flipCriterionId: string | null;
  screenKit: ScreenKit;
  traces: TraceStage[];
};

type RecordedDemo = {
  version: 1;
  recordedAt: string;
  asOf: string;
  jd: string;
  hmNotes: string;
  intake: unknown;
  framingAnswers: Record<string, string>;
  scorecard: {
    version: 1;
    roleTitle: string;
    roleFamily: string;
    seniority: 'senior';
    summary: string;
    criteria: Array<{
      id: string;
      name: string;
      description: string;
      priority: 'must' | 'nice';
      dealbreaker: boolean;
      gateMin: number;
      weight: number;
      anchors: { a0: string; a1: string; a2: string; a3: string };
      source: 'jd' | 'hm_notes' | 'framing_answer';
    }>;
    topPriorities: string[];
    impactNodes: Array<{
      id: string;
      label: string;
      workflow: string;
      criterionIds: string[];
    }>;
    lockedAt: string;
    hash: string;
  };
  candidates: RecordedCandidate[];
  postings?: RecordedPostings;
  screenKits?: Record<string, RecordedScreenKitEntry>;
  traces: TraceStage[];
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeTraces(traces: TraceStage[] | undefined): TraceStage[] {
  if (!Array.isArray(traces)) return [];
  return traces.map((t) => ({
    stage: t.stage,
    model: t.model ?? null,
    latencyMs: t.latencyMs,
    inputTokens: t.inputTokens ?? null,
    outputTokens: t.outputTokens ?? null,
    estCostUsd: t.estCostUsd ?? null,
    cache: 'fixture',
    promptVersion: t.promptVersion,
    ...(t.fallbackReason ? { fallbackReason: t.fallbackReason } : {}),
  }));
}

function buildCanonicalScorecard(roleTitle: string) {
  const criteria = [
    {
      id: 'C1',
      name: 'Shipped LLM features in production',
      description:
        'Has built and operated production LLM workflows (classification, extraction, routing, or eval checks) with real traffic rather than toy prototypes.',
      priority: 'must' as const,
      dealbreaker: false,
      gateMin: 2,
      weight: 25,
      anchors: {
        a0: 'No LLM experience or only theoretical coursework.',
        a1: 'Prompt templates, RAG demos, or unshipped internal experiments only.',
        a2: 'Shipped at least one LLM workflow into production with defined handling.',
        a3: 'Owned production LLM service with structured outputs, fallbacks, evals, or measurable volume.',
      },
      source: 'hm_notes' as const,
    },
    {
      id: 'C2',
      name: 'TypeScript full-stack (Next.js/APIs)',
      description:
        'Builds production web apps, typed APIs, and database-backed services end-to-end with TypeScript, Next.js, and Node.js.',
      priority: 'must' as const,
      dealbreaker: false,
      gateMin: 2,
      weight: 20,
      anchors: {
        a0: 'No TypeScript, React, or Node.js backend delivery.',
        a1: 'Frontend-only pages, templates, or minor endpoint edits.',
        a2: 'Delivered full-stack TypeScript features and APIs in production.',
        a3: 'Architected and scaled multi-tenant Next.js/Node APIs with automated testing.',
      },
      source: 'jd' as const,
    },
    {
      id: 'C3',
      name: 'Workflow automation & integrations',
      description:
        'Designs reliable CRM, ad-platform, and webhook automations (HubSpot, Salesforce, Zapier/n8n, or custom workers).',
      priority: 'must' as const,
      dealbreaker: false,
      gateMin: 2,
      weight: 20,
      anchors: {
        a0: 'No integration or workflow automation experience.',
        a1: 'Basic contact forms or ad-hoc no-code triggers without reliability handling.',
        a2: 'Built CRM webhooks and background automation workflows for live clients.',
        a3: 'Owned idempotent multi-system webhook pipelines with retry queues, monitoring, and volume metrics.',
      },
      source: 'hm_notes' as const,
    },
    {
      id: 'C4',
      name: 'Ownership in small remote teams',
      description:
        'Ships autonomously end-to-end in small remote teams with clear US Eastern overlap (>= 4h daily).',
      priority: 'must' as const,
      dealbreaker: false,
      gateMin: 2,
      weight: 15,
      anchors: {
        a0: 'Only worked in heavily layered teams or with no remote ownership shown.',
        a1: 'Executed scoped tickets under direct supervision without end-to-end ownership.',
        a2: 'Owned features end-to-end in a small or remote engineering team.',
        a3: 'Explicitly operated autonomously in an <=20-person remote team with >=4h US Eastern overlap.',
      },
      source: 'hm_notes' as const,
    },
    {
      id: 'C5',
      name: 'Data & reporting (SQL, attribution)',
      description:
        'Builds SQL reporting queries, client dashboards, or marketing attribution tracking views.',
      priority: 'nice' as const,
      dealbreaker: false,
      gateMin: 2,
      weight: 10,
      anchors: {
        a0: 'No SQL or analytics reporting evidence.',
        a1: 'Basic spreadsheets or read-only dashboard consumption.',
        a2: 'Built SQL queries or dashboards supporting business reporting.',
        a3: 'Delivered production SQL attribution dashboards measuring pipeline or paid-campaign ROI.',
      },
      source: 'jd' as const,
    },
    {
      id: 'C6',
      name: 'Growth/marketing domain',
      description:
        'Familiarity with lead generation, paid acquisition funnels, or local agency client operations.',
      priority: 'nice' as const,
      dealbreaker: false,
      gateMin: 2,
      weight: 10,
      anchors: {
        a0: 'No marketing, growth, or lead-gen domain exposure.',
        a1: 'Built general websites or unrelated consumer apps.',
        a2: 'Worked with CRM, ad platforms, or client funnels in a SaaS or agency context.',
        a3: 'Shipped lead-gen, paid-acquisition, or attribution systems directly for local service or agency clients.',
      },
      source: 'jd' as const,
    },
    {
      id: 'C7',
      name: 'Hands-on coding in last 2 years',
      description:
        'Must have written hands-on production code within the last 2 years (not purely executive oversight).',
      priority: 'must' as const,
      dealbreaker: true,
      gateMin: 2,
      weight: 0,
      anchors: {
        a0: 'Explicitly stopped writing hands-on code more than 2 years ago.',
        a1: 'Unclear recency or undocumented dates on recent engineering work.',
        a2: 'Recent individual-contributor shipping shown within the last 2 years.',
        a3: 'Continuous hands-on production coding commits or delivery through 2025–2026.',
      },
      source: 'hm_notes' as const,
    },
  ];

  const canonicalPayload = criteria.map((c) => ({
    anchors: {
      a0: c.anchors.a0,
      a1: c.anchors.a1,
      a2: c.anchors.a2,
      a3: c.anchors.a3,
    },
    dealbreaker: c.dealbreaker,
    description: c.description,
    gateMin: c.gateMin,
    id: c.id,
    name: c.name,
    priority: c.priority,
    source: c.source,
    weight: c.weight,
  }));

  return {
    version: 1 as const,
    roleTitle,
    roleFamily: 'software_engineering',
    seniority: 'senior' as const,
    summary:
      'Hands-on remote full-stack builder owning production LLM lead-routing workflows, TypeScript/Next.js APIs, and CRM webhook integrations for Lanternfield Growth.',
    criteria,
    topPriorities: ['C1', 'C2', 'C3'],
    impactNodes: [
      {
        id: 'N1',
        label: 'Lead Routing',
        workflow:
          'Qualify and route inbound client leads in real time using LLM classification and CRM webhooks.',
        criterionIds: ['C3', 'C1'],
      },
      {
        id: 'N2',
        label: 'Campaign Ops',
        workflow:
          'Keep ad-platform, landing-page, and CRM webhook syncs reliable across client accounts.',
        criterionIds: ['C3', 'C2'],
      },
      {
        id: 'N3',
        label: 'Client Reporting',
        workflow:
          'Maintain TypeScript and SQL attribution dashboards showing pipeline conversion.',
        criterionIds: ['C5', 'C2'],
      },
      {
        id: 'N4',
        label: 'Internal AI Tools',
        workflow:
          'Build small internal AI helpers that cut manual QA and briefing work for account managers.',
        criterionIds: ['C1', 'C4'],
      },
    ],
    lockedAt: '2026-12-01T12:00:00.000Z',
    hash: sha256Hex(canonicalJson(canonicalPayload)),
  };
}

const ARTIFACT_PRIORITY = {
  none: 0,
  claim_only: 1,
  verified_in_artifact: 2,
  contradiction: 3,
} as const;

function applyLinkVerdictsLocal(
  verification: CriterionVerification[],
  verdicts: LinkVerdict[],
  criteriaEvals: ScoreResponseData['llm']['criteria'],
): CriterionVerification[] {
  const bestByCrit = new Map<
    string,
    'claim_only' | 'verified_in_artifact' | 'contradiction'
  >();
  for (const lv of verdicts) {
    if (
      lv.verdict !== 'contradiction' &&
      lv.verdict !== 'verified_in_artifact' &&
      lv.verdict !== 'claim_only'
    ) {
      continue;
    }
    for (const cid of lv.criterionIds) {
      const cur = bestByCrit.get(cid) ?? 'none';
      if (ARTIFACT_PRIORITY[lv.verdict] > ARTIFACT_PRIORITY[cur]) {
        bestByCrit.set(cid, lv.verdict);
      }
    }
  }

  const evalById = new Map(criteriaEvals.map((e) => [e.criterionId, e]));
  return verification.map((v) => {
    const artifact = bestByCrit.get(v.criterionId);
    if (!artifact) return { ...v };
    const ev = evalById.get(v.criterionId);
    const quote = ev?.quote ?? '';
    const hasMetric =
      /\d+(\.\d+)?\s?(%|x|k|m|users|clients|leads|hours|hrs|ms|requests|workflows)\b|\$\s?\d/i.test(
        quote,
      );
    const strength =
      artifact === 'verified_in_artifact'
        ? 'artifact_verified'
        : quote.trim().length === 0
          ? 'none'
          : ev?.evidenceStrength === 'concrete_scope_or_metric' || hasMetric
            ? 'concrete_scope_or_metric'
            : 'buzzword_only';
    return { ...v, artifact, strength };
  });
}

const ENTAIL_FACTORS: Record<string, number> = {
  entails: 1,
  partial: 0.6,
  unchecked: 0.8,
  weak_or_unrelated: 0,
  no_evidence: 0,
};

const STRENGTH_FACTORS: Record<string, number> = {
  artifact_verified: 1,
  concrete_scope_or_metric: 1,
  buzzword_only: 0.5,
  none: 0,
};

function computePoolDiagnosticsLocal(
  scorecard: RecordedDemo['scorecard'],
  candidates: RecordedCandidate[],
) {
  let excludedDuplicates = 0;
  let excludedParseFailures = 0;
  const active: RecordedCandidate[] = [];

  for (const cand of candidates) {
    if (cand.status === 'duplicate' || cand.duplicateOfId !== null) {
      excludedDuplicates += 1;
      continue;
    }
    if (cand.status === 'parse_failed' || cand.parse.quality.level === 'fail') {
      excludedParseFailures += 1;
      continue;
    }
    if (
      cand.status === 'scored' &&
      cand.scoreData &&
      cand.scoredAgainstHash === scorecard.hash
    ) {
      active.push(cand);
    }
  }

  const N = active.length;
  const tierMix = {
    strong_yes: 0,
    worth_a_call: 0,
    needs_human_check: 0,
    not_a_fit: 0,
  };
  const dealbreakers = scorecard.criteria.filter((c) => c.dealbreaker);
  const nonGateMusts = scorecard.criteria.filter(
    (c) => c.priority === 'must' && !c.dealbreaker,
  );
  const dbFail = new Map<string, number>();
  const dbUnk = new Map<string, number>();
  const mustGap = new Map<string, number>();
  for (const d of dealbreakers) {
    dbFail.set(d.id, 0);
    dbUnk.set(d.id, 0);
  }
  for (const m of nonGateMusts) {
    mustGap.set(m.id, 0);
  }

  const slug = (s: string) =>
    s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const targetFamily = slug(scorecard.roleFamily);
  let roleMismatchCount = 0;
  let seniorityMismatchCount = 0;
  let seniorityUnknownCount = 0;

  for (const cand of active) {
    const sd = cand.scoreData!;
    const evalById = new Map(sd.llm.criteria.map((e) => [e.criterionId, e]));
    const verifById = new Map(sd.verification.map((v) => [v.criterionId, v]));

    let wEff = 0;
    let wQual = 0;
    let wUp = 0;
    let hasFailGate = false;
    let hasUnkGate = false;
    let downgraded = 0;
    const effById = new Map<string, number>();

    for (const c of scorecard.criteria) {
      const ev = evalById.get(c.id);
      const vf = verifById.get(c.id);
      const rawScore = ev?.score ?? 0;
      const evidenceState = ev?.evidenceState ?? 'absent';
      const quoteVerified = vf?.quoteState === 'verified_span';
      const entailment = vf?.entailment ?? 'no_evidence';
      const artifact = vf?.artifact ?? 'none';
      const quote = ev?.quote ?? '';
      const hasMetric =
        /\d+(\.\d+)?\s?(%|x|k|m|users|clients|leads|hours|hrs|ms|requests|workflows)\b|\$\s?\d/i.test(
          quote,
        );
      const strength =
        artifact === 'verified_in_artifact'
          ? 'artifact_verified'
          : quote.trim().length === 0
            ? 'none'
            : ev?.evidenceStrength === 'concrete_scope_or_metric' || hasMetric
              ? 'concrete_scope_or_metric'
              : 'buzzword_only';

      const forcedZero =
        evidenceState !== 'present' ||
        !quoteVerified ||
        entailment === 'weak_or_unrelated' ||
        entailment === 'no_evidence' ||
        artifact === 'contradiction';
      const eff = forcedZero
        ? 0
        : strength === 'buzzword_only'
          ? Math.min(rawScore, 1)
          : rawScore;
      effById.set(c.id, eff);

      const q =
        forcedZero || rawScore === 0
          ? 0
          : artifact === 'verified_in_artifact'
            ? 1
            : (ENTAIL_FACTORS[entailment] ?? 0) * (STRENGTH_FACTORS[strength] ?? 0);

      if (
        (c.priority === 'must' || c.weight >= 15) &&
        rawScore >= 2 &&
        forcedZero &&
        evidenceState !== 'contradicted'
      ) {
        downgraded += 1;
      }

      if (c.dealbreaker) {
        const entOk = entailment === 'entails' || entailment === 'partial';
        if (eff >= c.gateMin && entOk) {
          // pass
        } else if (evidenceState === 'contradicted' && quoteVerified && entOk) {
          hasFailGate = true;
          dbFail.set(c.id, (dbFail.get(c.id) ?? 0) + 1);
        } else {
          hasUnkGate = true;
          dbUnk.set(c.id, (dbUnk.get(c.id) ?? 0) + 1);
        }
      }

      wEff += c.weight * eff;
      wQual += c.weight * q;
      if (q < 0.6) wUp += c.weight * (3 - eff);
    }

    const fit = Math.min(100, Math.max(0, wEff / 3));
    const coverage = Math.min(100, Math.max(0, wQual));
    const upside = Math.min(100, Math.max(fit, fit + wUp / 3));
    let tier: keyof typeof tierMix;
    if (hasFailGate) tier = 'not_a_fit';
    else if (hasUnkGate || downgraded > 0) tier = 'needs_human_check';
    else if (fit >= 70 && coverage >= 60) tier = 'strong_yes';
    else if (fit >= 45 || (upside >= 70 && coverage < 60)) tier = 'worth_a_call';
    else if (cand.parse.quality.level === 'warn') tier = 'needs_human_check';
    else tier = 'not_a_fit';
    tierMix[tier] += 1;

    for (const m of nonGateMusts) {
      if ((effById.get(m.id) ?? 0) <= 1) {
        mustGap.set(m.id, (mustGap.get(m.id) ?? 0) + 1);
      }
    }

    if (slug(sd.llm.candidate.roleFamily) !== targetFamily) {
      roleMismatchCount += 1;
    }
    const yrs = sd.llm.candidate.yearsExperience;
    if (yrs === null || !Number.isFinite(yrs)) {
      seniorityUnknownCount += 1;
    } else if (yrs < 5 || yrs > 12) {
      seniorityMismatchCount += 1;
    }
  }

  const ratio = (cnt: number) => (N === 0 ? 0 : cnt / N);
  const signalRatio = ratio(tierMix.strong_yes + tierMix.worth_a_call);
  const roleMismatchRate = ratio(roleMismatchCount);
  const seniorityMismatchRate = ratio(seniorityMismatchCount);

  const metrics: Record<string, number> = {
    signalRatio,
    roleMismatchRate,
    seniorityMismatchRate,
  };
  const leaks: Array<{
    diagnosticKey: string;
    label: string;
    score: number;
    rate: number;
    kind: 'dealbreaker' | 'must_gap' | 'role_mismatch' | 'seniority_mismatch';
  }> = [];

  const dealbreakerRates = dealbreakers.map((d) => {
    const failCount = dbFail.get(d.id) ?? 0;
    const unknownCount = dbUnk.get(d.id) ?? 0;
    const failRate = ratio(failCount);
    const unknownRate = ratio(unknownCount);
    const leakScore = failRate + 0.5 * unknownRate;
    metrics[`failRate_${d.id}`] = failRate;
    metrics[`unknownRate_${d.id}`] = unknownRate;
    const useFail = failRate >= 0.5 * unknownRate;
    leaks.push({
      diagnosticKey: useFail ? `failRate_${d.id}` : `unknownRate_${d.id}`,
      label: useFail ? `${d.name} (gate fail)` : `${d.name} (gate unknown)`,
      score: leakScore,
      rate: useFail ? failRate : unknownRate,
      kind: 'dealbreaker',
    });
    return {
      criterionId: d.id,
      name: d.name,
      failCount,
      unknownCount,
      failRate,
      unknownRate,
      leakScore,
    };
  });

  const mustGaps = nonGateMusts.map((m) => {
    const gapCount = mustGap.get(m.id) ?? 0;
    const gapRate = ratio(gapCount);
    metrics[`gapRate_${m.id}`] = gapRate;
    leaks.push({
      diagnosticKey: `gapRate_${m.id}`,
      label: m.name,
      score: gapRate,
      rate: gapRate,
      kind: 'must_gap',
    });
    return {
      criterionId: m.id,
      name: m.name,
      gapCount,
      gapRate,
    };
  });

  leaks.push(
    {
      diagnosticKey: 'roleMismatchRate',
      label: 'Role family mismatch',
      score: roleMismatchRate,
      rate: roleMismatchRate,
      kind: 'role_mismatch',
    },
    {
      diagnosticKey: 'seniorityMismatchRate',
      label: 'Seniority band mismatch',
      score: seniorityMismatchRate,
      rate: seniorityMismatchRate,
      kind: 'seniority_mismatch',
    },
  );

  const kindOrder = {
    dealbreaker: 0,
    must_gap: 1,
    role_mismatch: 2,
    seniority_mismatch: 3,
  };
  leaks.sort((a, b) => {
    if (Math.abs(b.score - a.score) > 1e-9) return b.score - a.score;
    const kd = kindOrder[a.kind] - kindOrder[b.kind];
    if (kd !== 0) return kd;
    return a.diagnosticKey.localeCompare(b.diagnosticKey);
  });

  const topLeak = N > 0 && leaks[0] && leaks[0].score > 0 ? leaks[0] : null;

  return {
    poolSize: N,
    excludedDuplicates,
    excludedParseFailures,
    tierMix,
    signalRatio,
    dealbreakerRates,
    mustGaps,
    roleMismatchCount,
    roleMismatchRate,
    seniorityMismatchCount,
    seniorityMismatchRate,
    seniorityUnknownCount,
    topLeak,
    metrics,
  };
}

function assertNoLintErrors(label: string, posting: Posting) {
  const combined = [
    posting.linkedinPost.hook,
    posting.linkedinPost.body,
    posting.linkedinPost.cta,
    posting.jobBoard.title,
    posting.jobBoard.summary,
    ...posting.jobBoard.responsibilities,
    ...posting.jobBoard.mustHaves,
    ...posting.jobBoard.niceToHaves,
    posting.jobBoard.locationPolicy,
    posting.jobBoard.howToApply,
    posting.hnLine,
  ].join('\n');

  const jrRe = /\b(?:junior(?:-friendly|-level)?|entry[-\s]level)\b/gi;
  let hasJr = false;
  let jm: RegExpExecArray | null;
  while ((jm = jrRe.exec(combined)) !== null) {
    const prefix = combined.slice(Math.max(0, jm.index - 18), jm.index);
    if (!/\bmentor(?:ing|s|ed)?\s+$/i.test(prefix)) {
      hasJr = true;
      break;
    }
  }
  const hasFivePlus =
    /\b([5-9]|\d{2,})\s*\+?\s*(?:-\s*\d+\s*)?(?:years?|yrs?)\b/i.test(combined);
  if (hasJr && hasFivePlus) {
    throw new Error(`Lint error on ${label}: seniority contradiction (junior + 5+ yrs)`);
  }

  if (/\bremote\b/i.test(combined)) {
    const locRe = /\b(?:on-?site|relocat(?:e|ion|ing)|in-?office)\b/gi;
    let lm: RegExpExecArray | null;
    while ((lm = locRe.exec(combined)) !== null) {
      const start = Math.max(0, lm.index - 35);
      const win = combined.slice(start, lm.index);
      let bIdx = -1;
      for (let i = win.length - 1; i >= 0; i -= 1) {
        if (/[.;!?\n—–]/.test(win[i] ?? '')) {
          bIdx = i;
          break;
        }
      }
      const clause = bIdx >= 0 ? win.slice(bIdx + 1) : win;
      if (!/\b(?:no|not|never|zero|without)\b/i.test(clause)) {
        throw new Error(`Lint error on ${label}: location contradiction (${lm[0]})`);
      }
    }
  }

  const lexMatch =
    /\b(?:rockstar|ninja|guru|wizard|superstar|dominant|aggressive|young|digital native|native english|culture fit|work hard,? play hard|he will|his team)\b/i.exec(
      combined,
    );
  if (lexMatch) {
    throw new Error(`Lint warning on ${label}: inclusive lexicon hit (${lexMatch[0]})`);
  }
}

async function postJson<T>(
  endpoint: string,
  payload: unknown,
): Promise<{ data: T; trace: TraceStage[] }> {
  const url = `${BASE_URL}${endpoint}`;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (res.status === 429) {
      const retryHeader = res.headers.get('Retry-After');
      const waitSec = retryHeader ? Math.max(5, Number.parseInt(retryHeader, 10) || 20) : 20;
      console.warn(`  [429] ${endpoint} rate-limited; waiting ${waitSec}s (attempt ${attempt}/4)...`);
      await sleep(waitSec * 1000);
      continue;
    }

    const body = (await res.json()) as ApiEnvelope<T>;
    if (body.ok) {
      return { data: body.data, trace: body.trace };
    }

    if (body.error.retryable && attempt < 4) {
      const waitMs = attempt * 4000;
      console.warn(
        `  [${body.error.code}] ${endpoint} retryable error; waiting ${waitMs}ms (attempt ${attempt}/4): ${body.error.message}`,
      );
      await sleep(waitMs);
      continue;
    }

    throw new Error(`${endpoint} failed [${body.error.code}]: ${body.error.message}`);
  }
  throw new Error(`${endpoint} exhausted retries.`);
}

const TIER_ORD_LOCAL: Record<string, number> = {
  strong_yes: 0,
  worth_a_call: 1,
  needs_human_check: 2,
  not_a_fit: 3,
};

function evaluateSingleLocal(
  scorecard: RecordedDemo['scorecard'],
  cand: RecordedCandidate,
  override?: {
    critId: string;
    score: number;
    evidenceState: 'present' | 'absent' | 'contradicted';
    quoteState: CriterionVerification['quoteState'];
    entailment: CriterionVerification['entailment'];
    artifact: CriterionVerification['artifact'];
  },
) {
  const sd = cand.scoreData!;
  const evalById = new Map(sd.llm.criteria.map((e) => [e.criterionId, e]));
  const verifById = new Map(sd.verification.map((v) => [v.criterionId, v]));

  let wEff = 0;
  let wQual = 0;
  let wUp = 0;
  let hasFailGate = false;
  let hasUnkGate = false;
  let downgraded = 0;
  const effById = new Map<string, number>();
  const qById = new Map<string, number>();

  for (const c of scorecard.criteria) {
    const ev = evalById.get(c.id);
    const vf = verifById.get(c.id);
    const isOv = override && override.critId === c.id;
    const rawScore = isOv ? override.score : (ev?.score ?? 0);
    const evidenceState = isOv
      ? override.evidenceState
      : (ev?.evidenceState ?? 'absent');
    const quoteVerified = isOv
      ? override.quoteState === 'verified_span'
      : vf?.quoteState === 'verified_span';
    const entailment = isOv
      ? override.entailment
      : (vf?.entailment ?? 'no_evidence');
    const artifact = isOv ? override.artifact : (vf?.artifact ?? 'none');
    const quote = isOv ? 'Verified during 10-minute screen.' : (ev?.quote ?? '');
    const hasMetric =
      /\d+(\.\d+)?\s?(%|x|k|m|users|clients|leads|hours|hrs|ms|requests|workflows)\b|\$\s?\d/i.test(
        quote,
      );
    const strength = isOv
      ? 'concrete_scope_or_metric'
      : artifact === 'verified_in_artifact'
        ? 'artifact_verified'
        : quote.trim().length === 0
          ? 'none'
          : ev?.evidenceStrength === 'concrete_scope_or_metric' || hasMetric
            ? 'concrete_scope_or_metric'
            : 'buzzword_only';

    const forcedZero =
      evidenceState !== 'present' ||
      !quoteVerified ||
      entailment === 'weak_or_unrelated' ||
      entailment === 'no_evidence' ||
      artifact === 'contradiction';
    const eff = forcedZero
      ? 0
      : strength === 'buzzword_only'
        ? Math.min(rawScore, 1)
        : rawScore;
    const q =
      forcedZero || rawScore === 0
        ? 0
        : artifact === 'verified_in_artifact'
          ? 1
          : (ENTAIL_FACTORS[entailment] ?? 0) * (STRENGTH_FACTORS[strength] ?? 0);

    effById.set(c.id, eff);
    qById.set(c.id, q);

    if (
      (c.priority === 'must' || c.weight >= 15) &&
      rawScore >= 2 &&
      forcedZero &&
      evidenceState !== 'contradicted'
    ) {
      downgraded += 1;
    }

    if (c.dealbreaker) {
      const entOk = entailment === 'entails' || entailment === 'partial';
      if (eff >= c.gateMin && entOk) {
        // pass
      } else if (evidenceState === 'contradicted' && quoteVerified && entOk) {
        hasFailGate = true;
      } else {
        hasUnkGate = true;
      }
    }

    wEff += c.weight * eff;
    wQual += c.weight * q;
    if (q < 0.6) wUp += c.weight * (3 - eff);
  }

  const fit = Math.min(100, Math.max(0, wEff / 3));
  const coverage = Math.min(100, Math.max(0, wQual));
  const upside = Math.min(100, Math.max(fit, fit + wUp / 3));
  let tier: string;
  if (hasFailGate) tier = 'not_a_fit';
  else if (hasUnkGate || downgraded > 0) tier = 'needs_human_check';
  else if (fit >= 70 && coverage >= 60) tier = 'strong_yes';
  else if (fit >= 45 || (upside >= 70 && coverage < 60)) tier = 'worth_a_call';
  else if (cand.parse.quality.level === 'warn') tier = 'needs_human_check';
  else tier = 'not_a_fit';

  return {
    candidateId: cand.id,
    tier,
    fit,
    coverage,
    upside,
    hasFailGate,
    effById,
    qById,
  };
}

function rankEvaluationsLocal<
  T extends { candidateId: string; tier: string; fit: number; coverage: number },
>(evals: T[]) {
  return [...evals]
    .sort(
      (a, b) =>
        (TIER_ORD_LOCAL[a.tier] ?? 9) - (TIER_ORD_LOCAL[b.tier] ?? 9) ||
        b.fit - a.fit ||
        b.coverage - a.coverage ||
        a.candidateId.localeCompare(b.candidateId),
    )
    .map((ev, idx) => ({ ...ev, rank: idx + 1 }));
}

function computePoolFlipsLocal(
  scorecard: RecordedDemo['scorecard'],
  activeCandidates: RecordedCandidate[],
) {
  const baseEvals = activeCandidates.map((c) => evaluateSingleLocal(scorecard, c));
  const baseRanked = rankEvaluationsLocal(baseEvals);
  const candById = new Map(activeCandidates.map((c) => [c.id, c]));

  return baseRanked.map((entry) => {
    const cand = candById.get(entry.candidateId)!;
    const isBorderline =
      entry.tier === 'worth_a_call' ||
      entry.tier === 'needs_human_check' ||
      (entry.rank >= 3 && entry.rank <= 10);

    let flip: {
      criterionId: string;
      criterionName: string;
      currentRank: number;
      newRank: number;
      copy: string;
    } | null = null;

    if (!entry.hasFailGate && isBorderline) {
      let best: {
        criterionId: string;
        criterionName: string;
        weight: number;
        newRank: number;
        newTier: string;
      } | null = null;

      for (const crit of scorecard.criteria) {
        const isActive = crit.weight > 0 || crit.dealbreaker;
        const eff = entry.effById.get(crit.id) ?? 0;
        const q = entry.qById.get(crit.id) ?? 0;
        if (!isActive || eff >= 3 || q >= 1) continue;

        const hyp = evaluateSingleLocal(scorecard, cand, {
          critId: crit.id,
          score: 3,
          evidenceState: 'present',
          quoteState: 'verified_span',
          entailment: 'entails',
          artifact: 'none',
        });
        const hypRanked = rankEvaluationsLocal(
          baseEvals.map((ev) => (ev.candidateId === cand.id ? hyp : ev)),
        );
        const hypEntry = hypRanked.find((r) => r.candidateId === cand.id)!;

        if (
          !best ||
          hypEntry.rank < best.newRank ||
          (hypEntry.rank === best.newRank && crit.weight > best.weight) ||
          (hypEntry.rank === best.newRank &&
            crit.weight === best.weight &&
            crit.id.localeCompare(best.criterionId) < 0)
        ) {
          best = {
            criterionId: crit.id,
            criterionName: crit.name,
            weight: crit.weight,
            newRank: hypEntry.rank,
            newTier: hypEntry.tier,
          };
        }
      }

      if (best) {
        const tierImproved =
          (TIER_ORD_LOCAL[best.newTier] ?? 9) < (TIER_ORD_LOCAL[entry.tier] ?? 9);
        if (best.newRank < entry.rank && (best.newRank <= 5 || tierImproved)) {
          flip = {
            criterionId: best.criterionId,
            criterionName: best.criterionName,
            currentRank: entry.rank,
            newRank: best.newRank,
            copy: `#${entry.rank} → #${best.newRank} if "${best.criterionName}" scores 3 in a 10-min screen`,
          };
        }
      }
    }

    const openCriteria = scorecard.criteria
      .filter((c) => (entry.qById.get(c.id) ?? 0) < 0.8 && (c.weight > 0 || c.dealbreaker))
      .map((c) => c.id);

    return { cand, entry, flip, openCriteria };
  });
}

async function main() {
  const args = process.argv.slice(2);
  const onlyIdx = args.indexOf('--only');
  const onlyFile = onlyIdx >= 0 ? args[onlyIdx + 1] : null;
  const fresh = args.includes('--fresh');

  console.log(`Recording demo against: ${BASE_URL}`);
  const healthRes = await fetch(`${BASE_URL}/api/health`);
  const healthBody = (await healthRes.json()) as ApiEnvelope<{
    keyConfigured: boolean;
    fastModel: string;
    strongModel: string;
  }>;
  if (!healthBody.ok || !healthBody.data.keyConfigured) {
    throw new Error(
      `Target ${BASE_URL} is not configured with an active LLM key (keyConfigured=${healthBody.ok ? healthBody.data.keyConfigured : 'error'}). Set RECORD_BASE_URL=https://proofline-blush.vercel.app if local server has no key.`,
    );
  }
  console.log(
    `Target healthy: fast=${healthBody.data.fastModel}, strong=${healthBody.data.strongModel}`,
  );

  const roleFixture = JSON.parse(await readFile(ROLE_FIXTURE_PATH, 'utf8')) as {
    roleTitle: string;
    asOf: string;
    jd: string;
    hmNotes: string;
  };
  const scorecard = buildCanonicalScorecard(roleFixture.roleTitle);

  let existing: RecordedDemo | null = null;
  if (!fresh) {
    try {
      existing = JSON.parse(
        await readFile(OUTPUT_PATH, 'utf8'),
      ) as RecordedDemo;
    } catch {
      existing = null;
    }
  }

  let intake = existing?.intake ?? null;
  let intakeTraces = existing?.traces ?? [];
  if (!intake) {
    console.log('Recording /api/intake...');
    const intakeRes = await postJson<{
      framingQuestions: Array<{ id: string; recommendedOption: string }>;
    }>('/api/intake', {
      jd: roleFixture.jd,
      hmNotes: roleFixture.hmNotes,
    });
    intake = intakeRes.data;
    intakeTraces = normalizeTraces(intakeRes.trace);
    await sleep(PACE_MS);
  }

  const framingAnswers: Record<string, string> = {};
  const intakeObj = intake as {
    framingQuestions?: Array<{ id: string; recommendedOption: string }>;
  };
  for (const q of intakeObj.framingQuestions ?? []) {
    framingAnswers[q.id] = q.recommendedOption;
  }

  const files = (await readdir(CANDIDATES_DIR))
    .filter((f) => f.endsWith('.txt'))
    .sort();
  if (files.length !== 12) {
    throw new Error(`Expected 12 candidate fixtures, found ${files.length}.`);
  }

  const recordedByFile = new Map<string, RecordedCandidate>();
  for (const prevCand of existing?.candidates ?? []) {
    recordedByFile.set(prevCand.filename, prevCand);
  }

  const postingsState: RecordedPostings =
    existing?.postings && existing.postings.scorecardHash === scorecard.hash
      ? {
          scorecardHash: scorecard.hash,
          baseline: { ...(existing.postings.baseline ?? {}) },
          rewritten: { ...(existing.postings.rewritten ?? {}) },
          traces: {
            baseline: { ...(existing.postings.traces?.baseline ?? {}) },
            rewritten: { ...(existing.postings.traces?.rewritten ?? {}) },
          },
        }
      : {
          scorecardHash: scorecard.hash,
          baseline: {},
          rewritten: {},
          traces: { baseline: {}, rewritten: {} },
        };

  const screenKitsState: Record<string, RecordedScreenKitEntry> =
    existing?.screenKits && typeof existing.screenKits === 'object'
      ? { ...existing.screenKits }
      : {};

  const saveCheckpoint = async () => {
    const ordered = files
      .map((f) => recordedByFile.get(f))
      .filter((c): c is RecordedCandidate => c !== undefined);
    const hasAnyPosting =
      Object.keys(postingsState.baseline).length > 0 ||
      Object.keys(postingsState.rewritten).length > 0;
    const hasAnyScreenKit = Object.keys(screenKitsState).length > 0;
    const demoPayload: RecordedDemo = {
      version: 1,
      recordedAt: new Date().toISOString(),
      asOf: roleFixture.asOf,
      jd: roleFixture.jd,
      hmNotes: roleFixture.hmNotes,
      intake,
      framingAnswers,
      scorecard,
      candidates: ordered,
      ...(hasAnyPosting ? { postings: postingsState } : {}),
      ...(hasAnyScreenKit ? { screenKits: screenKitsState } : {}),
      traces: intakeTraces,
    };
    await writeFile(OUTPUT_PATH, `${JSON.stringify(demoPayload, null, 2)}\n`, 'utf8');
  };

  // Dedupe tracking over already-processed non-failed candidates
  const seenCandidates: RecordedCandidate[] = [];

  for (const filename of files) {
    const id = `demo_${filename.replace(/\.txt$/, '').replace(/[^A-Za-z0-9_-]/g, '_')}`;
    const existingCand = recordedByFile.get(filename);
    const shouldSkip =
      existingCand &&
      existingCand.scoredAgainstHash ===
        (existingCand.status === 'scored' ? scorecard.hash : null) &&
      (!onlyFile || onlyFile !== filename);

    if (shouldSkip) {
      if (existingCand.status !== 'parse_failed') {
        seenCandidates.push(existingCand);
      }
      console.log(`Skipping checkpointed ${filename} (${existingCand.status})`);
      continue;
    }

    const rawText = await readFile(path.join(CANDIDATES_DIR, filename), 'utf8');
    console.log(`Processing ${filename}...`);
    const parseRes = await postJson<ParseResult>('/api/parse', {
      pasteText: rawText,
    });
    const parseData = parseRes.data;
    const traces = normalizeTraces(parseRes.trace);

    if (parseData.quality.level === 'fail') {
      const failRec: RecordedCandidate = {
        id,
        filename,
        status: 'parse_failed',
        parse: parseData,
        duplicateOfId: null,
        duplicateOfLabel: null,
        scoreData: null,
        linkVerdicts: [],
        scoredAgainstHash: null,
        traces,
      };
      recordedByFile.set(filename, failRec);
      await saveCheckpoint();
      console.log(`  -> parse_failed (0 LLM calls)`);
      continue;
    }

    const dup = seenCandidates.find(
      (prev) =>
        (parseData.dedupe.emailKey &&
          prev.parse.dedupe.emailKey === parseData.dedupe.emailKey) ||
        (parseData.dedupe.phoneKey &&
          prev.parse.dedupe.phoneKey === parseData.dedupe.phoneKey) ||
        prev.parse.dedupe.textHash === parseData.dedupe.textHash,
    );
    if (dup) {
      const dupRec: RecordedCandidate = {
        id,
        filename,
        status: 'duplicate',
        parse: parseData,
        duplicateOfId: dup.id,
        duplicateOfLabel: dup.filename,
        scoreData: null,
        linkVerdicts: [],
        scoredAgainstHash: null,
        traces,
      };
      recordedByFile.set(filename, dupRec);
      seenCandidates.push(dupRec);
      await saveCheckpoint();
      console.log(`  -> duplicate of ${dup.filename} (0 LLM calls)`);
      continue;
    }

    const scoreRes = await postJson<ScoreResponseData>('/api/score', {
      scorecard,
      candidateId: id,
      text: parseData.text,
      parseQuality: parseData.quality.level,
      directiveHits: parseData.sanitizer.directiveHits,
      asOf: roleFixture.asOf,
    });
    let scoreData = scoreRes.data;
    const allTraces = [...traces, ...normalizeTraces(scoreRes.trace)];

    let linkVerdicts: LinkVerdict[] = [];
    if (scoreData.links.length > 0) {
      const verifyRes = await postJson<LinkVerdict[]>('/api/verify-links', {
        candidateId: id,
        links: scoreData.links.slice(0, 3).map((l) => ({
          url: l.url,
          claimText: l.claimText,
          criterionIds: l.criterionIds,
        })),
        claimedStack: scoreData.llm.claimedExpertSkills.slice(0, 20),
      });
      linkVerdicts = verifyRes.data;
      allTraces.push(...normalizeTraces(verifyRes.trace));
      scoreData = {
        ...scoreData,
        verification: applyLinkVerdictsLocal(
          scoreData.verification,
          linkVerdicts,
          scoreData.llm.criteria,
        ),
      };
    }

    const rec: RecordedCandidate = {
      id,
      filename,
      status: 'scored',
      parse: parseData,
      duplicateOfId: null,
      duplicateOfLabel: null,
      scoreData,
      linkVerdicts,
      scoredAgainstHash: scorecard.hash,
      traces: allTraces,
    };
    recordedByFile.set(filename, rec);
    seenCandidates.push(rec);
    await saveCheckpoint();

    const c1 = scoreData.verification.find((v) => v.criterionId === 'C1');
    console.log(
      `  -> scored (${scoreData.llm.candidate.displayName}) | links=${linkVerdicts.length} | C1=${c1?.quoteState}/${c1?.entailment}/${c1?.artifact}`,
    );
    await sleep(PACE_MS);
  }

  // Final assertions for Proof Lens + zero-cost guards
  console.log('\n--- Recorded Demo Proof Lens Assertions ---');
  const nadia = recordedByFile.get('01-nadia-haddad.txt');
  const marcus = recordedByFile.get('04-marcus-vance.txt');
  const jordan = recordedByFile.get('06-jordan-blake.txt');
  const dup = recordedByFile.get('07-nadia-haddad-dup.txt');
  const corrupt = recordedByFile.get('08-corrupt-scan.txt');

  const checkArtifact = (
    label: string,
    rec: RecordedCandidate | undefined,
    expected: string,
  ) => {
    const c1 = rec?.scoreData?.verification.find((v) => v.criterionId === 'C1');
    const actual = c1?.artifact ?? 'missing';
    console.log(`  ${label}: C1.artifact=${actual} (expected ${expected})`);
    if (actual !== expected) {
      throw new Error(
        `Proof Lens assertion failed for ${label}: expected C1.artifact=${expected}, got ${actual}. Re-run with --only ${rec?.filename}.`,
      );
    }
  };

  checkArtifact('01 Nadia', nadia, 'verified_in_artifact');
  checkArtifact('06 Jordan', jordan, 'claim_only');
  checkArtifact('04 Marcus', marcus, 'contradiction');

  if (dup?.status !== 'duplicate' || dup.duplicateOfLabel !== '01-nadia-haddad.txt') {
    throw new Error(`Expected 07 duplicate of 01, got ${dup?.status} (${dup?.duplicateOfLabel})`);
  }
  if (corrupt?.status !== 'parse_failed') {
    throw new Error(`Expected 08 parse_failed, got ${corrupt?.status}`);
  }

  // Record 4 postings (3 baseline regions + 1 rewritten global_remote)
  console.log('\n--- Recording Posting Studio Fixtures ---');
  const orderedCandidates = files
    .map((f) => recordedByFile.get(f))
    .filter((c): c is RecordedCandidate => c !== undefined);
  const diagnostics = computePoolDiagnosticsLocal(scorecard, orderedCandidates);
  console.log(
    `Computed diagnostics: N=${diagnostics.poolSize}, signalRatio=${diagnostics.signalRatio}, topLeak=${diagnostics.topLeak?.diagnosticKey ?? 'none'} (${diagnostics.topLeak?.score ?? 0})`,
  );

  const intakeConflicts =
    ((intake as { conflicts?: unknown[] })?.conflicts ?? []) as unknown[];

  const regions: Region[] = ['global_remote', 'india', 'mena_us'];
  for (const region of regions) {
    if (postingsState.baseline[region] && !args.includes('--fresh-postings')) {
      console.log(`Skipping checkpointed baseline posting (${region})`);
      continue;
    }
    console.log(`Recording /api/posting baseline (${region})...`);
    const res = await postJson<Posting>('/api/posting', {
      jd: roleFixture.jd,
      scorecard,
      region,
      diagnostics: null,
      currentPosting: null,
      intakeConflicts,
    });
    assertNoLintErrors(`baseline.${region}`, res.data);
    postingsState.baseline[region] = res.data;
    postingsState.traces.baseline[region] = normalizeTraces(res.trace);
    await saveCheckpoint();
    await sleep(PACE_MS);
  }

  if (
    !postingsState.rewritten.global_remote ||
    args.includes('--fresh-postings')
  ) {
    console.log('Recording /api/posting rewrite (global_remote)...');
    const res = await postJson<Posting>('/api/posting', {
      jd: roleFixture.jd,
      scorecard,
      region: 'global_remote',
      diagnostics,
      currentPosting: postingsState.baseline.global_remote ?? null,
      intakeConflicts,
    });
    assertNoLintErrors('rewritten.global_remote', res.data);
    postingsState.rewritten.global_remote = res.data;
    postingsState.traces.rewritten.global_remote = normalizeTraces(res.trace);
    await saveCheckpoint();
  } else {
    console.log('Skipping checkpointed rewritten posting (global_remote)');
  }

  // Validate all recorded postings & changelog keys
  for (const region of regions) {
    const p = postingsState.baseline[region];
    if (!p) throw new Error(`Missing baseline posting for ${region}`);
    assertNoLintErrors(`baseline.${region}`, p);
  }
  const rewritten = postingsState.rewritten.global_remote;
  if (!rewritten) {
    throw new Error('Missing rewritten.global_remote posting');
  }
  assertNoLintErrors('rewritten.global_remote', rewritten);
  if (rewritten.changelog.length < 1) {
    throw new Error('Expected rewritten.global_remote.changelog.length >= 1');
  }
  for (const item of rewritten.changelog) {
    if (!Object.prototype.hasOwnProperty.call(diagnostics.metrics, item.diagnosticKey)) {
      throw new Error(
        `Invalid changelog diagnosticKey "${item.diagnosticKey}" not in diagnostics.metrics`,
      );
    }
  }
  console.log(
    `Verified rewritten.global_remote changelog (${rewritten.changelog.length} validated entries): ${rewritten.changelog.map((c) => c.diagnosticKey).join(', ')}`,
  );

  // Record Screen Kits for Top 5 + all Flip candidates (8 active demo candidates)
  console.log('\n--- Recording Screen Kit Fixtures ---');
  const activeScored = orderedCandidates.filter(
    (c) =>
      c.status === 'scored' &&
      c.scoreData !== null &&
      c.scoredAgainstHash === scorecard.hash,
  );
  const poolWithFlips = computePoolFlipsLocal(scorecard, activeScored);
  const screenKitTargets = poolWithFlips.filter(
    (item) => item.entry.rank <= 5 || item.flip !== null,
  );
  console.log(
    `Selected ${screenKitTargets.length} Screen Kit targets: ${screenKitTargets
      .map(
        (t) =>
          `#${t.entry.rank} ${t.cand.scoreData!.llm.candidate.displayName} (flip=${t.flip?.criterionId ?? 'none'})`,
      )
      .join(', ')}`,
  );

  const freshScreenKits = args.includes('--fresh-screen-kits');
  for (const target of screenKitTargets) {
    const flipCriterionId = target.flip?.criterionId ?? null;
    const storeKey = buildScreenKitStoreKey(
      target.cand.id,
      scorecard.hash,
      flipCriterionId,
    );
    const existingKit = screenKitsState[storeKey];
    if (existingKit && !freshScreenKits) {
      if (
        flipCriterionId &&
        existingKit.screenKit.questions[0]?.criterionId !== flipCriterionId
      ) {
        throw new Error(
          `Existing Screen Kit ${storeKey} has Q1 bound to ${existingKit.screenKit.questions[0]?.criterionId}, expected ${flipCriterionId}`,
        );
      }
      console.log(`Skipping checkpointed Screen Kit (${storeKey})`);
      continue;
    }

    const approvedEvidence = buildApprovedEvidence({
      scorecard,
      criteriaEvals: target.cand.scoreData!.llm.criteria,
      verification: target.cand.scoreData!.verification,
    });
    console.log(
      `Recording /api/screen-kit for #${target.entry.rank} ${target.cand.scoreData!.llm.candidate.displayName} (flip=${flipCriterionId ?? 'none'}, approved=${approvedEvidence.length})...`,
    );
    const res = await postJson<ScreenKit>('/api/screen-kit', {
      scorecard,
      candidateId: target.cand.id,
      displayName: target.cand.scoreData!.llm.candidate.displayName,
      approvedEvidence,
      flip: target.flip,
      openCriteria: target.openCriteria,
    });
    if (
      flipCriterionId &&
      res.data.questions[0]?.criterionId !== flipCriterionId
    ) {
      throw new Error(
        `Screen Kit Q1 mismatch for ${target.cand.id}: got ${res.data.questions[0]?.criterionId}, expected ${flipCriterionId}`,
      );
    }

    screenKitsState[storeKey] = {
      candidateId: target.cand.id,
      scorecardHash: scorecard.hash,
      flipCriterionId,
      screenKit: res.data,
      traces: normalizeTraces(res.trace),
    };
    await saveCheckpoint();
    await sleep(PACE_MS);
  }

  console.log(
    `\nSaved ${OUTPUT_PATH} (${files.length} candidates + 4 postings + ${Object.keys(screenKitsState).length} screen kits, scorecard hash ${scorecard.hash.slice(0, 12)}).`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
