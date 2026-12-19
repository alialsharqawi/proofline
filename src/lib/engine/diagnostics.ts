import { evaluateCandidate } from '@/lib/engine/score';
import type {
  CriterionEval,
  CriterionVerification,
  PoolDiagnostics,
  PoolDiagnosticsTopLeak,
  Scorecard,
  Seniority,
} from '@/lib/schemas';

export type DiagnosticsCandidateInput = {
  candidateId: string;
  status: string;
  duplicateOfId?: string | null;
  parseQuality?: 'ok' | 'warn' | 'fail';
  scoredAgainstHash?: string | null;
  scoreData: {
    llm: {
      candidate: {
        yearsExperience: number | null;
        roleFamily: string;
      };
      criteria: ReadonlyArray<CriterionEval>;
    };
    verification: ReadonlyArray<CriterionVerification>;
  } | null;
};

export const SENIORITY_YEAR_BANDS: Record<Seniority, [number, number]> = {
  junior: [0, 2],
  mid: [2, 6],
  senior: [5, 12],
  staff_plus: [8, Number.POSITIVE_INFINITY],
};

function normalizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

const LEAK_KIND_PRIORITY: Record<PoolDiagnosticsTopLeak['kind'], number> = {
  dealbreaker: 0,
  must_gap: 1,
  role_mismatch: 2,
  seniority_mismatch: 3,
};

/**
 * Computes deterministic pool-level diagnostics over active scored candidates
 * (`status === 'scored'`, non-duplicate, `parseQuality !== 'fail'`, matching `scorecard.hash`)
 * strictly per docs/03-spec.md §3.13.
 */
export function computePoolDiagnostics(params: {
  scorecard: Scorecard;
  candidates: ReadonlyArray<DiagnosticsCandidateInput>;
  weightsOverride?: Record<string, number> | null;
}): PoolDiagnostics {
  const { scorecard, candidates, weightsOverride } = params;

  let excludedDuplicates = 0;
  let excludedParseFailures = 0;
  const active: DiagnosticsCandidateInput[] = [];

  for (const cand of candidates) {
    if (cand.status === 'duplicate' || Boolean(cand.duplicateOfId)) {
      excludedDuplicates += 1;
      continue;
    }
    if (cand.status === 'parse_failed' || cand.parseQuality === 'fail') {
      excludedParseFailures += 1;
      continue;
    }
    if (cand.status !== 'scored' || cand.scoreData === null) {
      continue;
    }
    if (
      cand.scoredAgainstHash !== null &&
      cand.scoredAgainstHash !== undefined &&
      cand.scoredAgainstHash !== scorecard.hash
    ) {
      continue;
    }
    active.push(cand);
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

  const dbFailCounts = new Map<string, number>();
  const dbUnknownCounts = new Map<string, number>();
  const mustGapCounts = new Map<string, number>();

  for (const db of dealbreakers) {
    dbFailCounts.set(db.id, 0);
    dbUnknownCounts.set(db.id, 0);
  }
  for (const m of nonGateMusts) {
    mustGapCounts.set(m.id, 0);
  }

  const targetFamily = normalizeSlug(scorecard.roleFamily);
  const [bandMin, bandMax] = SENIORITY_YEAR_BANDS[scorecard.seniority];
  let roleMismatchCount = 0;
  let seniorityMismatchCount = 0;
  let seniorityUnknownCount = 0;

  for (const cand of active) {
    const scoreData = cand.scoreData!;
    const evalResult = evaluateCandidate({
      candidateId: cand.candidateId,
      scorecard,
      criteriaEvals: scoreData.llm.criteria,
      verification: scoreData.verification,
      parseQuality: cand.parseQuality ?? 'ok',
      duplicateOf: cand.duplicateOfId ?? null,
      weightsOverride: weightsOverride ?? undefined,
    });

    if (evalResult.excluded || !evalResult.tier) {
      continue;
    }

    tierMix[evalResult.tier] += 1;

    for (const db of dealbreakers) {
      const gate = evalResult.gateStates[db.id];
      if (gate === 'fail') {
        dbFailCounts.set(db.id, (dbFailCounts.get(db.id) ?? 0) + 1);
      } else if (gate === 'unknown') {
        dbUnknownCounts.set(db.id, (dbUnknownCounts.get(db.id) ?? 0) + 1);
      }
    }

    const breakdownById = new Map(
      evalResult.perCriterion.map((p) => [p.criterionId, p] as const),
    );
    for (const m of nonGateMusts) {
      const bd = breakdownById.get(m.id);
      if ((bd?.effectiveScore ?? 0) <= 1) {
        mustGapCounts.set(m.id, (mustGapCounts.get(m.id) ?? 0) + 1);
      }
    }

    if (normalizeSlug(scoreData.llm.candidate.roleFamily) !== targetFamily) {
      roleMismatchCount += 1;
    }

    const yrs = scoreData.llm.candidate.yearsExperience;
    if (yrs === null || !Number.isFinite(yrs)) {
      seniorityUnknownCount += 1;
    } else if (yrs < bandMin || yrs > bandMax) {
      seniorityMismatchCount += 1;
    }
  }

  const ratio = (count: number) => (N === 0 ? 0 : count / N);

  const signalRatio = ratio(tierMix.strong_yes + tierMix.worth_a_call);
  const roleMismatchRate = ratio(roleMismatchCount);
  const seniorityMismatchRate = ratio(seniorityMismatchCount);

  const metrics: Record<string, number> = {
    signalRatio,
    roleMismatchRate,
    seniorityMismatchRate,
  };

  const leakCandidates: PoolDiagnosticsTopLeak[] = [];

  const dealbreakerRates = dealbreakers.map((db) => {
    const failCount = dbFailCounts.get(db.id) ?? 0;
    const unknownCount = dbUnknownCounts.get(db.id) ?? 0;
    const failRate = ratio(failCount);
    const unknownRate = ratio(unknownCount);
    const leakScore = failRate + 0.5 * unknownRate;

    metrics[`failRate_${db.id}`] = failRate;
    metrics[`unknownRate_${db.id}`] = unknownRate;

    const useFailKey = failRate >= 0.5 * unknownRate;
    leakCandidates.push({
      diagnosticKey: useFailKey ? `failRate_${db.id}` : `unknownRate_${db.id}`,
      label: useFailKey
        ? `${db.name} (gate fail)`
        : `${db.name} (gate unknown)`,
      score: leakScore,
      rate: useFailKey ? failRate : unknownRate,
      kind: 'dealbreaker',
    });

    return {
      criterionId: db.id,
      name: db.name,
      failCount,
      unknownCount,
      failRate,
      unknownRate,
      leakScore,
    };
  });

  const mustGaps = nonGateMusts.map((m) => {
    const gapCount = mustGapCounts.get(m.id) ?? 0;
    const gapRate = ratio(gapCount);
    metrics[`gapRate_${m.id}`] = gapRate;

    leakCandidates.push({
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

  leakCandidates.push(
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

  let topLeak: PoolDiagnosticsTopLeak | null = null;
  if (N > 0) {
    leakCandidates.sort((a, b) => {
      if (Math.abs(b.score - a.score) > 1e-9) return b.score - a.score;
      const kindDiff = LEAK_KIND_PRIORITY[a.kind] - LEAK_KIND_PRIORITY[b.kind];
      if (kindDiff !== 0) return kindDiff;
      return a.diagnosticKey.localeCompare(b.diagnosticKey);
    });
    const best = leakCandidates[0];
    if (best && best.score > 0) {
      topLeak = best;
    }
  }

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
