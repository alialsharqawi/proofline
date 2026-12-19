'use client';

import { AlertTriangle, ShieldAlert } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import type { PoolDiagnostics } from '@/lib/schemas';

function pct(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

type PoolDiagnosticsPanelProps = {
  diagnostics: PoolDiagnostics;
  calibrated?: boolean;
};

export function PoolDiagnosticsPanel({
  diagnostics,
  calibrated = false,
}: PoolDiagnosticsPanelProps) {
  const tierRows = [
    {
      label: 'Strong Yes',
      count: diagnostics.tierMix.strong_yes,
      barCls: 'bg-evidence-solid',
      badgeCls: 'border-evidence-border bg-evidence text-evidence-ink',
    },
    {
      label: 'Worth a Call',
      count: diagnostics.tierMix.worth_a_call,
      barCls: 'bg-primary',
      badgeCls: 'border-primary/30 bg-accent text-accent-foreground',
    },
    {
      label: 'Human Check',
      count: diagnostics.tierMix.needs_human_check,
      barCls: 'bg-conflict-solid',
      badgeCls: 'border-conflict-border bg-conflict text-conflict-ink',
    },
    {
      label: 'Not a Fit',
      count: diagnostics.tierMix.not_a_fit,
      barCls: 'bg-duplicate-solid',
      badgeCls: 'border-duplicate-border bg-duplicate text-duplicate-ink',
    },
  ];

  const denom = Math.max(1, diagnostics.poolSize);

  return (
    <div
      data-testid="pool-diagnostics-panel"
      className="pl-stage-enter min-w-0 space-y-4 rounded-lg border border-border bg-card p-4 shadow-[0_1px_2px_rgba(22,24,26,0.04)]"
    >
      {/* Header Stats */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-foreground">
              Pool Diagnostics
            </h3>
            {calibrated && (
              <Badge
                variant="outline"
                className="border-primary/35 bg-accent text-[10px] text-accent-foreground"
              >
                Calibrated weights
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Plain counts and percentages computed strictly from this active
            scored pool (duplicates and failed parses excluded).
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center divide-x divide-border rounded-md border border-border bg-surface-subtle font-mono tabular-nums">
          <div className="px-3 py-1.5 text-center">
            <div className="text-[10px] uppercase tracking-[0.05em] text-muted-foreground">
              Scored (N)
            </div>
            <div
              data-testid="diag-pool-size"
              className="text-sm font-semibold text-foreground"
            >
              {diagnostics.poolSize}
            </div>
          </div>
          <div className="px-3 py-1.5 text-center">
            <div className="text-[10px] uppercase tracking-[0.05em] text-muted-foreground">
              Signal
            </div>
            <div
              data-testid="diag-signal-ratio"
              className="text-sm font-semibold text-primary"
            >
              {pct(diagnostics.signalRatio)}
            </div>
          </div>
          <div className="px-3 py-1.5 text-center">
            <div className="text-[10px] uppercase tracking-[0.05em] text-muted-foreground">
              Excluded
            </div>
            <div className="text-sm font-semibold text-muted-foreground">
              {diagnostics.excludedDuplicates + diagnostics.excludedParseFailures}
            </div>
          </div>
        </div>
      </div>

      {/* Top Leak Highlight */}
      {diagnostics.topLeak ? (
        <div
          data-testid="diag-top-leak"
          className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-md border border-conflict-border bg-conflict/65 px-3.5 py-2.5 text-xs text-conflict-ink"
        >
          <div className="flex min-w-0 items-center gap-2">
            <AlertTriangle className="size-4 shrink-0 text-conflict-solid" />
            <div className="min-w-0 break-words">
              <span className="font-semibold">Top leak:</span>{' '}
              <span>{diagnostics.topLeak.label}</span>
            </div>
          </div>
          <div className="flex max-w-full flex-wrap items-center gap-1.5">
            <Badge
              variant="outline"
              className="max-w-full break-all border-conflict-border bg-card font-mono text-[10px] tabular-nums text-conflict-ink"
            >
              {diagnostics.topLeak.diagnosticKey}
            </Badge>
            <span className="font-mono text-xs font-semibold tabular-nums">
              {pct(diagnostics.topLeak.score)}
            </span>
          </div>
        </div>
      ) : (
        <div className="rounded-md border border-evidence-border bg-evidence/60 px-3.5 py-2.5 text-xs text-evidence-ink">
          No active funnel leak detected across scored candidates.
        </div>
      )}

      {/* Tier Mix + Exclusions */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-2.5 rounded-lg border border-border bg-surface-subtle p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
              Tier Mix
            </span>
            <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
              {diagnostics.excludedDuplicates} dup ·{' '}
              {diagnostics.excludedParseFailures} parse fail excluded
            </span>
          </div>
          <div className="space-y-2">
            {tierRows.map((row) => {
              const share =
                diagnostics.poolSize === 0 ? 0 : (row.count / denom) * 100;
              return (
                <div key={row.label} className="flex items-center gap-2 text-xs">
                  <Badge
                    variant="outline"
                    className={`w-24 shrink-0 justify-center text-[10px] ${row.badgeCls}`}
                  >
                    {row.label}
                  </Badge>
                  <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
                    <div
                      className={`h-full rounded-full ${row.barCls}`}
                      style={{ width: `${share}%` }}
                    />
                  </div>
                  <span className="w-16 shrink-0 whitespace-nowrap text-right font-mono text-[11px] tabular-nums text-foreground">
                    {row.count} ({pct(diagnostics.poolSize === 0 ? 0 : row.count / denom)})
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Mismatch Rates */}
        <div className="min-w-0 space-y-2.5 rounded-lg border border-border bg-surface-subtle p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            Targeting Mismatches
          </div>
          <div className="space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2">
              <div className="min-w-0">
                <div className="font-medium text-foreground">
                  Role family mismatch
                </div>
                <div className="break-all font-mono text-[10px] text-muted-foreground">
                  roleMismatchRate
                </div>
              </div>
              <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                {diagnostics.roleMismatchCount}/{diagnostics.poolSize} (
                {pct(diagnostics.roleMismatchRate)})
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2">
              <div className="min-w-0">
                <div className="font-medium text-foreground">
                  Seniority band mismatch
                </div>
                <div className="break-all font-mono text-[10px] text-muted-foreground">
                  seniorityMismatchRate
                  {diagnostics.seniorityUnknownCount > 0
                    ? ` · ${diagnostics.seniorityUnknownCount} unknown yrs (not counted as mismatch)`
                    : ''}
                </div>
              </div>
              <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                {diagnostics.seniorityMismatchCount}/{diagnostics.poolSize} (
                {pct(diagnostics.seniorityMismatchRate)})
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Dealbreaker Gate Rates & Must Criterion Gaps */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-2.5 rounded-lg border border-border bg-surface-subtle p-3.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            <ShieldAlert className="size-3.5 text-gate-solid" />
            <span>Dealbreaker Gate Rates</span>
          </div>
          {diagnostics.dealbreakerRates.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No dealbreaker gates configured on this scorecard.
            </p>
          ) : (
            <div className="space-y-2">
              {diagnostics.dealbreakerRates.map((db) => (
                <div
                  key={db.criterionId}
                  className="min-w-0 rounded-md border border-border bg-card px-3 py-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 break-words font-medium text-foreground">
                      <span className="mr-1 font-mono text-[11px] text-gate-ink">
                        {db.criterionId}
                      </span>
                      {db.name}
                    </span>
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-foreground">
                      leak {pct(db.leakScore)}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-2 font-mono text-[10px] tabular-nums text-muted-foreground">
                    <span>
                      failRate_{db.criterionId}: {db.failCount}/
                      {diagnostics.poolSize} ({pct(db.failRate)})
                    </span>
                    <span>
                      unknownRate_{db.criterionId}: {db.unknownCount}/
                      {diagnostics.poolSize} ({pct(db.unknownRate)})
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="min-w-0 space-y-2.5 rounded-lg border border-border bg-surface-subtle p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            Must Criterion Gaps (s&prime; &le; 1)
          </div>
          {diagnostics.mustGaps.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No non-gate must criteria configured on this scorecard.
            </p>
          ) : (
            <div className="space-y-2">
              {diagnostics.mustGaps.map((m) => (
                <div
                  key={m.criterionId}
                  className="min-w-0 space-y-1 rounded-md border border-border bg-card px-3 py-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 break-words font-medium text-foreground">
                      <span className="mr-1 font-mono text-[11px] text-primary">
                        {m.criterionId}
                      </span>
                      {m.name}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-foreground">
                      {m.gapCount}/{diagnostics.poolSize} ({pct(m.gapRate)})
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-conflict-solid"
                        style={{ width: `${Math.round(m.gapRate * 100)}%` }}
                      />
                    </div>
                    <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                      gapRate_{m.criterionId}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
