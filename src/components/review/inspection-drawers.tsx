'use client';

import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  ExternalLink,
  FileText,
  Lock,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { AgentTracePanel } from '@/components/review/agent-trace-panel';
import { ProofChips } from '@/components/review/proof-chips';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  applyManualWeightSlider,
  computePairwiseCalibration,
  type CalibrationCandidateInput,
  type CalibrationPair,
  type CalibrationPick,
  type PairwiseCalibrationResult,
} from '@/lib/engine/calibration';
import { formatProofChips } from '@/lib/engine/evidence';
import type { CandidateEvaluation } from '@/lib/engine/score';
import type { Scorecard, TraceStage } from '@/lib/schemas';
import type { CandidateRecord } from '@/store/use-proofline-store';

export type ReviewDrawerTab =
  | 'rubric'
  | 'proof'
  | 'source'
  | 'calibrate'
  | 'trace';

const DRAWER_TABS: Array<{
  id: ReviewDrawerTab;
  label: string;
  icon: typeof BookOpen;
}> = [
  { id: 'rubric', label: 'Full rubric', icon: BookOpen },
  { id: 'proof', label: 'Proof of Work', icon: ShieldCheck },
  { id: 'source', label: 'Source text', icon: FileText },
  { id: 'calibrate', label: 'Calibrate', icon: SlidersHorizontal },
  { id: 'trace', label: 'Agent Trace', icon: Activity },
];

type HighlightSegment = {
  text: string;
  criterionIds: string[];
};

function buildHighlightSegments(
  sourceText: string,
  spans: ReadonlyArray<{ start: number; end: number; criterionId: string }>,
): HighlightSegment[] {
  if (!sourceText) return [];
  const len = sourceText.length;
  const clamped = spans
    .map((s) => ({
      start: Math.max(0, Math.min(len, Math.floor(s.start))),
      end: Math.max(0, Math.min(len, Math.floor(s.end))),
      criterionId: s.criterionId,
    }))
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  if (clamped.length === 0) {
    return [{ text: sourceText, criterionIds: [] }];
  }

  // Merge overlapping spans so each character renders once with all linked criterion IDs.
  const merged: Array<{ start: number; end: number; criterionIds: string[] }> =
    [];
  for (const span of clamped) {
    const prev = merged[merged.length - 1];
    if (prev && span.start < prev.end) {
      prev.end = Math.max(prev.end, span.end);
      if (!prev.criterionIds.includes(span.criterionId)) {
        prev.criterionIds.push(span.criterionId);
      }
    } else {
      merged.push({
        start: span.start,
        end: span.end,
        criterionIds: [span.criterionId],
      });
    }
  }

  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const range of merged) {
    if (range.start > cursor) {
      segments.push({
        text: sourceText.slice(cursor, range.start),
        criterionIds: [],
      });
    }
    segments.push({
      text: sourceText.slice(range.start, range.end),
      criterionIds: range.criterionIds,
    });
    cursor = range.end;
  }
  if (cursor < len) {
    segments.push({ text: sourceText.slice(cursor), criterionIds: [] });
  }
  return segments;
}

type InspectionDrawersProps = {
  scorecard: Scorecard;
  record: CandidateRecord;
  evaluation: CandidateEvaluation;
  effectiveWeights: Record<string, number>;
  weightsOverride: Record<string, number> | null;
  calibrationPairs: ReadonlyArray<CalibrationPair>;
  calibrationPicks: ReadonlyArray<CalibrationPick>;
  calibrationCandidates: ReadonlyArray<CalibrationCandidateInput>;
  calibrationResult: PairwiseCalibrationResult | null;
  baselineFitById: Map<string, number>;
  candidateTraces: ReadonlyArray<TraceStage>;
  activeDrawer: ReviewDrawerTab | null;
  onSelectDrawer: (drawer: ReviewDrawerTab | null) => void;
  onSetWeightsOverride: (weights: Record<string, number> | null) => void;
  onSetCalibrationPicks: (picks: CalibrationPick[]) => void;
  onResetCalibration: () => void;
};

export function InspectionDrawers({
  scorecard,
  record,
  evaluation,
  effectiveWeights,
  weightsOverride,
  calibrationPairs,
  calibrationPicks,
  calibrationCandidates,
  calibrationResult,
  baselineFitById,
  candidateTraces,
  activeDrawer,
  onSelectDrawer,
  onSetWeightsOverride,
  onSetCalibrationPicks,
  onResetCalibration,
}: InspectionDrawersProps) {
  const [sourceFilter, setSourceFilter] = useState<string>('all');

  const scoreData = record.scoreData!;
  const evalById = new Map(
    scoreData.llm.criteria.map((e) => [e.criterionId, e] as const),
  );
  const verifById = new Map(
    scoreData.verification.map((v) => [v.criterionId, v] as const),
  );
  const breakdownById = new Map(
    evaluation.perCriterion.map((b) => [b.criterionId, b] as const),
  );
  const candById = new Map(
    calibrationCandidates.map((c) => [c.candidateId, c] as const),
  );

  const sourceText = record.parse?.text ?? '';
  const verifiedSpans = useMemo(() => {
    const out: Array<{ start: number; end: number; criterionId: string }> = [];
    for (const v of scoreData.verification) {
      if (v.quoteState !== 'verified_span' || !v.span) continue;
      if (sourceFilter !== 'all' && v.criterionId !== sourceFilter) continue;
      out.push({
        start: v.span.start,
        end: v.span.end,
        criterionId: v.criterionId,
      });
    }
    return out;
  }, [scoreData.verification, sourceFilter]);

  const highlightSegments = useMemo(
    () => buildHighlightSegments(sourceText, verifiedSpans),
    [sourceText, verifiedSpans],
  );

  const effectiveWeightSum = scorecard.criteria.reduce(
    (sum, c) => sum + (effectiveWeights[c.id] ?? c.weight),
    0,
  );

  function handleSliderChange(criterionId: string, nextValue: number) {
    const updated = applyManualWeightSlider({
      scorecard,
      currentWeights: effectiveWeights,
      criterionId,
      targetWeight: nextValue,
    });
    onSetWeightsOverride(updated);
  }

  function handlePairPick(pair: CalibrationPair, winnerId: string) {
    const loserId = winnerId === pair.leftId ? pair.rightId : pair.leftId;
    const withoutPair = calibrationPicks.filter(
      (p) => p.pairId !== pair.pairId,
    );
    const nextPicks: CalibrationPick[] = [
      ...withoutPair,
      { pairId: pair.pairId, winnerId, loserId },
    ];
    onSetCalibrationPicks(nextPicks);

    const cal = computePairwiseCalibration({
      scorecard,
      candidates: calibrationCandidates,
      picks: nextPicks,
    });
    onSetWeightsOverride(cal.weights);
  }

  return (
    <section
      data-testid="inspection-drawers"
      className="flex flex-col gap-3"
    >
      {/* Inline Drawer Toggle Strip */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-border/80 bg-card px-4 py-3 shadow-card">
        <span className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
          Inspect
        </span>
        <div className="inline-flex flex-wrap items-center gap-1 rounded-2xl border border-border/80 bg-surface-subtle p-1 sm:rounded-full">
          {DRAWER_TABS.map((tab) => {
            const Icon = tab.icon;
            const isOpen = activeDrawer === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`drawer-tab-${tab.id}`}
                aria-expanded={isOpen}
                onClick={() => onSelectDrawer(isOpen ? null : tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${
                  isOpen
                    ? 'bg-card font-semibold text-primary shadow-pill-active'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="size-3.5" />
                <span>{tab.label}</span>
                {tab.id === 'calibrate' && weightsOverride !== null && (
                  <span className="ml-0.5 size-1.5 rounded-full bg-primary opacity-85" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Single Collapsible Drawer Panel (closed by default) */}
      {activeDrawer === 'rubric' && (
        <div
          data-testid="drawer-panel-rubric"
          className="pl-stage-enter min-w-0 rounded-2xl border border-border/80 bg-card p-5 shadow-card"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Full Anchored Rubric Breakdown
              </h3>
              <p className="text-xs text-muted-foreground">
                Raw LLM score (<span className="font-mono">s</span>) vs. verified
                effective score (<span className="font-mono">s&prime;</span>),
                evidence quality (<span className="font-mono">q</span>), and
                behavioral anchors (0–3).
              </p>
            </div>
            <Badge
              variant="outline"
              className="border-border bg-surface-subtle font-mono text-xs tabular-nums"
            >
              Σw = {effectiveWeightSum}
            </Badge>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border text-xs uppercase tracking-[0.04em] text-muted-foreground">
                  <th className="py-2 pr-3 font-semibold">Criterion</th>
                  <th className="py-2 px-2 text-right font-semibold">Wt</th>
                  <th className="py-2 px-2 text-right font-semibold">s / s&prime;</th>
                  <th className="py-2 px-2 text-right font-semibold">q</th>
                  <th className="py-2 px-2 font-semibold">Proof</th>
                  <th className="py-2 pl-2 font-semibold">Rationale &amp; Anchor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {scorecard.criteria.map((c) => {
                  const ev = evalById.get(c.id);
                  const verif = verifById.get(c.id);
                  const bd = breakdownById.get(c.id);
                  const wt = effectiveWeights[c.id] ?? c.weight;
                  const diff = wt - c.weight;
                  const activeAnchorKey =
                    `a${ev?.score ?? 0}` as keyof typeof c.anchors;

                  return (
                    <tr key={c.id} className="align-top">
                      <td className="py-3 pr-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-semibold text-primary">
                            {c.id}
                          </span>
                          <span className="font-medium text-foreground">
                            {c.name}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          <Badge
                            variant="outline"
                            className={`px-1.5 py-0 text-xs ${
                              c.dealbreaker
                                ? 'border-gate-border bg-gate text-gate-ink'
                                : c.priority === 'must'
                                  ? 'border-border bg-surface-subtle text-foreground'
                                  : 'border-border bg-card text-muted-foreground'
                            }`}
                          >
                            {c.dealbreaker
                              ? `Gate ≥${c.gateMin}${bd?.gateStatus ? ` · ${bd.gateStatus}` : ''}`
                              : c.priority}
                          </Badge>
                          {bd?.downgradeTriggered && (
                            <Badge
                              variant="outline"
                              className="border-unicorn-border bg-unicorn px-1.5 py-0 text-xs text-unicorn-ink"
                            >
                              Downgrade
                            </Badge>
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap py-3 px-2 text-right font-mono tabular-nums">
                        <span className="font-semibold text-foreground">{wt}</span>
                        {diff !== 0 && (
                          <span className="block text-xs text-muted-foreground">
                            w⁰ {c.weight}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap py-3 px-2 text-right font-mono tabular-nums">
                        <span className="text-muted-foreground">
                          {bd?.rawScore ?? 0}
                        </span>
                        <span className="mx-0.5 text-muted-foreground">/</span>
                        <span className="font-semibold text-foreground">
                          {bd?.effectiveScore ?? 0}
                        </span>
                      </td>
                      <td className="whitespace-nowrap py-3 px-2 text-right font-mono tabular-nums text-foreground">
                        {(bd?.evidenceQuality ?? 0).toFixed(1)}
                      </td>
                      <td className="py-3 px-2">
                        {verif ? (
                          <ProofChips chips={formatProofChips(verif)} compact />
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="py-3 pl-2">
                        <p className="text-foreground/90">
                          {ev?.rationale ?? 'No rationale recorded.'}
                        </p>
                        <p className="mt-1 font-mono text-xs text-muted-foreground">
                          Anchor {ev?.score ?? 0}: {c.anchors[activeAnchorKey]}
                        </p>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeDrawer === 'proof' && (
        <div
          data-testid="drawer-panel-proof"
          className="pl-stage-enter grid gap-4 rounded-2xl border border-border/80 bg-card p-5 shadow-card lg:grid-cols-2"
        >
          <div className="space-y-3 min-w-0">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Verified Links &amp; Artifact Signals
              </h3>
              <p className="text-xs text-muted-foreground">
                SSRF-guarded GitHub REST &amp; web reachability checks (profile
                links never promote or contradict criteria).
              </p>
            </div>

            {record.linkVerdicts.length === 0 ? (
              <p className="rounded-md border border-border bg-surface-subtle p-3 text-xs text-muted-foreground">
                {scoreData.links.length === 0
                  ? 'No artifact or portfolio URLs were extracted from this resume.'
                  : 'Links were extracted but no verification verdicts were returned yet.'}
              </p>
            ) : (
              record.linkVerdicts.map((lv) => (
                <div
                  key={lv.url}
                  className="min-w-0 rounded-xl bg-surface-subtle p-4 text-xs"
                >
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <a
                      href={lv.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex min-w-0 max-w-full items-center gap-1 break-all font-mono text-xs font-medium text-primary hover:underline"
                    >
                      <span className="min-w-0 break-all">{lv.url}</span>
                      <ExternalLink className="size-3 shrink-0" />
                    </a>
                    <div className="flex items-center gap-1">
                      <Badge
                        variant="outline"
                        className={`font-mono text-xs ${
                          lv.verdict === 'verified_in_artifact'
                            ? 'border-evidence-border bg-evidence text-evidence-ink'
                            : lv.verdict === 'contradiction' ||
                                lv.verdict === 'blocked'
                              ? 'border-gate-border bg-gate text-gate-ink'
                              : 'border-duplicate-border bg-duplicate text-duplicate-ink'
                        }`}
                      >
                        {lv.verdict}
                      </Badge>
                      <Badge
                        variant="outline"
                        className="border-trace-border bg-trace font-mono text-xs text-trace-ink"
                      >
                        {lv.cache}
                      </Badge>
                    </div>
                  </div>

                  {lv.criterionIds.length > 0 && (
                    <div className="mt-1.5 font-mono text-xs text-muted-foreground">
                      Linked criteria: {lv.criterionIds.join(', ')}
                    </div>
                  )}

                  <ul className="mt-2 list-disc space-y-1 pl-4 text-foreground/90">
                    {lv.reasons.map((reason, idx) => (
                      <li key={idx}>{reason}</li>
                    ))}
                  </ul>

                  <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-xs tabular-nums text-muted-foreground">
                    {lv.signals.fork !== null && (
                      <span className="rounded border border-border bg-card px-1.5 py-0.5">
                        fork: {String(lv.signals.fork)}
                      </span>
                    )}
                    {lv.signals.ownerCommitsInLast5 !== null && (
                      <span className="rounded border border-border bg-card px-1.5 py-0.5">
                        ownerCommits/5: {lv.signals.ownerCommitsInLast5}
                      </span>
                    )}
                    {lv.signals.hasReadme !== null && (
                      <span className="rounded border border-border bg-card px-1.5 py-0.5">
                        readme: {lv.signals.hasReadme ? 'yes' : 'no'}
                      </span>
                    )}
                    {lv.signals.hasTests !== null && (
                      <span className="rounded border border-border bg-card px-1.5 py-0.5">
                        tests: {lv.signals.hasTests ? 'yes' : 'no'}
                      </span>
                    )}
                    {lv.signals.primaryLanguage && (
                      <span className="rounded border border-border bg-card px-1.5 py-0.5">
                        lang: {lv.signals.primaryLanguage}
                      </span>
                    )}
                    {lv.signals.httpStatus !== null && (
                      <span className="rounded border border-border bg-card px-1.5 py-0.5">
                        HTTP {lv.signals.httpStatus}
                      </span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="min-w-0 space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Internal Consistency Checks
              </h3>
              <p className="text-xs text-muted-foreground">
                Deterministic flags from extracted skills, dates, and sanitizer
                scans. Career gaps are never flagged.
              </p>
            </div>

            {scoreData.consistency.length === 0 ? (
              <div className="rounded-md border border-evidence-border bg-evidence/60 p-3 text-xs text-evidence-ink">
                No internal consistency flags detected on this resume.
              </div>
            ) : (
              <ul className="space-y-2">
                {scoreData.consistency.map((flag, idx) => (
                  <li
                    key={`${flag.kind}-${idx}`}
                    className="flex items-start gap-2 rounded-md border border-conflict-border bg-conflict/60 p-3 text-xs text-conflict-ink"
                  >
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-conflict-solid" />
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-semibold">
                        {flag.kind}
                      </div>
                      <p className="mt-0.5 leading-relaxed">{flag.detail}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {activeDrawer === 'source' && (
        <div
          data-testid="drawer-panel-source"
          className="pl-stage-enter rounded-2xl border border-border/80 bg-card p-5 shadow-card"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Extracted Source Text ({record.filename})
              </h3>
              <p className="text-xs text-muted-foreground">
                Highlights verified fuzzy quote spans (similarity ≥ 0.90) in
                sanitized extracted text.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                size="xs"
                variant={sourceFilter === 'all' ? 'default' : 'outline'}
                onClick={() => setSourceFilter('all')}
              >
                All verified
              </Button>
              {scorecard.criteria.map((c) => {
                const verif = verifById.get(c.id);
                if (!verif || verif.quoteState !== 'verified_span' || !verif.span) {
                  return null;
                }
                return (
                  <Button
                    key={c.id}
                    size="xs"
                    variant={sourceFilter === c.id ? 'default' : 'outline'}
                    className="font-mono"
                    onClick={() => setSourceFilter(c.id)}
                  >
                    {c.id}
                  </Button>
                );
              })}
            </div>
          </div>

          {sourceText.length === 0 ? (
            <p className="rounded-md border border-border bg-surface-subtle p-3 text-xs text-muted-foreground">
              Raw source text was compacted or unavailable in browser storage.
              Evaluation results remain intact.
            </p>
          ) : (
            <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-surface-subtle p-4 font-mono text-xs leading-relaxed text-foreground">
              {highlightSegments.map((seg, idx) =>
                seg.criterionIds.length > 0 ? (
                  <mark
                    key={idx}
                    title={`Verified span: ${seg.criterionIds.join(', ')}`}
                    className="rounded bg-accent px-0.5 text-accent-foreground ring-1 ring-primary/30"
                  >
                    {seg.text}
                  </mark>
                ) : (
                  <span key={idx}>{seg.text}</span>
                ),
              )}
            </pre>
          )}
        </div>
      )}

      {activeDrawer === 'calibrate' && (
        <div
          data-testid="drawer-panel-calibrate"
          className="pl-stage-enter flex min-w-0 flex-col gap-5 rounded-2xl border border-border/80 bg-card p-5 shadow-card"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Weight Calibration (0 LLM calls)
              </h3>
              <p className="text-xs text-muted-foreground">
                Adjust sliders manually or pick up to 3 A-vs-B pairs. Locked
                scorecard (<span className="font-mono">w⁰</span>) and
                dealbreaker gates stay immutable.
              </p>
            </div>
            <Button
              size="xs"
              variant="outline"
              data-testid="reset-calibration-btn"
              disabled={weightsOverride === null && calibrationPicks.length === 0}
              onClick={onResetCalibration}
            >
              <RotateCcw className="size-3.5" />
              Reset to locked weights
            </Button>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            {/* Manual Sliders */}
            <div className="space-y-3 rounded-xl bg-surface-subtle p-4">
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  Manual Weight Sliders
                </div>
                <span className="font-mono text-xs tabular-nums text-foreground">
                  Sum: {effectiveWeightSum}
                </span>
              </div>

              <div className="space-y-3">
                {scorecard.criteria.map((c) => {
                  const isPureGate = c.weight === 0;
                  const value = effectiveWeights[c.id] ?? c.weight;
                  const delta = value - c.weight;

                  return (
                    <div key={c.id} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <label
                          htmlFor={`slider-${c.id}`}
                          className="flex min-w-0 items-center gap-1.5 font-medium text-foreground"
                        >
                          <span className="font-mono text-xs text-primary">
                            {c.id}
                          </span>
                          <span className="truncate">{c.name}</span>
                          {c.dealbreaker && (
                            <Badge
                              variant="outline"
                              className="shrink-0 border-gate-border bg-gate px-1 py-0 text-xs text-gate-ink"
                            >
                              <Lock className="mr-0.5 size-2.5" />
                              Gate
                            </Badge>
                          )}
                        </label>
                        <span className="shrink-0 font-mono text-xs tabular-nums text-foreground">
                          {value}
                          {delta !== 0 && (
                            <span
                              className={`ml-1 ${
                                delta > 0
                                  ? 'text-evidence-ink'
                                  : 'text-gate-ink'
                              }`}
                            >
                              ({delta > 0 ? `+${delta}` : delta})
                            </span>
                          )}
                        </span>
                      </div>
                      <input
                        id={`slider-${c.id}`}
                        data-testid={`weight-slider-${c.id}`}
                        type="range"
                        min={isPureGate ? 0 : 1}
                        max={isPureGate ? 0 : 60}
                        step={1}
                        value={value}
                        disabled={isPureGate}
                        onChange={(e) =>
                          handleSliderChange(
                            c.id,
                            Number.parseInt(e.target.value, 10),
                          )
                        }
                        className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-border accent-primary disabled:cursor-not-allowed disabled:opacity-50"
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Pairwise Calibration (3 picks) */}
            <div className="space-y-3 rounded-xl bg-surface-subtle p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  Pairwise Calibration (0.5×–1.8×)
                </div>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  {calibrationPicks.length} / {calibrationPairs.length} picked
                </span>
              </div>

              {calibrationPairs.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  At least 2 non-failed-gate candidates are needed for pairwise
                  calibration.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {calibrationPairs.map((pair, idx) => {
                    const left = candById.get(pair.leftId);
                    const right = candById.get(pair.rightId);
                    if (!left || !right) return null;
                    const existingPick = calibrationPicks.find(
                      (p) => p.pairId === pair.pairId,
                    );

                    return (
                      <div
                        key={pair.pairId}
                        data-testid={`calibration-pair-${idx + 1}`}
                        className="rounded-xl bg-card p-3.5 shadow-control"
                      >
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
                          <span className="font-semibold uppercase tracking-[0.05em]">
                            Pair {idx + 1} · Who would you call first?
                          </span>
                          <span className="font-mono tabular-nums">
                            Differs on{' '}
                            {pair.topDifferingCriterionIds.join(', ') || 'fit'}
                          </span>
                        </div>

                        <div className="grid gap-2 sm:grid-cols-2">
                          {[
                            { id: pair.leftId, name: left.displayName },
                            { id: pair.rightId, name: right.displayName },
                          ].map((side) => {
                            const selected = existingPick?.winnerId === side.id;
                            const fit = Math.round(
                              baselineFitById.get(side.id) ?? 0,
                            );
                            return (
                              <button
                                key={side.id}
                                type="button"
                                data-testid={`pair-${idx + 1}-pick-${side.id}`}
                                aria-pressed={selected}
                                onClick={() => handlePairPick(pair, side.id)}
                                className={`flex flex-col items-start gap-0.5 rounded-md border px-2.5 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${
                                  selected
                                    ? 'border-primary bg-accent text-accent-foreground'
                                    : 'border-border bg-surface-subtle hover:bg-muted'
                                }`}
                              >
                                <span className="font-semibold">
                                  {side.name}
                                </span>
                                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                                  Baseline Fit {fit}
                                  {selected ? ' · Picked' : ''}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {calibrationResult && calibrationResult.notes.length > 0 && (
                <div
                  data-testid="calibration-notes"
                  className="space-y-1 rounded-md border border-conflict-border bg-conflict/70 p-2.5 text-xs text-conflict-ink"
                >
                  {calibrationResult.notes.map((note, idx) => (
                    <p key={idx}>{note}</p>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeDrawer === 'trace' && (
        <AgentTracePanel
          traces={candidateTraces}
          criteriaEvals={scoreData.llm.criteria}
          verification={scoreData.verification}
          candidateName={scoreData.llm.candidate.displayName}
        />
      )}
    </section>
  );
}
