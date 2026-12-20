'use client';

import { useMemo, useState } from 'react';
import { ArrowLeft, Check, Copy, ExternalLink, Link2 } from 'lucide-react';
import { BriefView } from '@/components/brief/brief-view';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  BRIEF_MAX_HASH_CHARS,
  buildTopTwoCompare,
  encodeBriefHash,
} from '@/lib/engine/brief-codec';
import { getEffectiveWeights } from '@/lib/engine/calibration';
import { selectTopEvidence } from '@/lib/engine/evidence';
import { computeFlipCondition } from '@/lib/engine/flip';
import { evaluateCandidate, rankCandidates } from '@/lib/engine/score';
import { buildScreenKitStoreKey } from '@/lib/engine/screen-kit';
import type { BriefPayload, Scorecard } from '@/lib/schemas';
import type { CandidateRecord } from '@/store/use-proofline-store';
import { useProoflineStore } from '@/store/use-proofline-store';

function formatBriefProofSummary(chips: {
  span: string | null;
  entailment: string | null;
  artifact: string | null;
}): string {
  return [chips.span, chips.entailment, chips.artifact]
    .filter(Boolean)
    .join(' · ') || 'unverified';
}

type BriefStudioProps = {
  scorecard: Scorecard;
  candidates: ReadonlyArray<CandidateRecord>;
};

export function BriefStudio({ scorecard, candidates }: BriefStudioProps) {
  const { weightsOverride, screenKits, setActiveStep } = useProoflineStore();
  const [copiedUrl, setCopiedUrl] = useState(false);

  const briefPayload = useMemo<BriefPayload>(() => {
    const activeRecords = candidates.filter(
      (c) =>
        c.status === 'scored' &&
        c.scoreData !== null &&
        (c.scoredAgainstHash === null || c.scoredAgainstHash === scorecard.hash),
    );
    const byId = new Map(activeRecords.map((c) => [c.id, c] as const));
    const effectiveWeights = getEffectiveWeights(scorecard, weightsOverride);

    const evaluations = activeRecords.map((c) =>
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
    const ranked = rankCandidates(evaluations);

    const flipPoolInput = activeRecords.map((c) => ({
      candidateId: c.id,
      criteriaEvals: c.scoreData!.llm.criteria,
      verification: c.scoreData!.verification,
      parseQuality: c.parse?.quality.level ?? 'ok',
      duplicateOf: c.duplicateOfId,
    }));

    const topPriorities = [...scorecard.criteria]
      .filter((c) => c.weight > 0)
      .sort(
        (a, b) =>
          (effectiveWeights[b.id] ?? b.weight) -
            (effectiveWeights[a.id] ?? a.weight) || a.id.localeCompare(b.id),
      )
      .slice(0, 3)
      .map((c) => ({
        name: c.name,
        weight: effectiveWeights[c.id] ?? c.weight,
      }));

    const top = ranked.slice(0, 5).map((ev) => {
      const rec = byId.get(ev.candidateId)!;
      const topEv = selectTopEvidence({
        scorecard,
        criteriaEvals: rec.scoreData!.llm.criteria,
        verification: rec.scoreData!.verification,
        weightsOverride,
        limit: 2,
      });
      const flip = computeFlipCondition({
        candidateId: ev.candidateId,
        scorecard,
        candidates: flipPoolInput,
        weightsOverride,
      });
      const kitKey = buildScreenKitStoreKey(
        ev.candidateId,
        scorecard.hash,
        flip?.criterionId ?? null,
      );
      const q1 = screenKits[kitKey]?.questions[0]?.text ?? null;

      return {
        rank: ev.rank,
        name: rec.scoreData!.llm.candidate.displayName,
        tier: ev.tier,
        fit: ev.displayFit,
        coverage: ev.displayCoverage,
        evidence: topEv.map((item) => ({
          c: item.criterionName,
          q: item.quote,
          s: formatBriefProofSummary(item.chips),
        })),
        flip: flip?.copy ?? null,
        q1,
      };
    });

    const first = ranked[0];
    const second = ranked[1];
    let compare: BriefPayload['compare'] = null;
    if (first && second) {
      const recA = byId.get(first.candidateId)!;
      const recB = byId.get(second.candidateId)!;
      const bdA = new Map(first.perCriterion.map((b) => [b.criterionId, b]));
      const bdB = new Map(second.perCriterion.map((b) => [b.criterionId, b]));
      compare = buildTopTwoCompare({
        nameA: recA.scoreData!.llm.candidate.displayName,
        nameB: recB.scoreData!.llm.candidate.displayName,
        fitA: first.displayFit,
        fitB: second.displayFit,
        coverageA: first.displayCoverage,
        coverageB: second.displayCoverage,
        criteria: scorecard.criteria.map((c) => ({
          id: c.id,
          name: c.name,
          weight: effectiveWeights[c.id] ?? c.weight,
          effectiveScoreA: bdA.get(c.id)?.effectiveScore ?? 0,
          effectiveScoreB: bdB.get(c.id)?.effectiveScore ?? 0,
        })),
      });
    }

    const watchlist: NonNullable<BriefPayload['watchlist']> = [];
    for (const ev of ranked.slice(5, 10)) {
      const flip = computeFlipCondition({
        candidateId: ev.candidateId,
        scorecard,
        candidates: flipPoolInput,
        weightsOverride,
      });
      if (!flip || flip.newRank > 5) continue;
      const rec = byId.get(ev.candidateId)!;
      const kitKey = buildScreenKitStoreKey(
        ev.candidateId,
        scorecard.hash,
        flip.criterionId,
      );
      const q1 = screenKits[kitKey]?.questions[0]?.text ?? null;
      watchlist.push({
        rank: ev.rank,
        name: rec.scoreData!.llm.candidate.displayName,
        tier: ev.tier,
        fit: ev.displayFit,
        flip: flip.copy,
        q1,
      });
      if (watchlist.length >= 3) break;
    }

    const generatedAt = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
    return {
      v: 1,
      role: {
        title: scorecard.roleTitle,
        priorities: topPriorities,
      },
      top,
      compare,
      ...(watchlist.length > 0 ? { watchlist } : {}),
      generatedAt,
    };
  }, [candidates, scorecard, weightsOverride, screenKits]);

  const encoded = useMemo(() => encodeBriefHash(briefPayload), [briefPayload]);
  const sharePath = `/brief${encoded.hash}`;
  const fullShareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${sharePath}`
      : sharePath;

  async function handleCopyShareUrl() {
    if (!encoded.withinLimit) return;
    try {
      await navigator.clipboard.writeText(fullShareUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = fullShareUrl;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    }
  }

  return (
    <div data-testid="brief-studio" className="flex flex-col gap-5">
      {/* Shareable URL Hash Control Bar */}
      <section className="print-hidden mx-auto w-full max-w-3xl space-y-3 rounded-lg border border-border bg-card p-4 shadow-[0_1px_2px_rgba(22,24,26,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Link2 className="size-4 text-primary" />
            <h2 className="text-sm font-semibold text-foreground">
              Shareable Hiring Manager Brief
            </h2>
            {weightsOverride !== null && (
              <Badge
                variant="outline"
                className="border-primary/35 bg-accent text-xs text-accent-foreground"
              >
                Calibrated weights
              </Badge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="xs"
              variant="ghost"
              data-testid="brief-back-to-review-btn"
              onClick={() => setActiveStep('review')}
            >
              <ArrowLeft className="size-3.5" />
              Back to Review
            </Button>
            <Badge
              variant="outline"
              data-testid="brief-hash-budget-badge"
              className={`font-mono text-xs tabular-nums ${
                encoded.withinLimit
                  ? 'border-evidence-border bg-evidence text-evidence-ink'
                  : 'border-gate-border bg-gate text-gate-ink'
              }`}
            >
              {encoded.charLength.toLocaleString()} /{' '}
              {BRIEF_MAX_HASH_CHARS.toLocaleString()} chars
            </Badge>
            {encoded.trimLevel > 0 && (
              <Badge
                variant="outline"
                className="border-conflict-border bg-conflict font-mono text-xs text-conflict-ink"
              >
                Trimmed L{encoded.trimLevel}
              </Badge>
            )}
          </div>
        </div>

        <p className="text-xs text-muted-foreground">
          Compressed client-side with <span className="font-mono">lz-string</span>{' '}
          inside <span className="font-mono">/brief#d=</span>. Emails, phone
          numbers, and raw resume text are excluded before encoding.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1 truncate rounded-md border border-border bg-surface-subtle px-3 py-2 font-mono text-xs text-muted-foreground">
            {sharePath.length > 68
              ? `${sharePath.slice(0, 44)}…${sharePath.slice(-18)}`
              : sharePath}
          </div>
          <Button
            size="sm"
            data-testid="brief-copy-share-url-btn"
            disabled={!encoded.withinLimit}
            onClick={handleCopyShareUrl}
          >
            {copiedUrl ? (
              <Check className="size-3.5" />
            ) : (
              <Copy className="size-3.5" />
            )}
            <span>
              {copiedUrl ? 'Copied link' : 'Copy shareable link'}
            </span>
          </Button>
          {encoded.withinLimit && (
            <a
              href={sharePath}
              target="_blank"
              rel="noreferrer noopener"
              data-testid="brief-open-preview-link"
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
            >
              <span>Open /brief preview</span>
              <ExternalLink className="size-3.5" />
            </a>
          )}
        </div>

        <details className="rounded-md border border-border/80 bg-surface-subtle/60 px-3 py-2 text-xs text-muted-foreground">
          <summary className="cursor-pointer select-none font-semibold hover:text-foreground">
            Inspect raw #d= payload ({encoded.charLength.toLocaleString()} chars)
          </summary>
          <div className="mt-2 max-h-36 overflow-y-auto break-all font-mono text-[12px] text-muted-foreground">
            {sharePath}
          </div>
        </details>

        {!encoded.withinLimit && (
          <p className="text-xs text-gate-ink">
            Payload exceeded the 3,500-char URL budget even after trimming. Use
            Copy Markdown or Print PDF below to share.
          </p>
        )}
      </section>

      {/* Live Printable Preview */}
      <BriefView payload={encoded.payload} showActions />
    </div>
  );
}
