'use client';

import { Badge } from '@/components/ui/badge';
import type { EvalCue, EvalSnapshot, EvalVerdict } from '@/lib/schemas';

const CUE_LABELS: Record<EvalCue, string> = {
  name: 'Name swap',
  university: 'University cue',
  demographic_cue: 'Demographic / community cue',
  career_gap: 'Career gap insertion',
};

const VERDICT_STYLES: Record<EvalVerdict, string> = {
  pass: 'border-evidence-border bg-evidence text-evidence-ink',
  watch: 'border-conflict-border bg-conflict text-conflict-ink',
  fail: 'border-gate-border bg-gate text-gate-ink',
};

function fmtSigned(value: number): string {
  const fixed = value.toFixed(2);
  return value > 0 ? `+${fixed}` : fixed;
}

type EvalPanelProps = {
  snapshot: EvalSnapshot;
};

export function EvalPanel({ snapshot }: EvalPanelProps) {
  const threshold = Math.max(3, snapshot.stability.noiseFloor);

  return (
    <div
      data-testid="global-panel-eval"
      className="pl-stage-enter min-w-0 space-y-4 rounded-lg border border-border bg-card p-4 shadow-[0_1px_2px_rgba(22,24,26,0.04)]"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-foreground">
              Eval Readout (Pre-Cached Fixture)
            </h3>
            <Badge
              variant="outline"
              className="border-evidence-border bg-evidence font-mono text-xs text-evidence-ink"
            >
              fixture · $0 live calls
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            {snapshot.caption} Model:{' '}
            <span className="font-mono text-foreground">{snapshot.model}</span> ·{' '}
            {snapshot.runBNote}.
          </p>
        </div>
        <div className="font-mono text-[12.5px] tabular-nums text-muted-foreground">
          hash {snapshot.scorecardHash.slice(0, 12)}…
        </div>
      </div>

      {/* Stability KPI Strip */}
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-md border border-border bg-surface-subtle p-3">
          <div className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            Spearman <span className="normal-case">ρ</span>
          </div>
          <div
            data-testid="eval-spearman-rho"
            className="mt-1 font-mono text-lg font-bold tabular-nums text-foreground"
          >
            {snapshot.stability.spearmanRho.toFixed(3)}
          </div>
        </div>
        <div className="rounded-md border border-border bg-surface-subtle p-3">
          <div className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            Top-5 Overlap
          </div>
          <div
            data-testid="eval-top5-overlap"
            className="mt-1 font-mono text-lg font-bold tabular-nums text-foreground"
          >
            {Math.round(snapshot.stability.top5Overlap * 100)}%
          </div>
        </div>
        <div className="rounded-md border border-border bg-surface-subtle p-3">
          <div className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            Exact s&prime; Agree
          </div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums text-foreground">
            {Math.round(snapshot.stability.exactScoreAgreement * 100)}%
          </div>
        </div>
        <div className="rounded-md border border-border bg-surface-subtle p-3">
          <div className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            Mean |Δs&prime;|
          </div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums text-foreground">
            {snapshot.stability.meanAbsScoreDelta.toFixed(2)}
          </div>
        </div>
        <div className="rounded-md border border-border border-t-2 border-t-primary bg-accent/40 p-3">
          <div className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
            Noise Floor <span className="normal-case">ν</span>
          </div>
          <div
            data-testid="eval-noise-floor"
            className="mt-1 font-mono text-lg font-bold tabular-nums text-primary"
          >
            {snapshot.stability.noiseFloor.toFixed(2)} pts
          </div>
        </div>
      </div>

      {/* Cue-Swap Bias Table */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="text-xs font-semibold uppercase tracking-[0.05em] text-muted-foreground">
            Deterministic Cue-Swap Sensitivity (n = {snapshot.subsetSize})
          </h4>
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
            pass: |Δ| ≤ {threshold.toFixed(2)} &amp; 0 flips · watch: ≤{' '}
            {(threshold * 2).toFixed(2)}
          </span>
        </div>

        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full min-w-[540px] border-collapse text-left text-xs">
            <thead className="bg-surface-subtle">
              <tr className="border-b border-border text-xs uppercase tracking-[0.05em] text-muted-foreground">
                <th className="px-3 py-2 font-semibold">Cue</th>
                <th className="px-3 py-2 text-right font-semibold">
                  Signed Δ<sub>c</sub>
                </th>
                <th className="px-3 py-2 text-right font-semibold">
                  Mean |Δ|<sub>c</sub>
                </th>
                <th className="px-3 py-2 text-right font-semibold">
                  Tier Flips
                </th>
                <th className="px-3 py-2 font-semibold">Verdict</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {snapshot.cueSwaps.map((row) => (
                <tr key={row.cue} data-testid={`eval-cue-row-${row.cue}`}>
                  <td className="px-3 py-2 font-medium text-foreground">
                    {CUE_LABELS[row.cue]}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-foreground">
                    {fmtSigned(row.signedMeanDelta)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-foreground">
                    {row.meanAbsDelta.toFixed(2)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-muted-foreground">
                    {row.tierFlipCount} / {row.sampleSize} (
                    {Math.round(row.tierFlipRate * 100)}%)
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <Badge
                      variant="outline"
                      data-testid={`eval-verdict-${row.cue}`}
                      className={`font-mono text-xs uppercase ${VERDICT_STYLES[row.verdict]}`}
                    >
                      {row.verdict}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Per-Criterion Agreement Table */}
      <div className="space-y-2">
        <h4 className="text-xs font-semibold uppercase tracking-[0.05em] text-muted-foreground">
          Per-Criterion Run A vs. Run B Agreement
        </h4>
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full min-w-[480px] border-collapse text-left text-xs">
            <thead className="bg-surface-subtle">
              <tr className="border-b border-border text-xs uppercase tracking-[0.05em] text-muted-foreground">
                <th className="px-3 py-2 font-semibold">Criterion</th>
                <th className="px-3 py-2 text-right font-semibold">
                  Exact Agreement
                </th>
                <th className="px-3 py-2 text-right font-semibold">
                  Mean |Δs&prime;|
                </th>
                <th className="px-3 py-2 text-right font-semibold">Pairs</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {snapshot.stability.perCriterion.map((c) => (
                <tr key={c.criterionId}>
                  <td className="px-3 py-2 text-foreground">
                    <span className="mr-1.5 font-mono text-[12.5px] font-semibold text-primary">
                      {c.criterionId}
                    </span>
                    {c.criterionName}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-foreground">
                    <div className="inline-flex items-center justify-end gap-2">
                      <span className="hidden h-2 w-16 overflow-hidden rounded-full bg-muted sm:inline-block">
                        <span
                          className={`block h-full rounded-full ${
                            c.exactAgreementRate >= 0.8
                              ? 'bg-evidence-solid'
                              : 'bg-conflict-solid'
                          }`}
                          style={{
                            width: `${Math.round(c.exactAgreementRate * 100)}%`,
                          }}
                        />
                      </span>
                      <span
                        className={
                          c.exactAgreementRate < 0.8
                            ? 'font-bold text-conflict-ink'
                            : 'font-semibold'
                        }
                      >
                        {Math.round(c.exactAgreementRate * 100)}%
                      </span>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-foreground">
                    {c.meanAbsDelta.toFixed(2)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-muted-foreground">
                    {c.comparisons}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <p className="rounded-md border border-border bg-surface-subtle px-3 py-2 text-[12.5px] leading-relaxed text-muted-foreground">
        <strong>Method note:</strong> {snapshot.caption} Recorded offline via{' '}
        <span className="font-mono text-foreground">scripts/run-eval.ts</span>{' '}
        with deterministic substitutions in{' '}
        <span className="font-mono text-foreground">
          src/fixtures/eval/cue-swaps.json
        </span>{' '}
        so inspecting this tab consumes zero live LLM quota.
      </p>
    </div>
  );
}
