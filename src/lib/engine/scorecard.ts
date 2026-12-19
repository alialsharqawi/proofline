import {
  IntakeSchema,
  ScorecardSchema,
  type Criterion,
  type ImpactNode,
  type Intake,
  type IntakeLLMOutput,
  type Scorecard,
  type ScorecardLLMOutput,
} from '@/lib/schemas';
import { canonicalJson, sha256Hex } from '@/lib/engine/sha256';

const MIN_WEIGHT_NON_GATE = 1;
const MAX_WEIGHT = 60;
const TARGET_WEIGHT_SUM = 100;
const MAX_DEALBREAKERS = 3;

function clip(value: string, maxLen: number, fallback = ''): string {
  const cleaned = value.replace(/\s+/g, ' ').trim();
  if (cleaned.length === 0) return fallback;
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

function normalizeId(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  return cleaned.length > 0 ? cleaned : fallback;
}

function normalizeRoleFamily(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return slug.length > 0 ? slug : 'general';
}

/**
 * Enforces IntakeSchema bounds and invariants after LLM structured output.
 */
export function normalizeIntake(raw: IntakeLLMOutput): Intake {
  const conflicts = raw.conflicts
    .filter((c) => c.jdSays.trim().length > 0 || c.realitySays.trim().length > 0)
    .slice(0, 6)
    .map((c) => ({
      jdSays: clip(c.jdSays, 200, 'Not specified in JD'),
      realitySays: clip(c.realitySays, 200, 'Not specified in HM notes'),
      severity: c.severity,
      suggestedResolution: clip(
        c.suggestedResolution,
        200,
        'Align with hiring manager before publishing.',
      ),
    }));

  const vagueClaims = raw.vagueClaims
    .filter((v) => v.phrase.trim().length > 0)
    .slice(0, 6)
    .map((v) => ({
      phrase: clip(v.phrase, 80, 'Unspecified phrase'),
      whyVague: clip(v.whyVague, 160, 'Cannot be verified objectively from a resume.'),
      sharperRewrite: clip(
        v.sharperRewrite,
        160,
        'Specify concrete shipped deliverables and scope.',
      ),
    }));

  const unicornReasons = raw.unicornAlert.reasons
    .map((r) => clip(r, 160))
    .filter((r) => r.length > 0)
    .slice(0, 4);

  const unicornTriggered = raw.unicornAlert.triggered && unicornReasons.length > 0;
  const unicornRelax = unicornTriggered
    ? raw.unicornAlert.relaxSuggestion &&
      raw.unicornAlert.relaxSuggestion.trim().length > 0
      ? clip(raw.unicornAlert.relaxSuggestion, 200)
      : 'Prioritize core production deliverables and move secondary skills to nice-to-have.'
    : null;

  const usedIds = new Set<string>();
  const normalizedQuestions = raw.framingQuestions.slice(0, 3).map((q, index) => {
    let id = normalizeId(q.id, `Q${index + 1}`);
    while (usedIds.has(id)) {
      id = `Q${index + 1}_${usedIds.size + 1}`;
    }
    usedIds.add(id);

    const uniqueOptions: string[] = [];
    for (const opt of q.options) {
      const clipped = clip(opt, 80);
      if (clipped.length > 0 && !uniqueOptions.includes(clipped)) {
        uniqueOptions.push(clipped);
      }
      if (uniqueOptions.length === 4) break;
    }
    while (uniqueOptions.length < 2) {
      uniqueOptions.push(
        uniqueOptions.length === 0 ? 'Prioritize core impact' : 'Keep flexible',
      );
    }

    const clippedRec = clip(q.recommendedOption, 80);
    const matchedRec =
      uniqueOptions.find(
        (opt) => opt.toLowerCase() === clippedRec.toLowerCase(),
      ) ?? uniqueOptions[0];

    return {
      id,
      question: clip(q.question, 160, 'Which hiring trade-off matters most?'),
      whyItMatters: clip(
        q.whyItMatters,
        160,
        'Clarifies criterion weights before screening begins.',
      ),
      options: uniqueOptions,
      recommendedOption: matchedRec,
    };
  });

  if (normalizedQuestions.length < 3) {
    throw new Error(
      `Intake requires 3 framing questions, received ${normalizedQuestions.length}.`,
    );
  }

  return IntakeSchema.parse({
    roleTitle: clip(raw.roleTitle, 80, 'Untitled Role'),
    roleFamily: normalizeRoleFamily(raw.roleFamily),
    seniority: raw.seniority,
    conflicts,
    vagueClaims,
    unicornAlert: {
      triggered: unicornTriggered,
      reasons: unicornTriggered ? unicornReasons : [],
      relaxSuggestion: unicornRelax,
    },
    framingQuestions: normalizedQuestions,
  });
}

/**
 * Deterministic clamped largest-remainder renormalization to sum === 100.
 * Pure dealbreaker gates (dealbreaker && rawWeight <= 0) stay at weight 0
 * unless fewer than 2 active weighted criteria exist (since max weight is 60).
 */
export function normalizeWeights(
  items: ReadonlyArray<{ dealbreaker: boolean; weight: number }>,
): number[] {
  const count = items.length;
  if (count === 0) return [];

  const result = new Array<number>(count).fill(0);
  const activeIndices: number[] = [];
  const rawTargets = new Map<number, number>();

  for (let i = 0; i < count; i += 1) {
    const item = items[i];
    const numeric = Number.isFinite(item.weight) ? item.weight : 0;
    if (item.dealbreaker && numeric <= 0) {
      result[i] = 0;
      continue;
    }
    activeIndices.push(i);
    rawTargets.set(i, Math.max(MIN_WEIGHT_NON_GATE, numeric));
  }

  // Ensure enough active weighted criteria exist so max weight (60) can reach 100.
  if (activeIndices.length < 2) {
    for (let i = 0; i < count && activeIndices.length < 2; i += 1) {
      if (!activeIndices.includes(i)) {
        activeIndices.push(i);
        rawTargets.set(i, MIN_WEIGHT_NON_GATE);
      }
    }
  }

  // Water-filling projection onto [1, 60] with sum === 100 in floating-point space.
  const fixed = new Map<number, number>();
  const scaled = new Map<number, number>();

  for (let iter = 0; iter <= activeIndices.length + 2; iter += 1) {
    const free = activeIndices.filter((idx) => !fixed.has(idx));
    const fixedSum = Array.from(fixed.values()).reduce((a, b) => a + b, 0);
    const remainingSum = TARGET_WEIGHT_SUM - fixedSum;

    if (free.length === 0) break;

    const freeRawSum = free.reduce(
      (sum, idx) => sum + (rawTargets.get(idx) ?? MIN_WEIGHT_NON_GATE),
      0,
    );

    let hitBound = false;
    for (const idx of free) {
      const share =
        freeRawSum > 0
          ? ((rawTargets.get(idx) ?? MIN_WEIGHT_NON_GATE) / freeRawSum) *
            remainingSum
          : remainingSum / free.length;
      if (share > MAX_WEIGHT) {
        fixed.set(idx, MAX_WEIGHT);
        scaled.set(idx, MAX_WEIGHT);
        hitBound = true;
      } else if (share < MIN_WEIGHT_NON_GATE) {
        fixed.set(idx, MIN_WEIGHT_NON_GATE);
        scaled.set(idx, MIN_WEIGHT_NON_GATE);
        hitBound = true;
      } else {
        scaled.set(idx, share);
      }
    }

    if (!hitBound) break;
  }

  // Largest-remainder integer rounding respecting [1, 60].
  const floors = new Map<number, number>();
  const remainders = new Map<number, number>();
  let floorSum = 0;

  for (const idx of activeIndices) {
    const val = scaled.get(idx) ?? MIN_WEIGHT_NON_GATE;
    const fl = Math.min(MAX_WEIGHT, Math.max(MIN_WEIGHT_NON_GATE, Math.floor(val)));
    floors.set(idx, fl);
    remainders.set(idx, val - fl);
    floorSum += fl;
  }

  let diff = TARGET_WEIGHT_SUM - floorSum;
  if (diff > 0) {
    const order = [...activeIndices].sort((a, b) => {
      const remDiff = (remainders.get(b) ?? 0) - (remainders.get(a) ?? 0);
      if (Math.abs(remDiff) > 1e-12) return remDiff;
      const valDiff = (scaled.get(b) ?? 0) - (scaled.get(a) ?? 0);
      if (Math.abs(valDiff) > 1e-12) return valDiff;
      return a - b;
    });
    for (const idx of order) {
      if (diff <= 0) break;
      const cur = floors.get(idx) ?? MIN_WEIGHT_NON_GATE;
      if (cur < MAX_WEIGHT) {
        floors.set(idx, cur + 1);
        diff -= 1;
      }
    }
  } else if (diff < 0) {
    const order = [...activeIndices].sort((a, b) => {
      const remDiff = (remainders.get(a) ?? 0) - (remainders.get(b) ?? 0);
      if (Math.abs(remDiff) > 1e-12) return remDiff;
      const valDiff = (scaled.get(a) ?? 0) - (scaled.get(b) ?? 0);
      if (Math.abs(valDiff) > 1e-12) return valDiff;
      return b - a;
    });
    for (const idx of order) {
      if (diff >= 0) break;
      const cur = floors.get(idx) ?? MIN_WEIGHT_NON_GATE;
      if (cur > MIN_WEIGHT_NON_GATE) {
        floors.set(idx, cur - 1);
        diff += 1;
      }
    }
  }

  for (const idx of activeIndices) {
    result[idx] = floors.get(idx) ?? MIN_WEIGHT_NON_GATE;
  }

  return result;
}

/**
 * Computes deterministic SHA-256 hash of criteria + weights, invariant to object key order.
 */
export function computeScorecardHash(
  criteria: ReadonlyArray<Criterion>,
): string {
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
  return sha256Hex(canonicalJson(canonicalPayload));
}

export function deriveTopPriorities(
  criteria: ReadonlyArray<Criterion>,
): string[] {
  return [...criteria]
    .sort((a, b) => {
      if (b.weight !== a.weight) return b.weight - a.weight;
      if (a.priority !== b.priority) return a.priority === 'must' ? -1 : 1;
      return a.id.localeCompare(b.id);
    })
    .slice(0, 3)
    .map((c) => c.id);
}

export type NormalizeScorecardOptions = {
  lockedAt?: string | null;
};

/**
 * Normalizes raw LLM or edited scorecard input into a strict, schema-valid Scorecard:
 * - Re-ids criteria C1..Cn (4..8)
 * - Caps dealbreakers at ≤ 3 and forces dealbreaker ⇒ must
 * - Clamps gateMin to 1..3 and weights to 0..60 (0 only for pure dealbreaker gates)
 * - Renormalizes weights to sum === 100 via largest remainder
 * - Derives topPriorities (3 highest-weight criterion IDs)
 * - Remaps & drops dangling impactNode criterion links (4..5 nodes, 1..3 links each)
 * - Computes canonical SHA-256 hash over criteria + weights
 */
export function normalizeScorecard(
  raw: ScorecardLLMOutput | Scorecard,
  options: NormalizeScorecardOptions = {},
): Scorecard {
  const rawCriteria = raw.criteria.slice(0, 8);
  if (rawCriteria.length < 4) {
    throw new Error(
      `Scorecard requires between 4 and 8 criteria, received ${rawCriteria.length}.`,
    );
  }

  const idMap = new Map<string, string>();
  let dealbreakerCount = 0;

  const prelimCriteria = rawCriteria.map((c, idx) => {
    const newId = `C${idx + 1}`;
    const trimmedOldId = c.id.trim();
    if (trimmedOldId.length > 0 && !idMap.has(trimmedOldId)) {
      idMap.set(trimmedOldId, newId);
    }
    idMap.set(newId, newId);

    const isDealbreaker = Boolean(c.dealbreaker) && dealbreakerCount < MAX_DEALBREAKERS;
    if (isDealbreaker) {
      dealbreakerCount += 1;
    }

    const rawGateMin = Number.isFinite(c.gateMin) ? Math.round(c.gateMin) : 2;
    const gateMin = Math.min(3, Math.max(1, rawGateMin));

    return {
      id: newId,
      name: clip(c.name, 60, `Criterion ${idx + 1}`),
      description: clip(c.description, 240, 'Observable delivery expected for this role.'),
      priority: isDealbreaker ? ('must' as const) : c.priority,
      dealbreaker: isDealbreaker,
      gateMin,
      rawWeight: Number.isFinite(c.weight) ? c.weight : 0,
      anchors: {
        a0: clip(c.anchors.a0, 160, 'No relevant evidence or directly contradicted.'),
        a1: clip(c.anchors.a1, 160, 'Surface mention or buzzword without delivery scope.'),
        a2: clip(c.anchors.a2, 160, 'Hands-on production delivery with clear context.'),
        a3: clip(c.anchors.a3, 160, 'End-to-end ownership with concrete scope or metrics.'),
      },
      source: c.source,
    };
  });

  const normalizedWeights = normalizeWeights(
    prelimCriteria.map((c) => ({
      dealbreaker: c.dealbreaker,
      weight: c.rawWeight,
    })),
  );

  const criteria: Criterion[] = prelimCriteria.map((c, idx) => ({
    id: c.id,
    name: c.name,
    description: c.description,
    priority: c.priority,
    dealbreaker: c.dealbreaker,
    gateMin: c.gateMin,
    weight: normalizedWeights[idx],
    anchors: c.anchors,
    source: c.source,
  }));

  const validCriterionIds = new Set(criteria.map((c) => c.id));
  const topPriorities = deriveTopPriorities(criteria);

  // Remap impact nodes and drop any dangling criterion links.
  const remappedNodes = raw.impactNodes.slice(0, 5).map((node, idx) => {
    const validLinks: string[] = [];
    for (const rawCid of node.criterionIds) {
      const mapped = idMap.get(rawCid.trim());
      if (mapped && validCriterionIds.has(mapped) && !validLinks.includes(mapped)) {
        validLinks.push(mapped);
      }
      if (validLinks.length === 3) break;
    }
    return {
      label: clip(node.label, 40, `Workflow ${idx + 1}`),
      workflow: clip(
        node.workflow,
        140,
        'Core team workflow supported by this role.',
      ),
      criterionIds: validLinks,
    };
  });

  // Drop empty-link nodes when we still keep >= 4 nodes; otherwise attach top priority.
  const nonEmptyNodes = remappedNodes.filter((n) => n.criterionIds.length > 0);
  const candidateNodes =
    nonEmptyNodes.length >= 4
      ? nonEmptyNodes.slice(0, 5)
      : remappedNodes.map((n, idx) => ({
          ...n,
          criterionIds:
            n.criterionIds.length > 0
              ? n.criterionIds
              : [topPriorities[idx % topPriorities.length] ?? criteria[0].id],
        }));

  // Ensure minimum of 4 impact nodes per ScorecardSchema.
  while (candidateNodes.length < 4) {
    const c = criteria[candidateNodes.length % criteria.length];
    candidateNodes.push({
      label: clip(c.name, 40, `Workflow ${candidateNodes.length + 1}`),
      workflow: clip(c.description, 140, 'Role-derived workflow.'),
      criterionIds: [c.id],
    });
  }

  const impactNodes: ImpactNode[] = candidateNodes.slice(0, 5).map((n, idx) => ({
    id: `N${idx + 1}`,
    label: n.label,
    workflow: n.workflow,
    criterionIds: n.criterionIds,
  }));

  const lockedAt =
    options.lockedAt !== undefined
      ? options.lockedAt
      : 'lockedAt' in raw
        ? raw.lockedAt
        : null;

  const hash = computeScorecardHash(criteria);

  return ScorecardSchema.parse({
    version: 1,
    roleTitle: clip(raw.roleTitle, 80, 'Untitled Role'),
    roleFamily: normalizeRoleFamily(raw.roleFamily),
    seniority: raw.seniority,
    summary: clip(
      raw.summary,
      300,
      'Anchored hiring scorecard derived from the job description and hiring manager notes.',
    ),
    criteria,
    topPriorities,
    impactNodes,
    lockedAt,
    hash,
  });
}
