'use client';

import { RefreshCw } from 'lucide-react';
import { TraceBadge } from '@/components/trace-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { ScreenKit, TraceStage } from '@/lib/schemas';

type ScreenKitTrayProps = {
  screenKit: ScreenKit | null;
  traces: ReadonlyArray<TraceStage>;
  flipCriterionId: string | null;
  loading: boolean;
  elapsedSeconds: number;
  errorMessage: string | null;
  onRetry: () => void;
};

export function ScreenKitTray({
  screenKit,
  traces,
  flipCriterionId,
  loading,
  elapsedSeconds,
  errorMessage,
  onRetry,
}: ScreenKitTrayProps) {
  if (loading) {
    return (
      <div
        data-testid="screen-kit-loading"
        aria-busy="true"
        className="pl-stage-enter mt-2 space-y-2 rounded-md border border-trace-border bg-trace/50 p-3 text-xs text-trace-ink"
      >
        <div className="flex items-center gap-2">
          <RefreshCw className="size-3.5 animate-spin text-trace-solid" />
          <span className="font-mono tabular-nums">
            Generating Screen Kit… {elapsedSeconds}s
          </span>
        </div>
        <p className="text-[12.5px] text-trace-ink/85">
          Uses fast tier with approved verified quotes only (zero raw resume
          text).
        </p>
        <div className="space-y-1.5 pt-1" aria-hidden="true">
          <div className="h-3 w-full animate-pulse rounded bg-trace-border/60" />
          <div className="h-3 w-5/6 animate-pulse rounded bg-trace-border/50" />
          <div className="h-3 w-2/3 animate-pulse rounded bg-trace-border/40" />
        </div>
      </div>
    );
  }

  if (errorMessage) {
    return (
      <div
        data-testid="screen-kit-error"
        className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-gate-border bg-gate p-3 text-xs text-gate-ink"
      >
        <span className="min-w-0 break-words">{errorMessage}</span>
        <Button size="xs" variant="outline" onClick={onRetry}>
          <RefreshCw className="size-3" />
          Retry
        </Button>
      </div>
    );
  }

  if (!screenKit) return null;

  return (
    <div
      data-testid="screen-kit-tray"
      className="pl-stage-enter mt-2 space-y-3 rounded-lg border border-border bg-surface-subtle p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[12.5px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
          Screen Kit · 3 Anchored Questions
        </div>
        <TraceBadge trace={traces[traces.length - 1]} />
      </div>

      <ol className="space-y-2.5">
        {screenKit.questions.map((q, idx) => {
          const isFlipQ =
            idx === 0 &&
            flipCriterionId !== null &&
            q.criterionId === flipCriterionId;
          return (
            <li
              key={`${idx}-${q.criterionId}`}
              data-testid={`screen-kit-q${idx + 1}`}
              className={`rounded-md border p-3 text-xs ${
                isFlipQ
                  ? 'border-primary/35 bg-accent/45'
                  : 'border-border bg-card'
              }`}
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[12.5px] font-semibold text-foreground">
                  Q{idx + 1}
                </span>
                <Badge
                  variant="outline"
                  className="border-border bg-surface-subtle font-mono text-xs text-primary"
                >
                  {q.criterionId}
                </Badge>
                {isFlipQ && (
                  <Badge
                    variant="outline"
                    data-testid="decision-flipper-badge"
                    className="border-primary/40 bg-primary px-1.5 py-0 text-xs font-semibold text-primary-foreground"
                  >
                    Decision-Flipper
                  </Badge>
                )}
              </div>
              <p className="mt-1.5 font-medium leading-relaxed text-foreground">
                {q.text}
              </p>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
                <strong className="font-semibold text-foreground/80">
                  Listen for:
                </strong>{' '}
                {q.listenFor}
              </p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
