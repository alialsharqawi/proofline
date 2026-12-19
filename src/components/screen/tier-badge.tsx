'use client';

import { Badge } from '@/components/ui/badge';
import type { CandidateTier } from '@/lib/schemas';

const TIER_META: Record<
  CandidateTier,
  {
    label: string;
    dot: string;
    className: string;
  }
> = {
  strong_yes: {
    label: 'Strong Yes',
    dot: '●',
    className:
      'border-evidence-border bg-evidence font-medium text-evidence-ink',
  },
  worth_a_call: {
    label: 'Worth a Call',
    dot: '◐',
    className: 'border-primary/30 bg-accent font-medium text-accent-foreground',
  },
  needs_human_check: {
    label: 'Needs Human Check',
    dot: '◌',
    className:
      'border-conflict-border bg-conflict font-medium text-conflict-ink',
  },
  not_a_fit: {
    label: 'Not a Fit',
    dot: '○',
    className:
      'border-duplicate-border bg-duplicate font-medium text-duplicate-ink',
  },
};

export function TierBadge({ tier }: { tier: CandidateTier }) {
  const meta = TIER_META[tier];
  return (
    <Badge
      variant="outline"
      data-testid={`tier-badge-${tier}`}
      className={`gap-1 text-xs ${meta.className}`}
    >
      <span aria-hidden="true" className="text-[10px]">
        {meta.dot}
      </span>
      <span>{meta.label}</span>
    </Badge>
  );
}
