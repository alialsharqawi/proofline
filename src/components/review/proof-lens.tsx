'use client';

import { ChevronDown, ChevronUp, Eye } from 'lucide-react';
import { ProofChips } from '@/components/review/proof-chips';
import { Badge } from '@/components/ui/badge';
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
      className="rounded-lg border border-border bg-card shadow-[0_1px_2px_rgba(22,24,26,0.04)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Eye className="size-4 shrink-0 text-primary" />
          <h2 className="text-sm font-semibold tracking-tight text-foreground">
            Proof Lens
          </h2>
          <span className="text-xs text-muted-foreground">
            Same criterion, different proof.
          </span>
          <Badge
            variant="outline"
            className="max-w-full whitespace-normal border-border bg-surface-subtle text-left font-mono text-[12.5px] tabular-nums text-foreground"
          >
            {topCriterion.id} · {topCriterion.name} ({topWeight})
          </Badge>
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
        <div className="grid gap-3 border-t border-border p-4 md:grid-cols-3">
          {entries.map((entry) => {
            const isSelected = entry.record.id === selectedCandidateId;
            const isContradiction = entry.chips.artifact === '✗ contradiction';
            const isVerified = entry.chips.artifact === 'artifact ✓';

            return (
              <button
                key={entry.record.id}
                type="button"
                data-testid={`proof-lens-card-${entry.record.id}`}
                onClick={() => onSelectCandidate(entry.record.id)}
                className={`flex h-full min-w-0 flex-col gap-2.5 rounded-lg border border-t-[3px] p-3.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${
                  isSelected
                    ? 'border-primary border-t-primary bg-accent/40 shadow-[0_2px_6px_rgba(19,78,74,0.1)]'
                    : isContradiction
                      ? 'border-gate-border/80 border-t-gate-solid bg-gate/30 hover:bg-gate/45'
                      : isVerified
                        ? 'border-evidence-border/80 border-t-evidence-solid bg-evidence/30 hover:bg-evidence/45'
                        : 'border-border border-t-duplicate-solid bg-surface-subtle hover:bg-muted/70'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-bold text-foreground">
                    {formatDisplayName(
                      entry.record.scoreData!.llm.candidate.displayName,
                    )}
                  </span>
                  <span className="shrink-0 font-mono text-[12.5px] tabular-nums text-muted-foreground">
                    #{entry.rank}
                  </span>
                </div>

                <p className="line-clamp-3 flex-1 text-xs leading-relaxed text-foreground/90">
                  &ldquo;{entry.quote}&rdquo;
                </p>

                <ProofChips chips={entry.chips} compact />
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
