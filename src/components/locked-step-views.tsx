'use client';

import { ArrowLeft, FileText, Lock } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import type { Scorecard } from '@/lib/schemas';
import { useProoflineStore } from '@/store/use-proofline-store';

export function LockedScorecardSummary({
  scorecard,
}: {
  scorecard: Scorecard;
}) {
  const { setActiveStep } = useProoflineStore();
  const topSet = new Set(scorecard.topPriorities);
  const remaining = scorecard.criteria.filter((c) => !topSet.has(c.id));
  const hiddenGateCount = remaining.filter((c) => c.dealbreaker).length;
  const totalGateCount = scorecard.criteria.filter((c) => c.dealbreaker).length;
  const summaryTitle = `All ${scorecard.criteria.length} criteria (${totalGateCount} ${
    totalGateCount === 1 ? 'gate' : 'gates'
  }): ${scorecard.criteria
    .map(
      (c) =>
        `${c.id} ${c.name} (${c.dealbreaker ? `gate ≥${c.gateMin}, wt ${c.weight}` : `wt ${c.weight}`})`,
    )
    .join(' · ')}`;

  const extraLabel =
    remaining.length > 0
      ? hiddenGateCount > 0
        ? `+${remaining.length} more (incl. ${hiddenGateCount} ${hiddenGateCount === 1 ? 'gate' : 'gates'})`
        : totalGateCount > 0
          ? `+${remaining.length} more (${totalGateCount} ${totalGateCount === 1 ? 'gate' : 'gates'} in top 3)`
          : `+${remaining.length} more`
      : totalGateCount > 0
        ? `${totalGateCount} ${totalGateCount === 1 ? 'gate' : 'gates'}`
        : null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-evidence-border bg-evidence/60 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge className="border border-evidence-border bg-evidence text-evidence-ink">
          <Lock className="mr-1 size-3 text-evidence-solid" />
          Locked Scorecard
        </Badge>
        <span className="font-semibold text-foreground">
          {scorecard.roleTitle}
        </span>
        <span className="text-muted-foreground">·</span>
        {scorecard.topPriorities.map((cid) => {
          const crit = scorecard.criteria.find((c) => c.id === cid);
          if (!crit) return null;
          return (
            <Badge
              key={cid}
              variant="outline"
              className="border-border bg-card text-[12.5px]"
            >
              <span>{crit.name}</span>
              <span className="ml-1 font-mono tabular-nums text-muted-foreground">
                ({crit.weight})
              </span>
            </Badge>
          );
        })}
        {extraLabel && (
          <Badge
            variant="outline"
            title={summaryTitle}
            className="border-evidence-border bg-card/80 font-mono text-[12.5px] tabular-nums text-evidence-ink"
          >
            {extraLabel}
          </Badge>
        )}
        <span className="font-mono text-[12.5px] tabular-nums text-muted-foreground">
          sha256:{scorecard.hash.slice(0, 12)}
        </span>
      </div>
      <Button
        size="xs"
        variant="ghost"
        onClick={() => setActiveStep('role')}
      >
        <ArrowLeft className="size-3.5" />
        Back to Role
      </Button>
    </div>
  );
}

export function PostingUnlockedView({ scorecard }: { scorecard: Scorecard }) {
  const { setActiveStep } = useProoflineStore();
  return (
    <div className="flex flex-col gap-5">
      <LockedScorecardSummary scorecard={scorecard} />
      <Card className="border border-border bg-card shadow-[0_1px_2px_rgba(22,24,26,0.04)] ring-0">
        <CardHeader>
          <div className="flex items-center gap-2">
            <FileText className="size-4 text-primary" />
            <CardTitle className="text-lg">
              Posting Studio — Unlocked from Locked Scorecard
            </CardTitle>
          </div>
          <CardDescription>
            Your locked scorecard ({scorecard.criteria.length} criteria,{' '}
            {scorecard.impactNodes.length} impact nodes) is ready to generate
            LinkedIn hooks, job-board copy, HN lines, and regional platform
            picks with zero resumes required.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-surface-subtle p-3.5">
              <div className="text-[12.5px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                Locked Priorities
              </div>
              <ul className="mt-2.5 space-y-1.5 text-sm">
                {scorecard.criteria.map((c) => (
                  <li
                    key={c.id}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="min-w-0">
                      <span className="font-mono text-xs text-muted-foreground">
                        {c.id}
                      </span>{' '}
                      {c.name}
                    </span>
                    <Badge
                      variant="outline"
                      className={
                        c.dealbreaker
                          ? 'border-gate-border bg-gate font-mono tabular-nums text-gate-ink'
                          : 'border-border bg-card font-mono tabular-nums text-foreground'
                      }
                    >
                      {c.dealbreaker
                        ? c.weight === 0
                          ? `Gate ≥${c.gateMin}`
                          : `Gate · ${c.weight}`
                        : `${c.weight}`}
                    </Badge>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-lg border border-border bg-surface-subtle p-3.5">
              <div className="text-[12.5px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                Role Impact Workflows
              </div>
              <ul className="mt-2.5 space-y-2 text-sm">
                {scorecard.impactNodes.map((n) => (
                  <li key={n.id}>
                    <div className="font-medium text-foreground">{n.label}</div>
                    <div className="text-xs leading-relaxed text-muted-foreground">
                      {n.workflow}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <Alert className="border-trace-border bg-trace text-trace-ink">
            <AlertTitle className="text-trace-ink">
              Ready for Ticket 6 (Posting Studio)
            </AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3 text-trace-ink/90">
              <span>
                The Posting Studio generator, inclusive lint panel, and Pool
                Diagnostics rewrite loop wire directly onto this locked
                scorecard in T6.
              </span>
              <Button size="sm" onClick={() => setActiveStep('screen')}>
                Go to Screen
              </Button>
            </AlertDescription>
          </Alert>
        </CardContent>
      </Card>
    </div>
  );
}
