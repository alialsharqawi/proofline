import type {
  ArtifactVerdict,
  CriterionEval,
  CriterionVerification,
  LinkVerdict,
} from '@/lib/schemas';
import { deriveEvidenceStrength } from './score';

const ARTIFACT_PRIORITY: Record<ArtifactVerdict, number> = {
  none: 0,
  claim_only: 1,
  verified_in_artifact: 2,
  contradiction: 3,
};

function toArtifactVerdict(verdict: LinkVerdict['verdict']): ArtifactVerdict | null {
  if (
    verdict === 'contradiction' ||
    verdict === 'verified_in_artifact' ||
    verdict === 'claim_only'
  ) {
    return verdict;
  }
  // `profile_only`, `reachable`, `unverified_reachable`, `unreachable`, and `blocked`
  // never verify or contradict a criterion per docs/03-spec.md §5.2–5.3.
  return null;
}

/**
 * Feeds link verification verdicts back into matching criteria ONLY (via `verdict.criterionIds`),
 * per docs/03-spec.md §3.3–3.6:
 * - Precedence when multiple links map to one criterion: contradiction > verified_in_artifact > claim_only.
 * - Non-artifact verdicts (`profile_only`, `reachable`, `unverified_reachable`, `unreachable`, `blocked`) are ignored.
 * - Re-derives `strength` via `deriveEvidenceStrength()` so `verified_in_artifact` promotes to `artifact_verified`.
 */
export function applyLinkVerdicts(
  verification: ReadonlyArray<CriterionVerification>,
  verdicts: ReadonlyArray<LinkVerdict>,
  criteriaEvals: ReadonlyArray<CriterionEval>,
): CriterionVerification[] {
  const bestByCriterion = new Map<string, ArtifactVerdict>();

  for (const linkVerdict of verdicts) {
    const mapped = toArtifactVerdict(linkVerdict.verdict);
    if (!mapped) continue;

    for (const criterionId of linkVerdict.criterionIds) {
      const current = bestByCriterion.get(criterionId) ?? 'none';
      if (ARTIFACT_PRIORITY[mapped] > ARTIFACT_PRIORITY[current]) {
        bestByCriterion.set(criterionId, mapped);
      }
    }
  }

  if (bestByCriterion.size === 0) {
    return verification.map((v) => ({ ...v }));
  }

  const evalById = new Map(criteriaEvals.map((e) => [e.criterionId, e] as const));

  return verification.map((verif) => {
    const artifact = bestByCriterion.get(verif.criterionId);
    if (!artifact) {
      return { ...verif };
    }

    const evalItem = evalById.get(verif.criterionId);
    const nextStrength = deriveEvidenceStrength(
      evalItem?.evidenceStrength ?? 'none',
      evalItem?.quote ?? '',
      artifact,
    );

    return {
      ...verif,
      artifact,
      strength: nextStrength,
    };
  });
}
