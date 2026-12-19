'use client';

import { useState } from 'react';
import { ProofChips } from '@/components/review/proof-chips';
import { Badge } from '@/components/ui/badge';
import { formatProofChips } from '@/lib/engine/evidence';
import type { ImpactNodeResult, ImpactNodeStatus } from '@/lib/engine/impact';

const STATUS_META: Record<
  ImpactNodeStatus,
  {
    symbol: string;
    label: string;
    nodeClass: string;
    dotClass: string;
  }
> = {
  evidenced: {
    symbol: '●',
    label: 'Evidenced',
    nodeClass: 'border-evidence-border bg-evidence/70 text-evidence-ink',
    dotClass: 'text-evidence-solid',
  },
  plausible: {
    symbol: '◐',
    label: 'Plausible',
    nodeClass: 'border-conflict-border bg-conflict/70 text-conflict-ink',
    dotClass: 'text-conflict-solid',
  },
  unproven: {
    symbol: '○',
    label: 'Unproven',
    nodeClass: 'border-duplicate-border bg-duplicate text-duplicate-ink',
    dotClass: 'text-duplicate-solid',
  },
};

type ImpactMapStripProps = {
  nodes: ReadonlyArray<ImpactNodeResult>;
  candidateKey: string;
};

export function ImpactMapStrip({ nodes, candidateKey }: ImpactMapStripProps) {
  const [selectedState, setSelectedState] = useState<{
    candidateKey: string;
    nodeId: string | null;
  }>({ candidateKey, nodeId: null });

  const openNodeId =
    selectedState.candidateKey === candidateKey ? selectedState.nodeId : null;
  const activeNode = nodes.find((n) => n.id === openNodeId) ?? null;

  return (
    <section
      data-testid="impact-map-strip"
      className="rounded-lg border border-border bg-card p-4 shadow-[0_1px_2px_rgba(22,24,26,0.04)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
          Impact Map · Role Workflows
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
          <span>
            <span className="text-evidence-solid">●</span> Evidenced
          </span>
          <span>
            <span className="text-conflict-solid">◐</span> Plausible
          </span>
          <span>
            <span className="text-duplicate-solid">○</span> Unproven
          </span>
        </div>
      </div>

      {/* Responsive node strip with subtle SVG flow connectors on wider viewports */}
      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {nodes.map((node, index) => {
          const meta = STATUS_META[node.status];
          const isOpen = openNodeId === node.id;

          return (
            <div key={node.id} className="relative flex min-w-0 items-center">
              <button
                type="button"
                aria-expanded={isOpen}
                data-testid={`impact-node-${node.id}`}
                onClick={() =>
                  setSelectedState({
                    candidateKey,
                    nodeId: isOpen ? null : node.id,
                  })
                }
                className={`flex w-full min-w-0 flex-col gap-1 rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${
                  isOpen
                    ? 'border-primary bg-accent/45 ring-1 ring-primary/30'
                    : meta.nodeClass
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="truncate text-xs font-semibold text-foreground">
                    {node.label}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`shrink-0 text-xs ${meta.dotClass}`}
                  >
                    {meta.symbol}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1.5 font-mono text-[10px] tabular-nums">
                  <span>{meta.label}</span>
                  <span className="opacity-75">
                    {node.criterionIds.join(' · ')}
                  </span>
                </div>
              </button>
              {index < nodes.length - 1 && (
                <svg
                  aria-hidden="true"
                  className="hidden h-3 w-2 shrink-0 text-border lg:block"
                  viewBox="0 0 8 12"
                  fill="none"
                >
                  <path
                    d="M0 6H8"
                    stroke="currentColor"
                    strokeWidth="1.25"
                    strokeDasharray="2 2"
                  />
                </svg>
              )}
            </div>
          );
        })}
      </div>

      {activeNode && (
        <div
          data-testid="impact-node-tray"
          className="mt-3 rounded-lg border border-border bg-surface-subtle p-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-foreground">
              {activeNode.id} · {activeNode.label}
            </div>
            <Badge
              variant="outline"
              className="border-border bg-card font-mono text-[10px] tabular-nums text-muted-foreground"
            >
              Score {Math.round(activeNode.score * 100)}% · Linked{' '}
              {activeNode.criterionIds.join(', ')}
            </Badge>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
            {activeNode.workflow}
          </p>

          <div className="mt-3 space-y-2">
            {activeNode.verifiedQuotes.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No verified quotes linked to this workflow yet.
              </p>
            ) : (
              activeNode.verifiedQuotes.map((vq) => (
                <div
                  key={vq.criterionId}
                  className="rounded-md border border-border bg-card p-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-mono text-[11px] font-medium text-foreground">
                      {vq.criterionId} · {vq.criterionName}
                    </span>
                    <ProofChips chips={formatProofChips(vq)} compact />
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-foreground/90">
                    &ldquo;{vq.quote}&rdquo;
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </section>
  );
}
