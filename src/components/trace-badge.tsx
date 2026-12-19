'use client';

import { Badge } from '@/components/ui/badge';
import type { TraceStage } from '@/lib/schemas';

export function TraceBadge({ trace }: { trace: TraceStage | undefined }) {
  if (!trace) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      {trace.model && (
        <Badge
          variant="outline"
          className="border-trace-border bg-trace/70 font-mono text-[11px] tabular-nums text-trace-ink"
        >
          {trace.model}
        </Badge>
      )}
      <Badge
        variant="outline"
        className="border-border bg-surface-subtle font-mono text-[11px] tabular-nums text-muted-foreground"
      >
        {trace.cache === 'fixture'
          ? 'fixture · $0'
          : `${trace.latencyMs} ms · ${trace.cache}`}
      </Badge>
      {trace.fallbackReason && (
        <Badge
          variant="secondary"
          className="h-auto max-w-full whitespace-normal break-words border border-trace-border bg-trace py-0.5 text-left text-[11px] text-trace-ink"
          title={trace.fallbackReason}
        >
          Fallback to fast ({trace.fallbackReason})
        </Badge>
      )}
    </div>
  );
}
