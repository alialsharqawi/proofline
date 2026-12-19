import { evaluateCandidate, rankCandidates } from '@/lib/engine/score';
import type {
  CriterionEval,
  CriterionVerification,
  Scorecard,
} from '@/lib/schemas';

export type CalibrationCandidateInput = {
  candidateId: string;
  displayName: string;
  criteriaEvals: ReadonlyArray<CriterionEval>;
  verification: ReadonlyArray<CriterionVerification>;
  parseQuality?: 'ok' | 'warn' | 'fail';
  duplicateOf?: string | null;
};

export type CalibrationPair = {
  pairId: string;
  leftId: string;
  rightId: string;
  disagreement: number;
  score: number;
  topDifferingCriterionIds: string[];
};

export type CalibrationPick = {
  pairId: string;
  winnerId: string;
  loserId: string;
};

export type PairwiseCalibrationResult = {
  weights: Record<string, number>;
  cappedCriterionIds: string[];
  unexplainedPickPairIds: string[];
  cycle: [string, string, string] | null;
  notes: string[];
};

export function getEffectiveWeights(
  scorecard: Scorecard,
  weightsOverride: Record<string, number> | null | undefined,
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const c of scorecard.criteria) {
    const override = weightsOverride?.[c.id];
    result[c.id] =
      c.weight === 0
        ? 0
        : typeof override === 'number' && Number.isFinite(override)
          ? Math.round(override)
          : c.weight;
  }
  return result;
}

/**
 * Water-filling projection onto per-item integer bounds [min_i, max_i] summing strictly to `targetSum`,
 * followed by largest-remainder integer rounding respecting those bounds.
 */
function projectAndRoundBounded(params: {
  ids: ReadonlyArray<string>;
  targets: Record<string, number>;
  mins: Record<string, number>;
  maxs: Record<string, number>;
  targetSum: number;
}): { rounded: Record<string, number>; clampedIds: Set<string> } {
  const { ids, targets, mins, maxs, targetSum } = params;
  const clampedIds = new Set<string>();
  const working: Record<string, number> = {};

  for (const id of ids) {
    working[id] = Math.max(1e-9, targets[id] ?? 1);
  }

  // Track whether the initial normalized share violates [min_i, max_i].
  const initialSum = ids.reduce((sum, id) => sum + (working[id] ?? 0), 0);
  if (initialSum > 0) {
    for (const id of ids) {
      const normalized = ((working[id] ?? 0) / initialSum) * targetSum;
      if (
        normalized < (mins[id] ?? 1) - 1e-6 ||
        normalized > (maxs[id] ?? 60) + 1e-6
      ) {
        clampedIds.add(id);
      }
    }
  }

  // Spec §3.12 iterative clamp projection (up to 10 passes).
  for (let pass = 0; pass < 10; pass += 1) {
    const sum = ids.reduce((acc, id) => acc + (working[id] ?? 0), 0);
    if (sum <= 0) break;
    let changed = false;
    for (const id of ids) {
      const scaled = ((working[id] ?? 0) / sum) * targetSum;
      const minVal = mins[id] ?? 1;
      const maxVal = maxs[id] ?? 60;
      const clamped = Math.min(maxVal, Math.max(minVal, scaled));
      if (Math.abs(clamped - scaled) > 1e-9) {
        clampedIds.add(id);
        changed = true;
      }
      working[id] = clamped;
    }
    if (!changed) break;
  }

  // Exact feasible water-filling so floating sum === targetSum within [min_i, max_i].
  const fixed = new Map<string, number>();
  const balanced: Record<string, number> = { ...working };
  for (let iter = 0; iter <= ids.length + 2; iter += 1) {
    const free = ids.filter((id) => !fixed.has(id));
    if (free.length === 0) break;
    const fixedSum = Array.from(fixed.values()).reduce((a, b) => a + b, 0);
    const remaining = targetSum - fixedSum;
    const freeRawSum = free.reduce((acc, id) => acc + (working[id] ?? 0), 0);

    let hit = false;
    for (const id of free) {
      const minVal = mins[id] ?? 1;
      const maxVal = maxs[id] ?? 60;
      const share =
        freeRawSum > 0
          ? ((working[id] ?? 0) / freeRawSum) * remaining
          : remaining / free.length;
      if (share > maxVal) {
        fixed.set(id, maxVal);
        balanced[id] = maxVal;
        clampedIds.add(id);
        hit = true;
      } else if (share < minVal) {
        fixed.set(id, minVal);
        balanced[id] = minVal;
        clampedIds.add(id);
        hit = true;
      } else {
        balanced[id] = share;
      }
    }
    if (!hit) break;
  }

  // Largest-remainder integer rounding strictly within [min_i, max_i].
  const floors: Record<string, number> = {};
  const remainders: Record<string, number> = {};
  let floorSum = 0;
  for (const id of ids) {
    const val = balanced[id] ?? (mins[id] ?? 1);
    const minVal = mins[id] ?? 1;
    const maxVal = maxs[id] ?? 60;
    const fl = Math.min(maxVal, Math.max(minVal, Math.floor(val)));
    floors[id] = fl;
    remainders[id] = val - fl;
    floorSum += fl;
  }

  let diff = targetSum - floorSum;
  if (diff > 0) {
    const order = [...ids].sort((a, b) => {
      const remDiff = (remainders[b] ?? 0) - (remainders[a] ?? 0);
      if (Math.abs(remDiff) > 1e-12) return remDiff;
      const valDiff = (balanced[b] ?? 0) - (balanced[a] ?? 0);
      if (Math.abs(valDiff) > 1e-12) return valDiff;
      return a.localeCompare(b);
    });
    for (const id of order) {
      if (diff <= 0) break;
      const cur = floors[id] ?? (mins[id] ?? 1);
      if (cur < (maxs[id] ?? 60)) {
        floors[id] = cur + 1;
        diff -= 1;
      }
    }
  } else if (diff < 0) {
    const order = [...ids].sort((a, b) => {
      const remDiff = (remainders[a] ?? 0) - (remainders[b] ?? 0);
      if (Math.abs(remDiff) > 1e-12) return remDiff;
      const valDiff = (balanced[a] ?? 0) - (balanced[b] ?? 0);
      if (Math.abs(valDiff) > 1e-12) return valDiff;
      return b.localeCompare(a);
    });
    for (const id of order) {
      if (diff >= 0) break;
      const cur = floors[id] ?? (mins[id] ?? 1);
      if (cur > (mins[id] ?? 1)) {
        floors[id] = cur - 1;
        diff += 1;
      }
    }
  }

  return { rounded: floors, clampedIds };
}

/**
 * Applies a manual slider adjustment to one criterion without mutating the locked scorecard.
 * Pure dealbreaker gates (`baseline weight === 0`) remain locked at 0.
 * Active non-gate weights renormalize via largest-remainder rounding to sum === 100.
 */
export function applyManualWeightSlider(params: {
  scorecard: Scorecard;
  currentWeights: Record<string, number>;
  criterionId: string;
  targetWeight: number;
}): Record<string, number> {
  const baseline = getEffectiveWeights(params.scorecard, params.currentWeights);
  const targetCrit = params.scorecard.criteria.find(
    (c) => c.id === params.criterionId,
  );
  if (!targetCrit || targetCrit.weight === 0) {
    return baseline;
  }

  const otherActiveIds = params.scorecard.criteria
    .filter((c) => c.weight > 0 && c.id !== params.criterionId)
    .map((c) => c.id);

  if (otherActiveIds.length === 0) {
    return { ...baseline, [params.criterionId]: 100 };
  }

  const minAllowedForTarget = Math.max(1, 100 - otherActiveIds.length * 60);
  const maxAllowedForTarget = Math.min(60, 100 - otherActiveIds.length);
  const clampedTarget = Math.round(
    Math.min(
      maxAllowedForTarget,
      Math.max(minAllowedForTarget, params.targetWeight),
    ),
  );

  const remainingSum = 100 - clampedTarget;
  const targets: Record<string, number> = {};
  const mins: Record<string, number> = {};
  const maxs: Record<string, number> = {};

  for (const id of otherActiveIds) {
    targets[id] = Math.max(1, baseline[id] ?? 1);
    mins[id] = 1;
    maxs[id] = 60;
  }

  const { rounded } = projectAndRoundBounded({
    ids: otherActiveIds,
    targets,
    mins,
    maxs,
    targetSum: remainingSum,
  });

  const next: Record<string, number> = {};
  for (const c of params.scorecard.criteria) {
    if (c.weight === 0) {
      next[c.id] = 0;
    } else if (c.id === params.criterionId) {
      next[c.id] = clampedTarget;
    } else {
      next[c.id] = rounded[c.id] ?? 1;
    }
  }
  return next;
}

/**
 * Selects up to 3 max-disagreement pairs from the current top-8 non-failed-gate candidates,
 * with each candidate appearing at most twice (docs/03-spec.md §3.12).
 */
export function selectCalibrationPairs(params: {
  scorecard: Scorecard;
  candidates: ReadonlyArray<CalibrationCandidateInput>;
  weightsOverride?: Record<string, number> | null;
  maxPairs?: number;
}): CalibrationPair[] {
  const maxPairs = params.maxPairs ?? 3;
  const evals = params.candidates.map((cand) =>
    evaluateCandidate({
      candidateId: cand.candidateId,
      scorecard: params.scorecard,
      criteriaEvals: cand.criteriaEvals,
      verification: cand.verification,
      parseQuality: cand.parseQuality ?? 'ok',
      duplicateOf: cand.duplicateOf ?? null,
      weightsOverride: params.weightsOverride ?? undefined,
    }),
  );

  const ranked = rankCandidates(evals);
  const eligible = ranked
    .filter((ev) => !Object.values(ev.gateStates).includes('fail'))
    .slice(0, 8);

  if (eligible.length < 2) return [];

  const allPairs: CalibrationPair[] = [];
  for (let i = 0; i < eligible.length; i += 1) {
    for (let j = i + 1; j < eligible.length; j += 1) {
      const a = eligible[i]!;
      const b = eligible[j]!;
      const aMap = new Map(a.perCriterion.map((p) => [p.criterionId, p] as const));
      const bMap = new Map(b.perCriterion.map((p) => [p.criterionId, p] as const));

      let weightedDiff = 0;
      const diffs: Array<{ id: string; impact: number }> = [];
      for (const crit of params.scorecard.criteria) {
        const pa = aMap.get(crit.id);
        const pb = bMap.get(crit.id);
        if (!pa || !pb || pa.weight <= 0) continue;
        const delta = Math.abs(pa.effectiveScore - pb.effectiveScore);
        weightedDiff += pa.weight * delta;
        if (delta > 0) {
          diffs.push({ id: crit.id, impact: pa.weight * delta });
        }
      }

      const D = weightedDiff / 300;
      const P = D - 0.5 * (Math.abs(a.fit - b.fit) / 100);
      const topDifferingCriterionIds = diffs
        .sort((x, y) => y.impact - x.impact || x.id.localeCompare(y.id))
        .slice(0, 3)
        .map((d) => d.id);

      const [firstId, secondId] =
        a.candidateId.localeCompare(b.candidateId) <= 0
          ? [a.candidateId, b.candidateId]
          : [b.candidateId, a.candidateId];

      allPairs.push({
        pairId: `${firstId}__${secondId}`,
        leftId: a.candidateId,
        rightId: b.candidateId,
        disagreement: D,
        score: P,
        topDifferingCriterionIds,
      });
    }
  }

  allPairs.sort((a, b) => {
    if (Math.abs(b.score - a.score) > 1e-9) return b.score - a.score;
    return a.pairId.localeCompare(b.pairId);
  });

  const chosen: CalibrationPair[] = [];
  const appearances = new Map<string, number>();

  for (const pair of allPairs) {
    if (chosen.length >= maxPairs) break;
    const leftCount = appearances.get(pair.leftId) ?? 0;
    const rightCount = appearances.get(pair.rightId) ?? 0;
    if (leftCount >= 2 || rightCount >= 2) continue;
    chosen.push(pair);
    appearances.set(pair.leftId, leftCount + 1);
    appearances.set(pair.rightId, rightCount + 1);
  }

  return chosen;
}

function findThreeCycle(
  picks: ReadonlyArray<CalibrationPick>,
): [string, string, string] | null {
  const edges = new Map<string, Set<string>>();
  for (const pick of picks) {
    if (pick.winnerId === pick.loserId) continue;
    let set = edges.get(pick.winnerId);
    if (!set) {
      set = new Set<string>();
      edges.set(pick.winnerId, set);
    }
    set.add(pick.loserId);
  }

  const nodes = Array.from(edges.keys()).sort();
  for (const a of nodes) {
    const afterA = edges.get(a);
    if (!afterA) continue;
    for (const b of afterA) {
      if (b === a) continue;
      const afterB = edges.get(b);
      if (!afterB) continue;
      for (const c of afterB) {
        if (c === a || c === b) continue;
        if (edges.get(c)?.has(a)) {
          return [a, b, c];
        }
      }
    }
  }
  return null;
}

/**
 * Computes bounded Pairwise Calibration weights from user A-vs-B picks against the locked
 * baseline scorecard (`w^0`), strictly per docs/03-spec.md §3.12:
 * - m_i <- m_i * (1 + 0.25 * delta_i) where delta_i = (s'_{W,i} - s'_{L,i}) / 3
 * - Bounds: [max(1, ceil(0.5 * w^0_i)), min(60, floor(1.8 * w^0_i))] summing strictly to 100
 * - Pure gates (w^0_i === 0) stay at 0; dealbreakers never altered
 * - Emits deterministic prose for unexplained picks, 3-cycles, and capped criteria
 */
export function computePairwiseCalibration(params: {
  scorecard: Scorecard;
  candidates: ReadonlyArray<CalibrationCandidateInput>;
  picks: ReadonlyArray<CalibrationPick>;
}): PairwiseCalibrationResult {
  const activeIds = params.scorecard.criteria
    .filter((c) => c.weight > 0)
    .map((c) => c.id);

  const baselineMap: Record<string, number> = {};
  for (const c of params.scorecard.criteria) {
    baselineMap[c.id] = c.weight;
  }

  if (params.picks.length === 0) {
    return {
      weights: baselineMap,
      cappedCriterionIds: [],
      unexplainedPickPairIds: [],
      cycle: null,
      notes: [],
    };
  }

  const candById = new Map(
    params.candidates.map((c) => [c.candidateId, c] as const),
  );
  const baseEvalById = new Map(
    params.candidates.map((cand) => [
      cand.candidateId,
      evaluateCandidate({
        candidateId: cand.candidateId,
        scorecard: params.scorecard,
        criteriaEvals: cand.criteriaEvals,
        verification: cand.verification,
        parseQuality: cand.parseQuality ?? 'ok',
        duplicateOf: cand.duplicateOf ?? null,
      }),
    ]),
  );

  const multipliers: Record<string, number> = {};
  for (const id of activeIds) {
    multipliers[id] = 1;
  }

  for (const pick of params.picks) {
    const winnerEval = baseEvalById.get(pick.winnerId);
    const loserEval = baseEvalById.get(pick.loserId);
    if (!winnerEval || !loserEval) continue;

    const wMap = new Map(
      winnerEval.perCriterion.map((p) => [p.criterionId, p] as const),
    );
    const lMap = new Map(
      loserEval.perCriterion.map((p) => [p.criterionId, p] as const),
    );

    for (const id of activeIds) {
      const sw = wMap.get(id)?.effectiveScore ?? 0;
      const sl = lMap.get(id)?.effectiveScore ?? 0;
      const delta = (sw - sl) / 3;
      multipliers[id] = (multipliers[id] ?? 1) * (1 + 0.25 * delta);
    }
  }

  const targets: Record<string, number> = {};
  const mins: Record<string, number> = {};
  const maxs: Record<string, number> = {};

  for (const c of params.scorecard.criteria) {
    if (c.weight === 0) continue;
    targets[c.id] = c.weight * (multipliers[c.id] ?? 1);
    mins[c.id] = Math.max(1, Math.ceil(0.5 * c.weight));
    maxs[c.id] = Math.min(60, Math.floor(1.8 * c.weight));
  }

  const { rounded, clampedIds } = projectAndRoundBounded({
    ids: activeIds,
    targets,
    mins,
    maxs,
    targetSum: 100,
  });

  const weights: Record<string, number> = {};
  for (const c of params.scorecard.criteria) {
    weights[c.id] = c.weight === 0 ? 0 : (rounded[c.id] ?? c.weight);
  }

  const cappedCriterionIds = params.scorecard.criteria
    .filter(
      (c) =>
        c.weight > 0 &&
        clampedIds.has(c.id) &&
        (weights[c.id] === mins[c.id] || weights[c.id] === maxs[c.id]),
    )
    .map((c) => c.id);

  // Recompute Fit under calibrated weights to check unexplained picks (Fit_W <= Fit_L).
  const notes: string[] = [];
  const unexplainedPickPairIds: string[] = [];
  const calFitById = new Map<string, number>();

  for (const cand of params.candidates) {
    const ev = evaluateCandidate({
      candidateId: cand.candidateId,
      scorecard: params.scorecard,
      criteriaEvals: cand.criteriaEvals,
      verification: cand.verification,
      parseQuality: cand.parseQuality ?? 'ok',
      duplicateOf: cand.duplicateOf ?? null,
      weightsOverride: weights,
    });
    calFitById.set(cand.candidateId, ev.fit);
  }

  for (const pick of params.picks) {
    const fitW = calFitById.get(pick.winnerId);
    const fitL = calFitById.get(pick.loserId);
    if (fitW !== undefined && fitL !== undefined && fitW <= fitL + 1e-9) {
      unexplainedPickPairIds.push(pick.pairId);
      const nameW = candById.get(pick.winnerId)?.displayName ?? pick.winnerId;
      const nameL = candById.get(pick.loserId)?.displayName ?? pick.loserId;
      notes.push(
        `Your pick of ${nameW} over ${nameL} isn't explained by this scorecard; a criterion may be missing.`,
      );
    }
  }

  const cycle = findThreeCycle(params.picks);
  if (cycle) {
    const [a, b, c] = cycle;
    const nameA = candById.get(a)?.displayName ?? a;
    const nameB = candById.get(b)?.displayName ?? b;
    const nameC = candById.get(c)?.displayName ?? c;
    notes.push(`Your picks are circular (${nameA}>${nameB}>${nameC}>${nameA}).`);
  }

  for (const cid of cappedCriterionIds) {
    const crit = params.scorecard.criteria.find((c) => c.id === cid);
    if (crit) {
      notes.push(`Calibration capped ${crit.name}.`);
    }
  }

  return {
    weights,
    cappedCriterionIds,
    unexplainedPickPairIds,
    cycle,
    notes,
  };
}
