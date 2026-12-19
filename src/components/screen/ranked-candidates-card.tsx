'use client';

import { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Copy,
  FileWarning,
  Link2,
  ShieldAlert,
} from 'lucide-react';
import { TierBadge } from '@/components/screen/tier-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { formatDisplayName } from '@/lib/engine/intake-display';
import { evaluateCandidate, rankCandidates } from '@/lib/engine/score';
import type { Scorecard } from '@/lib/schemas';
import {
  useProoflineStore,
  type CandidateRecord,
} from '@/store/use-proofline-store';

type RankedCandidatesCardProps = {
  scorecard: Scorecard;
  candidates: ReadonlyArray<CandidateRecord>;
  showOpenReviewCta?: boolean;
};

function MetricBar({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: 'primary' | 'evidence';
}) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div className="flex min-w-[108px] flex-col gap-1">
      <div className="flex items-center justify-between font-mono text-[12.5px] tabular-nums">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-semibold text-foreground">{clamped}</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={`h-full rounded-full transition-colors duration-150 ${
            tone === 'evidence' ? 'bg-evidence-solid' : 'bg-primary'
          }`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

export function RankedCandidatesCard({
  scorecard,
  candidates,
  showOpenReviewCta = false,
}: RankedCandidatesCardProps) {
  const {
    selectedCandidateId,
    weightsOverride,
    setSelectedCandidateId,
    setActiveStep,
  } = useProoflineStore();

  const { ranked, byId, duplicates, parseFailures } = useMemo(() => {
    const map = new Map<string, CandidateRecord>();
    for (const c of candidates) {
      map.set(c.id, c);
    }

    const evaluations = candidates
      .filter(
        (c) =>
          c.status === 'scored' &&
          c.scoreData !== null &&
          (c.scoredAgainstHash === null ||
            c.scoredAgainstHash === scorecard.hash),
      )
      .map((c) =>
        evaluateCandidate({
          candidateId: c.id,
          scorecard,
          criteriaEvals: c.scoreData!.llm.criteria,
          verification: c.scoreData!.verification,
          parseQuality: c.parse?.quality.level ?? 'ok',
          duplicateOf: c.duplicateOfId,
          weightsOverride: weightsOverride ?? undefined,
        }),
      );

    return {
      ranked: rankCandidates(evaluations),
      byId: map,
      duplicates: candidates.filter((c) => c.status === 'duplicate'),
      parseFailures: candidates.filter((c) => c.status === 'parse_failed'),
    };
  }, [candidates, scorecard, weightsOverride]);

  if (
    ranked.length === 0 &&
    duplicates.length === 0 &&
    parseFailures.length === 0
  ) {
    return null;
  }

  return (
    <Card
      data-testid="ranked-candidates-card"
      className="border border-border bg-card shadow-[0_1px_2px_rgba(22,24,26,0.04)] ring-0"
    >
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="text-lg">
            Ranked Candidate Shortlist ({ranked.length} scored)
          </CardTitle>
          <CardDescription>
            Deterministic ranking by tier → Fit ↓ → Coverage ↓ using verified
            quote spans, blind entailment, and dealbreaker gates.
          </CardDescription>
        </div>
        {showOpenReviewCta && ranked.length > 0 && (
          <Button
            size="sm"
            data-testid="open-review-btn"
            onClick={() => setActiveStep('review')}
          >
            Open Review View
            <ArrowRight className="size-4" />
          </Button>
        )}
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        {ranked.length === 0 ? (
          <p className="rounded-lg border border-border bg-surface-subtle p-4 text-xs text-muted-foreground">
            No candidates have completed scoring yet. Resolve failed parses or
            upload a valid PDF/DOCX resume above.
          </p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {ranked.map((ev) => {
              const record = byId.get(ev.candidateId);
              if (!record || !record.scoreData) return null;
              const { llm, links, consistency } = record.scoreData;
              const isSelected = selectedCandidateId === record.id;
              const hasFailedGate = Object.values(ev.gateStates).includes(
                'fail',
              );
              const hasUnknownGate = Object.values(ev.gateStates).includes(
                'unknown',
              );

              return (
                <div
                  key={record.id}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSelected}
                  data-testid={`ranked-row-${record.id}`}
                  onClick={() => setSelectedCandidateId(record.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedCandidateId(record.id);
                    }
                  }}
                  className={`flex cursor-pointer flex-col gap-3 rounded-lg border p-3.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:flex-row sm:items-center sm:justify-between ${
                    isSelected
                      ? 'border-primary bg-accent/35'
                      : 'border-border bg-surface-subtle/60 hover:bg-surface-subtle'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span
                      className={`inline-flex size-7 shrink-0 items-center justify-center rounded-md border font-mono text-xs font-bold tabular-nums ${
                        ev.tier === 'strong_yes'
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-card text-foreground'
                      }`}
                    >
                      #{ev.rank}
                    </span>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-foreground">
                          {formatDisplayName(llm.candidate.displayName)}
                        </span>
                        <TierBadge tier={ev.tier} />
                        {hasFailedGate && (
                          <Badge
                            variant="outline"
                            className="border-gate-border bg-gate text-[12.5px] text-gate-ink"
                          >
                            <ShieldAlert className="mr-1 size-3 text-gate-solid" />
                            Gate failed
                          </Badge>
                        )}
                        {!hasFailedGate && hasUnknownGate && (
                          <Badge
                            variant="outline"
                            className="border-conflict-border bg-conflict text-[12.5px] text-conflict-ink"
                          >
                            Gate unverified
                          </Badge>
                        )}
                        {ev.parseQuality === 'warn' && (
                          <Badge
                            variant="outline"
                            className="border-conflict-border bg-conflict text-[12.5px] text-conflict-ink"
                          >
                            Parse warn
                          </Badge>
                        )}
                        {links.length > 0 && (
                          <Badge
                            variant="outline"
                            title={`${links.length} extracted artifact link(s)`}
                            className="border-border bg-card font-mono text-[12.5px] tabular-nums text-muted-foreground"
                          >
                            <Link2 className="mr-1 size-3" />
                            {links.length}
                          </Badge>
                        )}
                        {consistency.length > 0 && (
                          <Badge
                            variant="outline"
                            title={consistency.map((c) => c.detail).join(' | ')}
                            className="border-conflict-border bg-conflict font-mono text-[12.5px] tabular-nums text-conflict-ink"
                          >
                            <AlertTriangle className="mr-1 size-3 text-conflict-solid" />
                            {consistency.length}
                          </Badge>
                        )}
                      </div>

                      <div className="text-xs text-muted-foreground">
                        {llm.candidate.headline}
                        {llm.candidate.location
                          ? ` · ${llm.candidate.location}`
                          : ''}
                        {llm.candidate.yearsExperience !== null
                          ? ` · ${llm.candidate.yearsExperience} yrs`
                          : ''}{' '}
                        <span className="font-mono text-[12.5px] opacity-75">
                          ({record.filename})
                        </span>
                      </div>

                      <p className="text-xs leading-relaxed text-foreground/90">
                        {llm.whyLine}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-3 sm:pl-3">
                    <MetricBar
                      label="Fit"
                      value={ev.displayFit}
                      tone="primary"
                    />
                    <MetricBar
                      label="Coverage"
                      value={ev.displayCoverage}
                      tone="evidence"
                    />
                    <div className="flex min-w-[54px] flex-col items-end rounded-md border border-border bg-card px-2 py-1 font-mono text-[12.5px] tabular-nums">
                      <span className="text-xs uppercase tracking-[0.04em] text-muted-foreground">
                        Upside
                      </span>
                      <span className="font-bold text-foreground">
                        {ev.displayUpside}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {(duplicates.length > 0 || parseFailures.length > 0) && (
          <div className="flex flex-col gap-2 border-t border-border pt-3">
            <div className="text-[12.5px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
              Excluded From Ranking (Zero LLM Spend)
            </div>
            <div className="flex flex-wrap gap-2">
              {duplicates.map((dup) => (
                <Badge
                  key={dup.id}
                  variant="outline"
                  data-testid="excluded-duplicate-badge"
                  className="h-auto max-w-full whitespace-normal break-words border-duplicate-border bg-duplicate py-1 text-left text-xs text-duplicate-ink"
                >
                  <Copy className="mr-1.5 size-3 shrink-0 text-duplicate-solid" />
                  <span>
                    {dup.filename} · Duplicate of{' '}
                    {dup.duplicateOfLabel ?? 'earlier file'}
                  </span>
                </Badge>
              ))}
              {parseFailures.map((failed) => (
                <Badge
                  key={failed.id}
                  variant="outline"
                  data-testid="excluded-parse-fail-badge"
                  className="h-auto max-w-full whitespace-normal break-words border-gate-border bg-gate py-1 text-left text-xs text-gate-ink"
                >
                  <FileWarning className="mr-1.5 size-3 shrink-0 text-gate-solid" />
                  <span>
                    {failed.filename} · Parse failed (paste fallback available)
                  </span>
                </Badge>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
