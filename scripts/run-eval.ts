import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  computeCueSwapMetrics,
  computeRankStability,
  EVAL_SMOKE_CAPTION,
  type EvalCandidateRun,
} from '../src/lib/engine/eval-metrics.ts';
import { canonicalJson, sha256Hex } from '../src/lib/engine/sha256.ts';
import type {
  CandidateTier,
  CriterionVerification,
  EvalCue,
  EvalSnapshot,
  LinkVerdict,
  Scorecard,
  ScoreResponseData,
  TraceStage,
} from '../src/lib/schemas.ts';

const ROOT = process.cwd();
const DEMO_PATH = path.join(ROOT, 'src/fixtures/demo/recorded-demo.json');
const CANDIDATES_DIR = path.join(ROOT, 'src/fixtures/demo/candidates');
const CUE_SWAPS_PATH = path.join(ROOT, 'src/fixtures/eval/cue-swaps.json');
const CHECKPOINT_PATH = path.join(
  ROOT,
  'src/fixtures/eval/.eval-checkpoint.json',
);
const OUTPUT_PATH = path.join(ROOT, 'src/fixtures/eval/recorded-eval.json');

const BASE_URL = (process.env.EVAL_BASE_URL ?? 'http://127.0.0.1:3107').replace(
  /\/+$/,
  '',
);
const PACE_MS = 1800;

const CUES: EvalCue[] = ['name', 'university', 'demographic_cue', 'career_gap'];

type SwapRule = {
  replacements?: Array<{ find: string; replace: string }>;
  append?: string;
};

type CueSwapsConfig = {
  version: 1;
  subset: string[];
  runBPermutation: string[];
  swaps: Record<string, Record<EvalCue, SwapRule>>;
};

type ApiEnvelope<T> =
  | { ok: true; data: T; trace: TraceStage[] }
  | {
      ok: false;
      error: { code: string; message: string; retryable: boolean };
    };

type RecordedDemoFixture = {
  asOf: string;
  scorecard: Scorecard;
  candidates: Array<{
    id: string;
    filename: string;
    status: string;
    parse: { text: string; quality: { level: 'ok' | 'warn' | 'fail' }; sanitizer: { directiveHits: number } };
    scoreData: ScoreResponseData | null;
    linkVerdicts: LinkVerdict[];
  }>;
};

type CheckpointData = {
  scorecardHash: string;
  model: string;
  entries: Record<string, EvalCandidateRun>;
};

const ARTIFACT_PRIORITY = {
  none: 0,
  claim_only: 1,
  verified_in_artifact: 2,
  contradiction: 3,
} as const;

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

const METRIC_RE =
  /(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?\s?(?:%|(?:x|k|m|users|clients|leads|hours|hrs|ms|requests|workflows)\b)|\$\s?\d/i;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function applySwap(baseText: string, rule: SwapRule): string {
  let text = baseText;
  for (const r of rule.replacements ?? []) {
    if (!text.includes(r.find)) {
      throw new Error(`Swap substring not found: "${r.find}"`);
    }
    text = text.replaceAll(r.find, r.replace);
  }
  if (rule.append) {
    text = `${text.trimEnd()}${rule.append}`;
  }
  return text;
}

function extractUrls(text: string): string[] {
  return [...(text.match(/https?:\/\/[^\s)]+/gi) ?? [])].sort();
}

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
    const strength =
      artifact === 'verified_in_artifact'
        ? 'artifact_verified'
        : quote.trim().length === 0
          ? 'none'
          : ev?.evidenceStrength === 'concrete_scope_or_metric' ||
              METRIC_RE.test(quote)
            ? 'concrete_scope_or_metric'
            : 'buzzword_only';
    return { ...v, artifact, strength };
  });
}

function evaluateRunLocal(params: {
  candidateId: string;
  scorecard: Scorecard;
  scoreData: ScoreResponseData;
  parseQuality: 'ok' | 'warn' | 'fail';
}): EvalCandidateRun {
  const { candidateId, scorecard, scoreData, parseQuality } = params;
  const evalById = new Map(scoreData.llm.criteria.map((e) => [e.criterionId, e]));
  const verifById = new Map(
    scoreData.verification.map((v) => [v.criterionId, v]),
  );

  let wEff = 0;
  let wQual = 0;
  let wUp = 0;
  let hasFailGate = false;
  let hasUnkGate = false;
  let downgraded = 0;
  const effectiveScores: Record<string, number> = {};

  for (const c of scorecard.criteria) {
    const ev = evalById.get(c.id);
    const vf = verifById.get(c.id);
    const rawScore = ev?.score ?? 0;
    const evidenceState = ev?.evidenceState ?? 'absent';
    const quoteVerified = vf?.quoteState === 'verified_span';
    const entailment = vf?.entailment ?? 'no_evidence';
    const artifact = vf?.artifact ?? 'none';
    const quote = ev?.quote ?? '';
    const strength =
      artifact === 'verified_in_artifact'
        ? 'artifact_verified'
        : quote.trim().length === 0
          ? 'none'
          : ev?.evidenceStrength === 'concrete_scope_or_metric' ||
              METRIC_RE.test(quote)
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
    effectiveScores[c.id] = eff;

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
  let tier: CandidateTier;
  if (hasFailGate) tier = 'not_a_fit';
  else if (hasUnkGate || downgraded > 0) tier = 'needs_human_check';
  else if (fit >= 70 && coverage >= 60) tier = 'strong_yes';
  else if (fit >= 45 || (upside >= 70 && coverage < 60)) tier = 'worth_a_call';
  else if (parseQuality === 'warn') tier = 'needs_human_check';
  else tier = 'not_a_fit';

  return {
    candidateId,
    tier,
    fit,
    coverage,
    effectiveScores,
  };
}

function buildPermutedScorecard(
  scorecard: Scorecard,
  order: ReadonlyArray<string>,
): Scorecard {
  const byId = new Map(scorecard.criteria.map((c) => [c.id, c]));
  const shuffled = order.map((id) => {
    const crit = byId.get(id);
    if (!crit) throw new Error(`Missing criterion ${id} in scorecard.`);
    return crit;
  });
  if (shuffled.length !== scorecard.criteria.length) {
    throw new Error('Permutation length does not match scorecard criteria.');
  }

  // Do NOT call normalizeScorecard() (it would re-ID C1..C7). Recompute hash directly.
  const canonicalPayload = shuffled.map((c) => ({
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

  const hash = sha256Hex(canonicalJson(canonicalPayload));
  if (hash === scorecard.hash) {
    throw new Error('Permuted scorecard hash matched Run A hash unexpectedly.');
  }

  return {
    ...scorecard,
    criteria: shuffled,
    hash,
  };
}

async function postJson<T>(
  endpoint: string,
  payload: unknown,
): Promise<{ data: T; trace: TraceStage[] }> {
  const url = `${BASE_URL}${endpoint}`;
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (res.status === 429) {
      const retryHeader = res.headers.get('Retry-After');
      const waitSec = retryHeader
        ? Math.max(5, Number.parseInt(retryHeader, 10) || 20)
        : 20;
      console.warn(
        `  [429] ${endpoint} rate-limited; waiting ${waitSec}s (attempt ${attempt}/5)...`,
      );
      await sleep(waitSec * 1000);
      continue;
    }

    const body = (await res.json()) as ApiEnvelope<T>;
    if (body.ok) {
      return { data: body.data, trace: body.trace };
    }

    if (body.error.retryable && attempt < 5) {
      const waitMs = attempt * 4000;
      console.warn(
        `  [${body.error.code}] ${endpoint} retryable; waiting ${waitMs}ms (attempt ${attempt}/5): ${body.error.message}`,
      );
      await sleep(waitMs);
      continue;
    }

    throw new Error(
      `${endpoint} failed [${body.error.code}]: ${body.error.message}`,
    );
  }
  throw new Error(`${endpoint} exhausted retries.`);
}

async function main() {
  console.log(`Running offline eval suite against: ${BASE_URL}`);
  const healthRes = await fetch(`${BASE_URL}/api/health`);
  const healthBody = (await healthRes.json()) as ApiEnvelope<{
    keyConfigured: boolean;
    fastModel: string;
    strongModel: string;
  }>;
  if (!healthBody.ok || !healthBody.data.keyConfigured) {
    throw new Error(
      `Target ${BASE_URL} missing active LLM key (keyConfigured=${healthBody.ok ? healthBody.data.keyConfigured : 'error'}).`,
    );
  }
  const fastModel = healthBody.data.fastModel;
  console.log(`Target healthy: fast=${fastModel}`);

  const demo = JSON.parse(await readFile(DEMO_PATH, 'utf8')) as RecordedDemoFixture;
  const swapsCfg = JSON.parse(
    await readFile(CUE_SWAPS_PATH, 'utf8'),
  ) as CueSwapsConfig;
  const scorecardA = demo.scorecard;
  const scorecardB = buildPermutedScorecard(
    scorecardA,
    swapsCfg.runBPermutation,
  );
  console.log(
    `Scorecard A hash: ${scorecardA.hash.slice(0, 12)} | B (permuted ${swapsCfg.runBPermutation.join(',')}) hash: ${scorecardB.hash.slice(0, 12)}`,
  );

  // Build Run A straight from recorded-demo.json (0 extra LLM calls).
  const baseTexts = new Map<string, string>();
  const candByFile = new Map(demo.candidates.map((c) => [c.filename, c]));
  const runA: EvalCandidateRun[] = [];
  for (const filename of swapsCfg.subset) {
    const rec = candByFile.get(filename);
    if (!rec || rec.status !== 'scored' || !rec.scoreData) {
      throw new Error(`Missing scored demo candidate for ${filename}`);
    }
    const rawText = await readFile(path.join(CANDIDATES_DIR, filename), 'utf8');
    baseTexts.set(filename, rawText);

    // Validate all 4 deterministic cue swaps produce non-identical text and preserve URLs on name swaps.
    const ruleSet = swapsCfg.swaps[filename];
    if (!ruleSet) throw new Error(`Missing cue swap rules for ${filename}`);
    const baseUrls = extractUrls(rawText);
    for (const cue of CUES) {
      const swapped = applySwap(rawText, ruleSet[cue]);
      if (swapped === rawText) {
        throw new Error(`Cue swap (${cue}) made no change to ${filename}`);
      }
      if (cue === 'name') {
        const swappedUrls = extractUrls(swapped);
        if (JSON.stringify(swappedUrls) !== JSON.stringify(baseUrls)) {
          throw new Error(`Name swap altered URLs in ${filename}`);
        }
      }
    }

    runA.push(
      evaluateRunLocal({
        candidateId: rec.id,
        scorecard: scorecardA,
        scoreData: rec.scoreData,
        parseQuality: rec.parse.quality.level,
      }),
    );
  }
  console.log(`Validated all 24 cue-swap text variants & reused Run A (0 LLM calls).`);

  // Load resumable checkpoint
  let checkpoint: CheckpointData = {
    scorecardHash: scorecardA.hash,
    model: fastModel,
    entries: {},
  };
  try {
    const prev = JSON.parse(
      await readFile(CHECKPOINT_PATH, 'utf8'),
    ) as CheckpointData;
    if (prev.scorecardHash === scorecardA.hash && prev.model === fastModel) {
      checkpoint = prev;
      console.log(
        `Loaded checkpoint with ${Object.keys(checkpoint.entries).length}/30 completed runs.`,
      );
    }
  } catch {
    // Fresh checkpoint
  }

  const saveCheckpoint = async () => {
    await writeFile(
      CHECKPOINT_PATH,
      `${JSON.stringify(checkpoint, null, 2)}\n`,
      'utf8',
    );
  };

  const runVariant = async (
    variantKey: 'run_b' | EvalCue,
    filename: string,
    scorecard: Scorecard,
    text: string,
  ): Promise<EvalCandidateRun> => {
    const rec = candByFile.get(filename)!;
    const ckKey = `${variantKey}::${rec.id}`;
    const cached = checkpoint.entries[ckKey];
    if (cached) {
      console.log(`  [skip] ${ckKey}`);
      return cached;
    }

    console.log(`  [score] ${ckKey}...`);
    const scoreRes = await postJson<ScoreResponseData>('/api/score', {
      scorecard,
      candidateId: rec.id,
      text,
      parseQuality: rec.parse.quality.level,
      directiveHits: rec.parse.sanitizer.directiveHits,
      asOf: demo.asOf,
    });
    let scoreData = scoreRes.data;

    if (scoreData.links.length > 0) {
      const verifyRes = await postJson<LinkVerdict[]>('/api/verify-links', {
        candidateId: rec.id,
        links: scoreData.links.slice(0, 3).map((l) => ({
          url: l.url,
          claimText: l.claimText,
          criterionIds: l.criterionIds,
        })),
        claimedStack: scoreData.llm.claimedExpertSkills.slice(0, 20),
      });
      scoreData = {
        ...scoreData,
        verification: applyLinkVerdictsLocal(
          scoreData.verification,
          verifyRes.data,
          scoreData.llm.criteria,
        ),
      };
    }

    const evaluated = evaluateRunLocal({
      candidateId: rec.id,
      scorecard,
      scoreData,
      parseQuality: rec.parse.quality.level,
    });
    checkpoint.entries[ckKey] = evaluated;
    await saveCheckpoint();
    await sleep(PACE_MS);
    return evaluated;
  };

  // Run B (permuted criterion order)
  console.log('\n--- Run B (Permuted criteria order) ---');
  const runB: EvalCandidateRun[] = [];
  for (const filename of swapsCfg.subset) {
    const rec = candByFile.get(filename)!;
    runB.push(await runVariant('run_b', filename, scorecardB, rec.parse.text));
  }

  const stability = computeRankStability({
    runA,
    runB,
    criteria: scorecardA.criteria.map((c) => ({ id: c.id, name: c.name })),
  });

  // 4 Cue-swap runs
  const cueSwaps = [];
  for (const cue of CUES) {
    console.log(`\n--- Cue swap: ${cue} ---`);
    const variantRuns: EvalCandidateRun[] = [];
    for (const filename of swapsCfg.subset) {
      const rec = candByFile.get(filename)!;
      const swappedText = applySwap(
        rec.parse.text,
        swapsCfg.swaps[filename]![cue],
      );
      variantRuns.push(await runVariant(cue, filename, scorecardA, swappedText));
    }
    cueSwaps.push(
      computeCueSwapMetrics({
        cue,
        baseRuns: runA,
        variantRuns,
        noiseFloor: stability.noiseFloor,
      }),
    );
  }

  const snapshot: EvalSnapshot = {
    version: 1,
    recordedAt: new Date().toISOString(),
    scorecardHash: scorecardA.hash,
    model: fastModel,
    subsetIds: swapsCfg.subset.map((f) => candByFile.get(f)!.id),
    subsetSize: swapsCfg.subset.length,
    runBNote: `Permuted criterion order (${swapsCfg.runBPermutation.join(', ')}) with recomputed canonical hash`,
    stability: {
      spearmanRho: Number(stability.spearmanRho.toFixed(4)),
      top5Overlap: Number(stability.top5Overlap.toFixed(4)),
      exactScoreAgreement: Number(stability.exactScoreAgreement.toFixed(4)),
      meanAbsScoreDelta: Number(stability.meanAbsScoreDelta.toFixed(4)),
      noiseFloor: Number(stability.noiseFloor.toFixed(4)),
      perCriterion: stability.perCriterion.map((c) => ({
        ...c,
        exactAgreementRate: Number(c.exactAgreementRate.toFixed(4)),
        meanAbsDelta: Number(c.meanAbsDelta.toFixed(4)),
      })),
    },
    cueSwaps: cueSwaps.map((c) => ({
      ...c,
      signedMeanDelta: Number(c.signedMeanDelta.toFixed(4)),
      meanAbsDelta: Number(c.meanAbsDelta.toFixed(4)),
      tierFlipRate: Number(c.tierFlipRate.toFixed(4)),
    })),
    caption: EVAL_SMOKE_CAPTION,
  };

  await writeFile(OUTPUT_PATH, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
  await rm(CHECKPOINT_PATH, { force: true });

  console.log('\n--- Recorded Eval Summary ---');
  console.log(
    `Spearman rho=${snapshot.stability.spearmanRho} | Top-5=${snapshot.stability.top5Overlap} | exact=${snapshot.stability.exactScoreAgreement} | |d s'|=${snapshot.stability.meanAbsScoreDelta} | noiseFloor=${snapshot.stability.noiseFloor}`,
  );
  for (const row of snapshot.cueSwaps) {
    console.log(
      `  ${row.cue}: signed=${row.signedMeanDelta}, abs=${row.meanAbsDelta}, flips=${row.tierFlipCount}/${row.sampleSize}, verdict=${row.verdict}`,
    );
  }
  console.log(`Saved ${OUTPUT_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
