'use client';

import { ChevronDown, ChevronUp, Eye } from 'lucide-react';
import { ProofChips } from '@/components/review/proof-chips';
import { Button } from '@/components/ui/button';
import { formatProofChips } from '@/lib/engine/evidence';
import { formatDisplayName } from '@/lib/engine/intake-display';
import type { Scorecard } from '@/lib/schemas';
import type { CandidateRecord } from '@/store/use-proofline-store';

export type ProofLensEntry = {
  record: CandidateRecord;
  rank: number;
  quote: string;
  chips: ReturnType<typeof formatProofChips>;
};

export function pickProofLensEntries(params: {
  candidates: ReadonlyArray<CandidateRecord>;
  rankById: Map<string, number>;
  criterionId: string;
}): ProofLensEntry[] {
  const scored = params.candidates.filter(
    (c) => c.status === 'scored' && c.scoreData !== null,
  );
  if (scored.length === 0) return [];

  const toEntry = (record: CandidateRecord): ProofLensEntry => {
    const ev = record.scoreData!.llm.criteria.find(
      (item) => item.criterionId === params.criterionId,
    );
    const verif = record.scoreData!.verification.find(
      (item) => item.criterionId === params.criterionId,
    );
    return {
      record,
      rank: params.rankById.get(record.id) ?? 0,
      quote: ev?.quote.trim() || 'No direct quote extracted for this criterion.',
      chips: formatProofChips(
        verif ?? {
          quoteState: 'none',
          entailment: 'no_evidence',
          artifact: 'none',
        },
      ),
    };
  };

  // Pin the 3 "Built AI automations" demo candidates (verified ✓, claim only, contradiction ✗) when present.
  const nadia = scored.find((c) => c.filename.startsWith('01-nadia-haddad'));
  const jordan = scored.find((c) => c.filename.startsWith('06-jordan-blake'));
  const marcus = scored.find((c) => c.filename.startsWith('04-marcus-vance'));

  if (nadia && jordan && marcus) {
    return [toEntry(nadia), toEntry(jordan), toEntry(marcus)];
  }

  // Fallback for custom uploads: pick up to 3 candidates showcasing distinct artifact/proof states.
  const byArtifact = {
    verified_in_artifact: scored.find(
      (c) =>
        c.scoreData!.verification.find(
          (v) => v.criterionId === params.criterionId,
        )?.artifact === 'verified_in_artifact',
    ),
    claim_only: scored.find(
      (c) =>
        c.scoreData!.verification.find(
          (v) => v.criterionId === params.criterionId,
        )?.artifact === 'claim_only',
    ),
    contradiction: scored.find(
      (c) =>
        c.scoreData!.verification.find(
          (v) => v.criterionId === params.criterionId,
        )?.artifact === 'contradiction',
    ),
  };

  const picked: CandidateRecord[] = [];
  for (const cand of Object.values(byArtifact)) {
    if (cand && !picked.some((p) => p.id === cand.id)) {
      picked.push(cand);
    }
  }

  const orderedByRank = [...scored].sort(
    (a, b) =>
      (params.rankById.get(a.id) ?? 999) - (params.rankById.get(b.id) ?? 999),
  );
  for (const cand of orderedByRank) {
    if (picked.length >= 3) break;
    if (!picked.some((p) => p.id === cand.id)) {
      picked.push(cand);
    }
  }

  return picked.slice(0, 3).map(toEntry);
}

type ProofLensProps = {
  scorecard: Scorecard;
  effectiveWeights: Record<string, number>;
  entries: ReadonlyArray<ProofLensEntry>;
  selectedCandidateId: string | null;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onSelectCandidate: (candidateId: string) => void;
};

export function ProofLens({
  scorecard,
  effectiveWeights,
  entries,
  selectedCandidateId,
  collapsed,
  onToggleCollapsed,
  onSelectCandidate,
}: ProofLensProps) {
  if (entries.length === 0) return null;

  const topCriterion = [...scorecard.criteria]
    .filter((c) => c.weight > 0)
    .sort(
      (a, b) =>
        (effectiveWeights[b.id] ?? b.weight) -
          (effectiveWeights[a.id] ?? a.weight) || a.id.localeCompare(b.id),
    )[0] ?? scorecard.criteria[0];

  const topWeight = effectiveWeights[topCriterion.id] ?? topCriterion.weight;

  return (
    <section
      data-testid="proof-lens"
      className="rounded-2xl border border-border/80 bg-card shadow-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Eye className="size-4 shrink-0 text-primary" />
          <h2 className="text-sm font-semibold tracking-[-0.015em] text-foreground">
            Proof Lens
          </h2>
          <span className="text-xs text-muted-foreground">
            Same criterion, different proof.
          </span>
          <span className="max-w-full rounded-md bg-surface-subtle px-2 py-0.5 font-mono text-xs tabular-nums text-muted-foreground">
            {topCriterion.id} · {topCriterion.name} ({topWeight})
          </span>
        </div>
        <Button
          size="xs"
          variant="ghost"
          data-testid="proof-lens-toggle"
          onClick={onToggleCollapsed}
        >
          {collapsed ? (
            <>
              Expand <ChevronDown className="size-3.5" />
            </>
          ) : (
            <>
              Collapse <ChevronUp className="size-3.5" />
            </>
          )}
        </Button>
      </div>

      {!collapsed && (
        <div className="grid gap-3 border-t border-border/70 p-5 md:grid-cols-3">
          {entries.map((entry) => {
            const isSelected = entry.record.id === selectedCandidateId;
            const isContradiction = entry.chips.artifact === '✗ contradiction';
            const isVerified = entry.chips.artifact === 'artifact ✓';
            const topBar = isContradiction
              ? 'border-t-gate-solid'
              : isVerified
                ? 'border-t-evidence-solid'
                : 'border-t-duplicate-solid';
            const activeSurface = isContradiction
              ? 'border-gate-border bg-gate/35 shadow-card'
              : isVerified
                ? 'border-evidence-border bg-evidence/35 shadow-card'
                : 'border-border bg-surface-subtle shadow-card';

            return (
              <button
                key={entry.record.id}
                type="button"
                data-testid={`proof-lens-card-${entry.record.id}`}
                onClick={() => onSelectCandidate(entry.record.id)}
                className={`pl-hover-lift flex h-full min-w-0 flex-col justify-between gap-3 rounded-xl border border-t-[3px] p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${topBar} ${
                  isSelected
                    ? activeSurface
                    : 'border-border/75 bg-card hover:border-border'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold tracking-[-0.015em] text-foreground">
                      {formatDisplayName(
                        entry.record.scoreData!.llm.candidate.displayName,
                      )}
                    </span>
                    <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                      #{entry.rank}
                    </span>
                  </div>

                  <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                    &ldquo;{entry.quote}&rdquo;
                  </p>
                </div>

                <ProofChips chips={entry.chips} compact />
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
