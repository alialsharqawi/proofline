'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, AlertTriangle } from 'lucide-react';
import { BriefView } from '@/components/brief/brief-view';
import { Button } from '@/components/ui/button';
import {
  decodeBriefHash,
  type DecodedBriefResult,
} from '@/lib/engine/brief-codec';

const ERROR_MESSAGES: Record<
  Extract<DecodedBriefResult, { ok: false }>['reason'],
  string
> = {
  empty: 'No brief payload was found in the URL fragment.',
  missing_param:
    'This link is missing the required #d= payload parameter.',
  too_large:
    'This brief link exceeds the maximum allowed payload size (12,000 chars) and was not decompressed.',
  decompress_failed:
    'This brief link could not be decompressed (it may be truncated or corrupted).',
  invalid_json: 'This brief link did not decode to valid JSON.',
  invalid_schema:
    'This brief link does not match the expected Proofline v1 brief schema.',
};

export function BriefHashClient() {
  const [result, setResult] = useState<DecodedBriefResult | null>(null);

  useEffect(() => {
    const syncFromHash = () => {
      setResult(decodeBriefHash(window.location.hash));
    };
    syncFromHash();
    window.addEventListener('hashchange', syncFromHash);
    return () => {
      window.removeEventListener('hashchange', syncFromHash);
    };
  }, []);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="print-hidden sticky top-0 z-20 border-b border-border/75 bg-card/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex size-8 items-center justify-center rounded-lg bg-primary font-mono text-xs font-bold text-primary-foreground shadow-primary-cta">
              P
            </span>
            <div>
              <div className="text-sm font-semibold leading-none tracking-[-0.02em] text-foreground">
                Proofline
              </div>
              <div className="mt-1 text-xs font-medium text-muted-foreground">
                Hiring Manager Brief
              </div>
            </div>
          </div>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-card px-3 py-1.5 text-xs font-medium text-foreground shadow-control transition-colors hover:bg-surface-subtle"
          >
            <ArrowLeft className="size-3.5" />
            Open Proofline
          </Link>
        </div>
      </div>

      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
        {result === null && (
          <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
            Decoding hiring manager brief…
          </div>
        )}

        {result !== null && !result.ok && (
          <div
            data-testid="brief-invalid-state"
            className="space-y-4 rounded-lg border border-conflict-border bg-conflict p-6 text-conflict-ink"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-conflict-solid" />
              <div className="space-y-1">
                <h1 className="text-sm font-semibold">
                  Unable to load shared brief
                </h1>
                <p className="text-xs leading-relaxed">
                  {ERROR_MESSAGES[result.reason]}
                </p>
              </div>
            </div>
            <Link href="/">
              <Button size="sm" variant="outline">
                Return to Proofline
              </Button>
            </Link>
          </div>
        )}

        {result !== null && result.ok && (
          <BriefView payload={result.payload} showActions />
        )}
      </main>
    </div>
  );
}
