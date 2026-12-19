'use client';

import { AlertTriangle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { computeAgentTraceSummary } from '@/lib/engine/eval-metrics';
import type { CriterionEval, CriterionVerification, TraceStage } from '@/lib/schemas';

function fmtRate(rate: number | null, num: number, den: number): string {
  if (rate === null || den === 0) return '—';
  return `${Math.round(rate * 100)}% (${num}/${den})`;
}

type AgentTracePanelProps = {
  traces: ReadonlyArray<TraceStage>;
  criteriaEvals: ReadonlyArray<CriterionEval>;
  verification: ReadonlyArray<CriterionVerification>;
  candidateName: string;
};

export function AgentTracePanel({
  traces,
  criteriaEvals,
  verification,
  candidateName,
}: AgentTracePanelProps) {
  const summary = computeAgentTraceSummary({
    traces,
    criteriaEvals,
    verification,
  });

  return (
    <div
      data-testid="drawer-panel-trace"
      className="pl-stage-enter min-w-0 space-y-4 rounded-lg border border-border bg-card p-4 shadow-[0_1px_2px_rgba(22,24,26,0.04)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h3 className="text-sm font-semibold text-foreground">
            Agent Trace — {candidateName}
          </h3>
          <p className="text-xs text-muted-foreground">
            Per-stage model, cache status, latency, token usage, honest cost,
            and verification pass rates.
          </p>
        </div>
        <Badge
          variant="outline"
          data-testid="trace-cost-badge"
          className="border-trace-border bg-trace font-mono text-[11px] tabular-nums text-trace-ink"
        >
          Cost: {summary.costLabel}
        </Badge>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-md border border-border bg-surface-subtle p-3">
          <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            Quote Verified Rate
          </div>
          <div
            data-testid="trace-quote-verified-rate"
            className="mt-1 font-mono text-sm font-semibold tabular-nums text-foreground"
          >
            {fmtRate(
              summary.quoteVerifiedRate,
              summary.quoteVerifiedCount,
              summary.nonEmptyQuoteCount,
            )}
          </div>
        </div>
        <div className="rounded-md border border-border bg-surface-subtle p-3">
          <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            Entailment Rate
          </div>
          <div
            data-testid="trace-entailment-rate"
            className="mt-1 font-mono text-sm font-semibold tabular-nums text-foreground"
          >
            {fmtRate(
              summary.entailmentRate,
              summary.entailedCount,
              summary.checkedClaimCount,
            )}
          </div>
        </div>
        <div className="rounded-md border border-border bg-surface-subtle p-3">
          <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            Recorded Latency
          </div>
          <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-foreground">
            {summary.totalLatencyMs.toLocaleString()} ms
          </div>
        </div>
        <div className="rounded-md border border-border bg-surface-subtle p-3">
          <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            Tokens (In / Out)
          </div>
          <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-foreground">
            {summary.hasAnyTokens
              ? `${summary.totalInputTokens.toLocaleString()} / ${summary.totalOutputTokens.toLocaleString()}`
              : '—'}
          </div>
        </div>
      </div>

      {summary.hasFallback && (
        <div className="flex items-start gap-2 rounded-md border border-trace-border bg-trace p-2.5 text-xs text-trace-ink">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-trace-solid" />
          <span>
            At least one stage used a transparent model fallback; see the
            Fallback column below for the exact recorded reason.
          </span>
        </div>
      )}

      {traces.length === 0 ? (
        <p className="rounded-md border border-border bg-surface-subtle p-3 text-xs text-muted-foreground">
          No stage traces were recorded for this candidate.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full min-w-[640px] border-collapse text-left text-xs">
            <thead className="bg-surface-subtle">
              <tr className="border-b border-border text-[10px] uppercase tracking-[0.05em] text-muted-foreground">
                <th className="px-3 py-2 font-semibold">Stage</th>
                <th className="px-3 py-2 font-semibold">Model</th>
                <th className="px-3 py-2 font-semibold">Cache</th>
                <th className="px-3 py-2 text-right font-semibold">Latency</th>
                <th className="px-3 py-2 text-right font-semibold">In / Out</th>
                <th className="px-3 py-2 text-right font-semibold">Cost</th>
                <th className="px-3 py-2 font-semibold">Fallback / Prompt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {traces.map((t, idx) => {
                const rowCost =
                  t.cache === 'fixture' || t.cache === 'hit'
                    ? '$0.00'
                    : t.estCostUsd !== null
                      ? `$${t.estCostUsd.toFixed(4)}`
                      : 'tokens only';
                return (
                  <tr key={`${t.stage}-${idx}`} className="align-top">
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] font-medium text-primary">
                      {t.stage}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-foreground">
                      {t.model ?? 'deterministic'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <Badge
                        variant="outline"
                        className={`font-mono text-[10px] ${
                          t.cache === 'fixture'
                            ? 'border-evidence-border bg-evidence text-evidence-ink'
                            : t.cache === 'hit'
                              ? 'border-trace-border bg-trace text-trace-ink'
                              : 'border-border bg-card text-foreground'
                        }`}
                      >
                        {t.cache}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-[11px] tabular-nums text-foreground">
                      {t.latencyMs} ms
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
                      {t.inputTokens !== null || t.outputTokens !== null
                        ? `${t.inputTokens ?? '—'} / ${t.outputTokens ?? '—'}`
                        : '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-[11px] tabular-nums text-foreground">
                      {rowCost}
                    </td>
                    <td className="px-3 py-2 text-[11px] text-muted-foreground">
                      <span className="font-mono">{t.promptVersion}</span>
                      {t.fallbackReason && (
                        <span className="mt-0.5 block break-words text-trace-ink">
                          {t.fallbackReason}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
