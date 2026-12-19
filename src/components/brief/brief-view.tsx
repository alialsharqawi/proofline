'use client';

import { useState } from 'react';
import { Check, Copy, Printer } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  formatBriefTierLabel,
  renderBriefMarkdown,
} from '@/lib/engine/brief-codec';
import { formatDisplayName } from '@/lib/engine/intake-display';
import type { BriefPayload } from '@/lib/schemas';

function tierLeftBorderClass(tier: string): string {
  if (tier === 'strong_yes') return 'border-l-[4px] border-l-evidence-solid';
  if (tier === 'worth_a_call') return 'border-l-[4px] border-l-primary';
  if (tier === 'needs_human_check') return 'border-l-[4px] border-l-conflict-solid';
  return 'border-l-[4px] border-l-duplicate-solid';
}

function tierBadgeClass(tier: string): string {
  if (tier === 'strong_yes') {
    return 'border-evidence-border bg-evidence text-evidence-ink';
  }
  if (tier === 'worth_a_call') {
    return 'border-primary/35 bg-accent text-accent-foreground';
  }
  if (tier === 'needs_human_check') {
    return 'border-conflict-border bg-conflict text-conflict-ink';
  }
  return 'border-duplicate-border bg-duplicate text-duplicate-ink';
}

type BriefViewProps = {
  payload: BriefPayload;
  showActions?: boolean;
};

export function BriefView({ payload, showActions = true }: BriefViewProps) {
  const [copiedMd, setCopiedMd] = useState(false);

  async function handleCopyMarkdown() {
    const md = renderBriefMarkdown(payload);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedMd(true);
      setTimeout(() => setCopiedMd(false), 1800);
    } catch {
      // Fallback textarea copy
      const ta = document.createElement('textarea');
      ta.value = md;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      setCopiedMd(true);
      setTimeout(() => setCopiedMd(false), 1800);
    }
  }

  function handlePrint() {
    if (typeof window !== 'undefined') {
      window.print();
    }
  }

  return (
    <div
      data-testid="brief-document"
      className="mx-auto flex w-full max-w-3xl flex-col gap-5"
    >
      {/* Editorial Header */}
      <header className="brief-card rounded-lg border border-border border-t-4 border-t-primary bg-card p-5 shadow-[0_1px_3px_rgba(17,19,21,0.05)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="text-[12.5px] font-semibold uppercase tracking-[0.06em] text-primary">
              Proofline · Hiring Manager Brief
            </div>
            <h1
              data-testid="brief-role-title"
              className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
            >
              {payload.role.title}
            </h1>
            <p className="font-mono text-[12.5px] tabular-nums text-muted-foreground">
              Generated {payload.generatedAt}
            </p>
          </div>

          {showActions && (
            <div className="print-hidden flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                data-testid="brief-copy-markdown-btn"
                onClick={handleCopyMarkdown}
              >
                {copiedMd ? (
                  <Check className="size-3.5 text-evidence-solid" />
                ) : (
                  <Copy className="size-3.5" />
                )}
                <span>{copiedMd ? 'Copied Markdown' : 'Copy Markdown'}</span>
              </Button>
              <Button
                size="sm"
                variant="outline"
                data-testid="brief-print-pdf-btn"
                onClick={handlePrint}
              >
                <Printer className="size-3.5" />
                <span>Print PDF</span>
              </Button>
            </div>
          )}
        </div>

        {payload.role.priorities.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
            <span className="mr-1 text-[12.5px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
              Top Priorities:
            </span>
            {payload.role.priorities.map((p, idx) => (
              <Badge
                key={`${p.name}-${idx}`}
                variant="outline"
                className="border-border bg-surface-subtle text-[12.5px]"
              >
                <span>{p.name}</span>
                <span className="ml-1 font-mono tabular-nums text-muted-foreground">
                  ({p.weight})
                </span>
              </Badge>
            ))}
          </div>
        )}
      </header>

      {/* Top 5 Candidate Cards */}
      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
          Top {payload.top.length} Shortlist
        </h2>

        <div className="flex flex-col gap-3">
          {payload.top.map((cand) => (
            <article
              key={`${cand.rank}-${cand.name}`}
              data-testid={`brief-top-card-${cand.rank}`}
              className={`brief-card rounded-lg border border-border ${tierLeftBorderClass(cand.tier)} bg-card p-4 shadow-[0_1px_2px_rgba(17,19,21,0.04)]`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex h-6 min-w-6 items-center justify-center rounded border px-1.5 font-mono text-xs font-bold tabular-nums ${
                      cand.tier === 'strong_yes'
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-surface-subtle text-foreground'
                    }`}
                  >
                    #{cand.rank}
                  </span>
                  <h3 className="text-sm font-bold text-foreground sm:text-base">
                    {formatDisplayName(cand.name)}
                  </h3>
                  <Badge
                    variant="outline"
                    className={`text-[12.5px] ${tierBadgeClass(cand.tier)}`}
                  >
                    {formatBriefTierLabel(cand.tier)}
                  </Badge>
                </div>

                <div className="flex shrink-0 items-center divide-x divide-border rounded border border-border bg-surface-subtle font-mono text-[12.5px] tabular-nums">
                  <div className="px-2.5 py-1 text-center">
                    <span className="mr-1 text-xs uppercase text-muted-foreground">
                      Fit
                    </span>
                    <span className="font-semibold text-foreground">
                      {cand.fit}
                    </span>
                  </div>
                  <div className="px-2.5 py-1 text-center">
                    <span className="mr-1 text-xs uppercase text-muted-foreground">
                      Cov
                    </span>
                    <span className="font-semibold text-foreground">
                      {cand.coverage}
                    </span>
                  </div>
                </div>
              </div>

              {cand.evidence.length > 0 && (
                <div className="mt-3 space-y-2">
                  {cand.evidence.map((ev, idx) => (
                    <div
                      key={`${ev.c}-${idx}`}
                      className="rounded-md border border-border bg-surface-subtle px-3 py-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="font-medium text-primary">{ev.c}</span>
                        <span className="font-mono text-xs text-muted-foreground">
                          {ev.s}
                        </span>
                      </div>
                      <blockquote className="mt-1 leading-relaxed text-foreground/90">
                        &ldquo;{ev.q}&rdquo;
                      </blockquote>
                    </div>
                  ))}
                </div>
              )}

              {(cand.flip || cand.q1) && (
                <div className="mt-3 space-y-1.5 border-t border-border/70 pt-2.5 text-xs">
                  {cand.flip && (
                    <p className="font-mono text-[12.5px] text-accent-foreground">
                      <strong>Flip:</strong> {cand.flip}
                    </p>
                  )}
                  {cand.q1 && (
                    <p className="leading-relaxed text-foreground/90">
                      <strong className="font-semibold text-primary">
                        Q1:
                      </strong>{' '}
                      {cand.q1}
                    </p>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      </section>

      {/* Head-to-Head #1 vs #2 */}
      {payload.compare && (
        <section
          data-testid="brief-compare-card"
          className="brief-card rounded-lg border border-border bg-card p-4 shadow-[0_1px_2px_rgba(22,24,26,0.04)]"
        >
          <div className="text-[12.5px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            Head-to-Head Comparison
          </div>
          <h2 className="mt-1 text-sm font-bold text-foreground sm:text-base">
            {formatDisplayName(payload.compare.a)} vs.{' '}
            {formatDisplayName(payload.compare.b)}
          </h2>
          <ul className="mt-2.5 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-foreground/90">
            {payload.compare.lines.map((line, idx) => (
              <li key={idx}>{line}</li>
            ))}
          </ul>
        </section>
      )}

      {/* Borderline Watchlist (Flips into Top 5) */}
      {payload.watchlist && payload.watchlist.length > 0 && (
        <section
          data-testid="brief-watchlist-section"
          className="brief-card space-y-3 rounded-lg border border-primary/25 bg-accent/25 p-4"
        >
          <div>
            <div className="text-[12.5px] font-semibold uppercase tracking-[0.06em] text-primary">
              Borderline Watchlist
            </div>
            <h2 className="mt-0.5 text-sm font-semibold text-foreground">
              Candidates With a Single-Criterion Flip Into Top 5
            </h2>
          </div>

          <div className="space-y-2.5">
            {payload.watchlist.map((item) => (
              <div
                key={`${item.rank}-${item.name}`}
                data-testid={`brief-watchlist-item-${item.rank}`}
                className="brief-card rounded-md border border-border bg-card p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[12.5px] font-semibold text-foreground">
                      #{item.rank}
                    </span>
                    <span className="font-semibold text-foreground">
                      {formatDisplayName(item.name)}
                    </span>
                    <Badge
                      variant="outline"
                      className={`text-xs ${tierBadgeClass(item.tier)}`}
                    >
                      {formatBriefTierLabel(item.tier)}
                    </Badge>
                  </div>
                  <span className="font-mono text-[12.5px] tabular-nums text-muted-foreground">
                    Fit {item.fit}
                  </span>
                </div>
                <p className="mt-1.5 font-mono text-[12.5px] text-accent-foreground">
                  {item.flip}
                </p>
                {item.q1 && (
                  <p className="mt-1.5 leading-relaxed text-foreground/90">
                    <strong className="font-semibold text-primary">
                      Decision-Flipper Q1:
                    </strong>{' '}
                    {item.q1}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <footer className="rounded-md border border-border bg-surface-subtle px-4 py-3 text-[12.5px] leading-relaxed text-muted-foreground">
        Shared directly inside the URL fragment (<span className="font-mono">#d=</span>) with zero database, zero emails/phones, and zero raw resume text. Scores and ranks are computed deterministically by Proofline TypeScript rules.
      </footer>
    </div>
  );
}
