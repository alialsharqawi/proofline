'use client';

import { Badge } from '@/components/ui/badge';
import type { FormattedProofChips } from '@/lib/engine/evidence';

type ProofChipsProps = {
  chips: FormattedProofChips;
  compact?: boolean;
};

export function ProofChips({ chips, compact = false }: ProofChipsProps) {
  const sizeClass = compact
    ? 'px-1.5 py-0 text-[10px] leading-4'
    : 'px-2 py-0.5 text-[11px] leading-4';

  const hasAny = chips.span || chips.entailment || chips.artifact;
  if (!hasAny) {
    return (
      <Badge
        variant="outline"
        className={`border-duplicate-border bg-duplicate font-mono text-duplicate-ink ${sizeClass}`}
      >
        no quote
      </Badge>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      {chips.span && (
        <Badge
          variant="outline"
          data-testid="chip-span"
          className={`font-mono ${sizeClass} ${
            chips.span === '✓ span'
              ? 'border-evidence-border bg-evidence text-evidence-ink'
              : 'border-conflict-border bg-conflict text-conflict-ink'
          }`}
        >
          {chips.span}
        </Badge>
      )}
      {chips.entailment && (
        <Badge
          variant="outline"
          data-testid="chip-entailment"
          className={`font-mono ${sizeClass} ${
            chips.entailment === 'entails'
              ? 'border-evidence-border bg-evidence text-evidence-ink'
              : chips.entailment === 'partial'
                ? 'border-conflict-border bg-conflict text-conflict-ink'
                : chips.entailment === 'weak'
                  ? 'border-gate-border bg-gate text-gate-ink'
                  : 'border-trace-border bg-trace text-trace-ink'
          }`}
        >
          {chips.entailment}
        </Badge>
      )}
      {chips.artifact && (
        <Badge
          variant="outline"
          data-testid="chip-artifact"
          className={`font-mono ${sizeClass} ${
            chips.artifact === 'artifact ✓'
              ? 'border-evidence-border bg-evidence text-evidence-ink'
              : chips.artifact === '✗ contradiction'
                ? 'border-gate-border bg-gate text-gate-ink'
                : 'border-duplicate-border bg-duplicate text-duplicate-ink'
          }`}
        >
          {chips.artifact}
        </Badge>
      )}
    </div>
  );
}
