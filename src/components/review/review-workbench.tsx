'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Check,
  Copy,
  FileWarning,
  FlaskConical,
  Link2,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import recordedEvalJson from '@/fixtures/eval/recorded-eval.json';
import { PoolDiagnosticsPanel } from '@/components/posting/pool-diagnostics-panel';
import { EvalPanel } from '@/components/review/eval-panel';
import { ImpactMapStrip } from '@/components/review/impact-map-strip';
import {
  InspectionDrawers,
  type ReviewDrawerTab,
} from '@/components/review/inspection-drawers';
import { ProofChips } from '@/components/review/proof-chips';
import {
  pickProofLensEntries,
  ProofLens,
} from '@/components/review/proof-lens';
import { ScreenKitTray } from '@/components/review/screen-kit-tray';
import { TierBadge } from '@/components/screen/tier-badge';
import { TraceBadge } from '@/components/trace-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { ApiEnvelope } from '@/lib/api/envelope';
import { useElapsedSeconds } from '@/lib/client/use-elapsed-seconds';
import {
  computePairwiseCalibration,
  getEffectiveWeights,
  selectCalibrationPairs,
} from '@/lib/engine/calibration';
import { computePoolDiagnostics } from '@/lib/engine/diagnostics';
import { selectTopEvidence } from '@/lib/engine/evidence';
import { computeFlipCondition } from '@/lib/engine/flip';
import { computeImpactMap } from '@/lib/engine/impact';
import { formatDisplayName } from '@/lib/engine/intake-display';
import { composeNotSelectedMessage } from '@/lib/engine/not-selected';
import { evaluateCandidate, rankCandidates } from '@/lib/engine/score';
import {
  buildApprovedEvidence,
  buildScreenKitStoreKey,
} from '@/lib/engine/screen-kit';
import type {
  CandidateTier,
  EvalSnapshot,
  Scorecard,
  ScreenKit,
} from '@/lib/schemas';
import {
  useProoflineStore,
  type CandidateDecision,
  type CandidateRecord,
} from '@/store/use-proofline-store';

const RECORDED_EVAL_SNAPSHOT = recordedEvalJson as EvalSnapshot;

const COMPACT_TIER: Record<CandidateTier, { dot: string; label: string; cls: string }> = {
  strong_yes: { dot: '●', label: 'Strong', cls: 'text-evidence-ink' },
  worth_a_call: { dot: '◐', label: 'Call', cls: 'text-accent-foreground' },
  needs_human_check: { dot: '◌', label: 'Check', cls: 'text-conflict-ink' },
  not_a_fit: { dot: '○', label: 'No fit', cls: 'text-duplicate-ink' },
};

const DECISION_OPTIONS: Array<{
  id: CandidateDecision;
  label: string;
  activeClass: string;
}> = [
  {
    id: 'shortlist',
    label: 'Shortlist',
    activeClass:
      'border-evidence-solid bg-evidence text-evidence-ink hover:bg-evidence/85',
  },
  {
    id: 'hold',
    label: 'Hold',
    activeClass:
      'border-conflict-solid bg-conflict text-conflict-ink hover:bg-conflict/85',
  },
  {
    id: 'pass',
    label: 'Pass',
    activeClass:
      'border-duplicate-solid bg-duplicate text-duplicate-ink hover:bg-duplicate/85',
  },
];

function MiniBar({
  value,
  tone,
}: {
  value: number;
  tone: 'primary' | 'evidence';
}) {
  const safeValue = Number.isFinite(value) ? value : 0;
  const ratio = Math.max(0, Math.min(100, safeValue)) / 100;
  return (
    <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
      <div
        className={`h-full w-full origin-left rounded-full transition-[transform,background-color] duration-200 ease-out ${
          tone === 'evidence' ? 'bg-evidence-solid' : 'bg-primary'
        }`}
        style={{ transform: `scaleX(${ratio})` }}
      />
    </div>
  );
}

function RankDeltaBadge({ delta }: { delta: number }) {
  if (delta === 0) return null;
  const up = delta > 0;
  return (
    <span
      data-testid="rank-delta-badge"
      className={`font-mono text-xs font-semibold tabular-nums ${
        up ? 'text-evidence-ink' : 'text-gate-ink'
      }`}
    >
      {up ? `▲${delta}` : `▼${Math.abs(delta)}`}
    </span>
  );
}

type ReviewWorkbenchProps = {
  scorecard: Scorecard;
  candidates: ReadonlyArray<CandidateRecord>;
};

export function ReviewWorkbench({
  scorecard,
  candidates,
}: ReviewWorkbenchProps) {
  const {
    selectedCandidateId,
    weightsOverride,
    calibrationPicks,
    proofLensCollapsed,
    screenKits,
    screenKitTraces,
    setSelectedCandidateId,
    setCandidateDecision,
    setWeightsOverride,
    setCalibrationPicks,
    resetCalibration,
    setProofLensCollapsed,
    setScreenKit,
    setActiveStep,
  } = useProoflineStore();

  // Closed by default so initial Review view shows only Proof Lens + Ranked List + 5 Beats + Impact Map.
  const [activeDrawer, setActiveDrawer] = useState<ReviewDrawerTab | null>(null);
  // Secondary global pool tabs (Spec §7): closed by default.
  const [activePoolTab, setActivePoolTab] = useState<'diagnostics' | 'eval' | null>(
    null,
  );
  // Beat 4 Screen Kit tray & Beat 5 message toggle (scoped by candidate + context, closed by default).
  const [kitTrayOpenKey, setKitTrayOpenKey] = useState<string | null>(null);
  const [messageToggle, setMessageToggle] = useState<{
    candidateId: string;
    mode: 'next_step' | 'not_selected';
  } | null>(null);
  const [kitLoadingKey, setKitLoadingKey] = useState<string | null>(null);
  const [kitErrorByKey, setKitErrorByKey] = useState<Record<string, string>>({});
  const [copiedMessageKey, setCopiedMessageKey] = useState<string | null>(null);

  const isAnyKitLoading = kitLoadingKey !== null;
  const kitElapsedSeconds = useElapsedSeconds(isAnyKitLoading);

  const effectiveWeights = useMemo(
    () => getEffectiveWeights(scorecard, weightsOverride),
    [scorecard, weightsOverride],
  );

  const activeRecords = useMemo(
    () =>
      candidates.filter(
        (c) =>
          c.status === 'scored' &&
          c.scoreData !== null &&
          (c.scoredAgainstHash === null ||
            c.scoredAgainstHash === scorecard.hash),
      ),
    [candidates, scorecard.hash],
  );

  const byId = useMemo(
    () => new Map(activeRecords.map((c) => [c.id, c] as const)),
    [activeRecords],
  );

  const duplicates = useMemo(
    () => candidates.filter((c) => c.status === 'duplicate'),
    [candidates],
  );
  const parseFailures = useMemo(
    () => candidates.filter((c) => c.status === 'parse_failed'),
    [candidates],
  );

  const { baselineRanked, baselineRankById, baselineFitById } = useMemo(() => {
    const evals = activeRecords.map((c) =>
      evaluateCandidate({
        candidateId: c.id,
        scorecard,
        criteriaEvals: c.scoreData!.llm.criteria,
        verification: c.scoreData!.verification,
        parseQuality: c.parse?.quality.level ?? 'ok',
        duplicateOf: c.duplicateOfId,
      }),
    );
    const ranked = rankCandidates(evals);
    const rankMap = new Map(ranked.map((r) => [r.candidateId, r.rank] as const));
    const fitMap = new Map(ranked.map((r) => [r.candidateId, r.fit] as const));
    return {
      baselineRanked: ranked,
      baselineRankById: rankMap,
      baselineFitById: fitMap,
    };
  }, [activeRecords, scorecard]);

  const { effectiveRanked, effectiveRankById } = useMemo(() => {
    const evals = activeRecords.map((c) =>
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
    const ranked = rankCandidates(evals);
    return {
      effectiveRanked: ranked,
      effectiveRankById: new Map(
        ranked.map((r) => [r.candidateId, r.rank] as const),
      ),
    };
  }, [activeRecords, scorecard, weightsOverride]);

  const topPriorities = useMemo(() => {
    return [...scorecard.criteria]
      .filter((c) => c.weight > 0)
      .sort(
        (a, b) =>
          (effectiveWeights[b.id] ?? b.weight) -
            (effectiveWeights[a.id] ?? a.weight) || a.id.localeCompare(b.id),
      )
      .slice(0, 3);
  }, [scorecard.criteria, effectiveWeights]);

  const proofLensEntries = useMemo(() => {
    const topCritId = topPriorities[0]?.id ?? scorecard.criteria[0]?.id;
    if (!topCritId) return [];
    return pickProofLensEntries({
      candidates: activeRecords,
      rankById: effectiveRankById,
      criterionId: topCritId,
    });
  }, [activeRecords, effectiveRankById, topPriorities, scorecard.criteria]);

  const calibrationCandidates = useMemo(
    () =>
      activeRecords.map((c) => ({
        candidateId: c.id,
        displayName: c.scoreData!.llm.candidate.displayName,
        criteriaEvals: c.scoreData!.llm.criteria,
        verification: c.scoreData!.verification,
        parseQuality: c.parse?.quality.level ?? 'ok',
        duplicateOf: c.duplicateOfId,
      })),
    [activeRecords],
  );

  // Use baseline top-8 pairs so the 3 cards stay stable while clicking picks.
  const calibrationPairs = useMemo(
    () =>
      selectCalibrationPairs({
        scorecard,
        candidates: calibrationCandidates,
      }),
    [scorecard, calibrationCandidates],
  );

  const calibrationResult = useMemo(() => {
    if (calibrationPicks.length === 0) return null;
    return computePairwiseCalibration({
      scorecard,
      candidates: calibrationCandidates,
      picks: calibrationPicks,
    });
  }, [scorecard, calibrationCandidates, calibrationPicks]);

  const selectedRanked =
    effectiveRanked.find((r) => r.candidateId === selectedCandidateId) ??
    effectiveRanked[0] ??
    null;
  const selectedRecord = selectedRanked
    ? (byId.get(selectedRanked.candidateId) ?? null)
    : null;

  const topEvidence = useMemo(() => {
    if (!selectedRecord?.scoreData) return [];
    return selectTopEvidence({
      scorecard,
      criteriaEvals: selectedRecord.scoreData.llm.criteria,
      verification: selectedRecord.scoreData.verification,
      weightsOverride,
    });
  }, [scorecard, selectedRecord, weightsOverride]);

  const flipCondition = useMemo(() => {
    if (!selectedRecord) return null;
    return computeFlipCondition({
      candidateId: selectedRecord.id,
      scorecard,
      candidates: activeRecords.map((c) => ({
        candidateId: c.id,
        criteriaEvals: c.scoreData!.llm.criteria,
        verification: c.scoreData!.verification,
        parseQuality: c.parse?.quality.level ?? 'ok',
        duplicateOf: c.duplicateOfId,
      })),
      weightsOverride,
    });
  }, [activeRecords, scorecard, selectedRecord, weightsOverride]);

  const impactNodes = useMemo(() => {
    if (!selectedRecord?.scoreData) return [];
    return computeImpactMap({
      scorecard,
      criteriaEvals: selectedRecord.scoreData.llm.criteria,
      verification: selectedRecord.scoreData.verification,
      weightsOverride,
    });
  }, [scorecard, selectedRecord, weightsOverride]);

  const poolDiagnostics = useMemo(
    () =>
      computePoolDiagnostics({
        scorecard,
        candidates: candidates.map((c) => ({
          candidateId: c.id,
          status: c.status,
          duplicateOfId: c.duplicateOfId,
          parseQuality: c.parse?.quality.level ?? 'ok',
          scoredAgainstHash: c.scoredAgainstHash,
          scoreData: c.scoreData,
        })),
        weightsOverride,
      }),
    [scorecard, candidates, weightsOverride],
  );

  if (!selectedRanked || !selectedRecord || !selectedRecord.scoreData) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
        No scored candidates match the current locked scorecard hash. Return to
        Screen to evaluate resumes.
      </div>
    );
  }

  const baseRankOfSelected =
    baselineRankById.get(selectedRecord.id) ?? selectedRanked.rank;
  const selectedRankDelta =
    weightsOverride !== null ? baseRankOfSelected - selectedRanked.rank : 0;

  const gateEntries = Object.entries(selectedRanked.gateStates);
  const failedGateIds = gateEntries
    .filter(([, status]) => status === 'fail')
    .map(([id]) => id);
  const unknownGateIds = gateEntries
    .filter(([, status]) => status === 'unknown')
    .map(([id]) => id);

  const criterionName = (cid: string) =>
    scorecard.criteria.find((c) => c.id === cid)?.name ?? cid;

  const flipCriterionId = flipCondition?.criterionId ?? null;
  const activeKitStoreKey = buildScreenKitStoreKey(
    selectedRecord.id,
    scorecard.hash,
    flipCriterionId,
  );
  const activeScreenKit = screenKits[activeKitStoreKey] ?? null;
  const activeScreenKitTraces = screenKitTraces[activeKitStoreKey] ?? [];
  const activeKitLoading = kitLoadingKey === activeKitStoreKey;
  const activeKitError = kitErrorByKey[activeKitStoreKey] ?? null;
  const isKitTrayOpen = kitTrayOpenKey === activeKitStoreKey;
  const activeMessageMode =
    messageToggle?.candidateId === selectedRecord.id
      ? messageToggle.mode
      : null;

  const candidateTracesForDrawer = [
    ...selectedRecord.traces,
    ...activeScreenKitTraces,
  ];

  const selectedVerifById = new Map(
    selectedRecord.scoreData.verification.map((v) => [v.criterionId, v] as const),
  );
  const notSelectedDraft = composeNotSelectedMessage({
    roleTitle: scorecard.roleTitle,
    displayName: selectedRecord.scoreData.llm.candidate.displayName,
    criteria: selectedRanked.perCriterion.map((bd) => {
      const vf = selectedVerifById.get(bd.criterionId);
      return {
        criterionId: bd.criterionId,
        criterionName: criterionName(bd.criterionId),
        weight: bd.weight,
        dealbreaker: bd.dealbreaker,
        effectiveScore: bd.effectiveScore,
        quoteState: vf?.quoteState ?? 'none',
        entailment: vf?.entailment ?? 'no_evidence',
        artifact: vf?.artifact ?? 'none',
      };
    }),
  });

  async function requestScreenKitForSelected() {
    const key = activeKitStoreKey;
    if (screenKits[key] || kitLoadingKey === key) return;

    setKitLoadingKey(key);
    setKitErrorByKey((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });

    try {
      const approvedEvidence = buildApprovedEvidence({
        scorecard,
        criteriaEvals: selectedRecord!.scoreData!.llm.criteria,
        verification: selectedRecord!.scoreData!.verification,
      });
      const openCriteria = selectedRanked!.perCriterion
        .filter((bd) => bd.evidenceQuality < 0.8 && (bd.weight > 0 || bd.dealbreaker))
        .map((bd) => bd.criterionId);

      const res = await fetch('/api/screen-kit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scorecard,
          candidateId: selectedRecord!.id,
          displayName: selectedRecord!.scoreData!.llm.candidate.displayName,
          approvedEvidence,
          flip: flipCondition
            ? {
                criterionId: flipCondition.criterionId,
                criterionName: flipCondition.criterionName,
                currentRank: flipCondition.currentRank,
                newRank: flipCondition.newRank,
                copy: flipCondition.copy,
              }
            : null,
          openCriteria,
        }),
      });
      const body = (await res.json()) as ApiEnvelope<ScreenKit>;
      if (!body.ok) {
        setKitErrorByKey((prev) => ({
          ...prev,
          [key]: body.error.message,
        }));
        return;
      }
      setScreenKit(key, body.data, body.trace);
    } catch {
      setKitErrorByKey((prev) => ({
        ...prev,
        [key]: 'Network error while generating Screen Kit. Please retry.',
      }));
    } finally {
      setKitLoadingKey((cur) => (cur === key ? null : cur));
    }
  }

  function handleToggleKitTray() {
    if (isKitTrayOpen) {
      setKitTrayOpenKey(null);
      return;
    }
    setKitTrayOpenKey(activeKitStoreKey);
    if (!activeScreenKit && !activeKitLoading) {
      void requestScreenKitForSelected();
    }
  }

  function handleToggleMessageMode(mode: 'next_step' | 'not_selected') {
    if (activeMessageMode === mode) {
      setMessageToggle(null);
      return;
    }
    setMessageToggle({ candidateId: selectedRecord!.id, mode });
    if (mode === 'next_step' && !activeScreenKit && !activeKitLoading) {
      void requestScreenKitForSelected();
    }
  }

  async function handleCopyMessage(text: string, copyKey: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopiedMessageKey(copyKey);
    setTimeout(() => {
      setCopiedMessageKey((cur) => (cur === copyKey ? null : cur));
    }, 1800);
  }

  return (
    <div data-testid="review-workbench" className="flex flex-col gap-5">
      {/* Proof Lens (top of Review, collapsible) */}
      <ProofLens
        scorecard={scorecard}
        effectiveWeights={effectiveWeights}
        entries={proofLensEntries}
        selectedCandidateId={selectedRecord.id}
        collapsed={proofLensCollapsed}
        onToggleCollapsed={() => setProofLensCollapsed(!proofLensCollapsed)}
        onSelectCandidate={(id) => setSelectedCandidateId(id)}
      />

      {/* Responsive 2-Column Decision Workbench */}
      <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
        {/* Left: Compact Ranked List */}
        <aside
          aria-label="Ranked candidates"
          className="flex flex-col gap-3 rounded-2xl border border-border/80 bg-card p-4 shadow-card"
        >
          <div className="flex items-center justify-between gap-2 px-1">
            <h2 className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
              Ranked List ({effectiveRanked.length})
            </h2>
            {weightsOverride !== null && (
              <Badge
                variant="outline"
                className="border-primary/35 bg-accent px-1.5 py-0 text-xs text-accent-foreground"
              >
                Calibrated
              </Badge>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            {effectiveRanked.map((ev) => {
              const rec = byId.get(ev.candidateId);
              if (!rec || !rec.scoreData) return null;
              const isSelected = rec.id === selectedRecord.id;
              const baseRank = baselineRankById.get(rec.id) ?? ev.rank;
              const delta = weightsOverride !== null ? baseRank - ev.rank : 0;
              const compactTier = COMPACT_TIER[ev.tier];
              const hasArtifact =
                rec.linkVerdicts.some(
                  (lv) =>
                    lv.verdict === 'verified_in_artifact' ||
                    lv.verdict === 'contradiction',
                ) || rec.scoreData.links.length > 0;
              const hasConsistency = rec.scoreData.consistency.length > 0;

              return (
                <button
                  key={rec.id}
                  type="button"
                  data-testid={`review-rank-row-${rec.id}`}
                  aria-pressed={isSelected}
                  onClick={() => setSelectedCandidateId(rec.id)}
                  className={`flex w-full flex-col gap-1.5 rounded-xl border px-3 py-2.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${
                    isSelected
                      ? 'border-primary border-l-[3px] border-l-primary bg-accent/50 shadow-pill-active'
                      : 'border-transparent bg-surface-subtle/60 hover:bg-surface-subtle'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="shrink-0 font-mono text-xs font-bold tabular-nums text-foreground">
                        #{ev.rank}
                      </span>
                      <span className="truncate text-xs font-semibold text-foreground">
                        {formatDisplayName(
                          rec.scoreData.llm.candidate.displayName,
                        )}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <RankDeltaBadge delta={delta} />
                      <span
                        className={`text-xs font-medium ${compactTier.cls}`}
                      >
                        <span aria-hidden="true" className="mr-0.5">
                          {compactTier.dot}
                        </span>
                        {compactTier.label}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex min-w-0 flex-1 items-center gap-1 font-mono text-xs tabular-nums text-muted-foreground">
                      <span>F</span>
                      <MiniBar value={ev.displayFit} tone="primary" />
                      <span className="w-5 text-right text-foreground">
                        {ev.displayFit}
                      </span>
                    </div>
                    <div className="flex min-w-0 flex-1 items-center gap-1 font-mono text-xs tabular-nums text-muted-foreground">
                      <span>C</span>
                      <MiniBar value={ev.displayCoverage} tone="evidence" />
                      <span className="w-5 text-right text-foreground">
                        {ev.displayCoverage}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {hasArtifact && (
                        <Link2
                          aria-label="Has artifact link"
                          className="size-3 text-muted-foreground"
                        />
                      )}
                      {hasConsistency && (
                        <AlertTriangle
                          aria-label="Consistency flag"
                          className="size-3 text-conflict-solid"
                        />
                      )}
                      {rec.decision && (
                        <span
                          title={`Decision: ${rec.decision}`}
                          className={`size-2 rounded-full ${
                            rec.decision === 'shortlist'
                              ? 'bg-evidence-solid'
                              : rec.decision === 'hold'
                                ? 'bg-conflict-solid'
                                : 'bg-duplicate-solid'
                          }`}
                        />
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {(duplicates.length > 0 || parseFailures.length > 0) && (
            <div className="space-y-1.5 border-t border-border pt-2.5">
              <div className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                Excluded ($0 LLM)
              </div>
              {duplicates.map((dup) => (
                <div
                  key={dup.id}
                  data-testid="review-excluded-duplicate"
                  className="flex items-center gap-1.5 rounded border border-duplicate-border bg-duplicate px-2 py-1 text-xs text-duplicate-ink"
                >
                  <Copy className="size-3 shrink-0 text-duplicate-solid" />
                  <span className="min-w-0 truncate">
                    {dup.filename} · dup
                  </span>
                </div>
              ))}
              {parseFailures.map((failed) => (
                <div
                  key={failed.id}
                  data-testid="review-excluded-parse-fail"
                  className="flex items-center gap-1.5 rounded border border-gate-border bg-gate px-2 py-1 text-xs text-gate-ink"
                >
                  <FileWarning className="size-3 shrink-0 text-gate-solid" />
                  <span className="min-w-0 truncate">
                    {failed.filename} · parse fail
                  </span>
                </div>
              ))}
            </div>
          )}

          {baselineRanked.length > 0 && weightsOverride !== null && (
            <button
              type="button"
              onClick={resetCalibration}
              className="inline-flex items-center justify-center gap-1 text-xs font-medium text-primary underline-offset-2 hover:underline"
            >
              <RotateCcw className="size-3" />
              Reset to locked weights
            </button>
          )}
        </aside>

        {/* Right: 5 Decision-Story Beats + Impact Map Strip */}
        <div className="flex min-w-0 flex-col gap-4">
          {/* Beat 1 · Role strip */}
          <div
            data-testid="beat-1-role-strip"
            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface-subtle px-4 py-3 text-xs"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-foreground">
                {scorecard.roleTitle}
              </span>
              <span className="text-muted-foreground">·</span>
              <span className="text-muted-foreground">Priorities:</span>
              {topPriorities.map((c) => {
                const wt = effectiveWeights[c.id] ?? c.weight;
                return (
                  <Badge
                    key={c.id}
                    variant="outline"
                    className="border-border bg-card px-2 py-0.5 text-xs"
                  >
                    <span className="max-w-[160px] truncate">{c.name}</span>
                    <span className="ml-1 font-mono tabular-nums text-muted-foreground">
                      ({wt})
                    </span>
                  </Badge>
                );
              })}
            </div>

            {weightsOverride !== null && (
              <div className="flex items-center gap-2">
                <Badge
                  variant="outline"
                  data-testid="calibrated-badge"
                  className="border-primary/35 bg-accent text-xs text-accent-foreground"
                >
                  Calibrated
                </Badge>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={resetCalibration}
                >
                  Reset
                </Button>
              </div>
            )}
          </div>

          {/* Beats 2–5 Decision Card */}
          <article className="flex flex-col divide-y divide-border/70 rounded-2xl border border-border/80 bg-card shadow-card">
            {/* Beat 2 · Reveal */}
            <div
              data-testid="beat-2-reveal"
              className="flex flex-col gap-3 p-5 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between"
            >
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 font-mono text-xs font-bold tabular-nums ${
                      selectedRanked.tier === 'strong_yes'
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-surface-subtle text-foreground'
                    }`}
                  >
                    #{selectedRanked.rank}
                  </span>
                  <RankDeltaBadge delta={selectedRankDelta} />
                  <h2 className="text-lg font-semibold tracking-[-0.025em] text-foreground sm:text-xl">
                    {formatDisplayName(
                      selectedRecord.scoreData.llm.candidate.displayName,
                    )}
                  </h2>
                  <TierBadge tier={selectedRanked.tier} />
                  {failedGateIds.length > 0 && (
                    <Badge
                      variant="outline"
                      className="border-gate-border bg-gate text-xs text-gate-ink"
                    >
                      <ShieldAlert className="mr-1 size-3 text-gate-solid" />
                      Gate failed ({failedGateIds.join(', ')})
                    </Badge>
                  )}
                  {failedGateIds.length === 0 && unknownGateIds.length > 0 && (
                    <Badge
                      variant="outline"
                      className="border-conflict-border bg-conflict text-xs text-conflict-ink"
                    >
                      Gate unknown ({unknownGateIds.join(', ')})
                    </Badge>
                  )}
                  {failedGateIds.length === 0 &&
                    unknownGateIds.length === 0 &&
                    gateEntries.length > 0 && (
                      <Badge
                        variant="outline"
                        className="border-evidence-border bg-evidence text-xs text-evidence-ink"
                      >
                        Gate passed
                      </Badge>
                    )}
                  {selectedRanked.parseQuality === 'warn' && (
                    <Badge
                      variant="outline"
                      className="border-conflict-border bg-conflict text-xs text-conflict-ink"
                    >
                      Parse warn
                    </Badge>
                  )}
                </div>

                <p className="text-xs text-muted-foreground">
                  {selectedRecord.scoreData.llm.candidate.headline}
                  {selectedRecord.scoreData.llm.candidate.location
                    ? ` · ${selectedRecord.scoreData.llm.candidate.location}`
                    : ''}
                  {selectedRecord.scoreData.llm.candidate.yearsExperience !== null
                    ? ` · ${selectedRecord.scoreData.llm.candidate.yearsExperience} yrs`
                    : ''}
                </p>
              </div>

              <div className="flex shrink-0 self-start items-center divide-x divide-border/80 overflow-hidden rounded-xl bg-surface-subtle font-mono tabular-nums">
                {[
                  { label: 'Fit', value: selectedRanked.displayFit, accent: true },
                  {
                    label: 'Coverage',
                    value: selectedRanked.displayCoverage,
                    accent: false,
                  },
                  {
                    label: 'Upside',
                    value: selectedRanked.displayUpside,
                    accent: false,
                  },
                ].map((metric) => (
                  <div
                    key={metric.label}
                    className={`px-3.5 py-2 text-center ${metric.accent ? 'bg-accent/60' : ''}`}
                  >
                    <div
                      className={`text-xs font-semibold uppercase tracking-[0.05em] ${
                        metric.accent ? 'text-primary' : 'text-muted-foreground'
                      }`}
                    >
                      {metric.label}
                    </div>
                    <div
                      className={`text-lg font-bold leading-tight ${
                        metric.accent ? 'text-primary' : 'text-foreground'
                      }`}
                    >
                      {metric.value}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Beat 3 · Proof (Top-3 Evidence Lines) */}
            <div data-testid="beat-3-proof" className="space-y-3 p-5">
              <div className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                Top Evidence ({topEvidence.length})
              </div>

              {topEvidence.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No direct resume quotes were extracted for this candidate.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {topEvidence.map((item) => (
                    <div
                      key={item.criterionId}
                      className={`rounded-xl p-3.5 ${
                        item.isWarning
                          ? 'border border-conflict-border bg-conflict/45'
                          : 'bg-surface-subtle'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-mono text-xs font-semibold text-primary">
                            {item.criterionId}
                          </span>
                          <span className="font-medium text-foreground">
                            {item.criterionName}
                          </span>
                          <span className="font-mono text-xs tabular-nums text-muted-foreground">
                            (w={item.weight} · s&prime;={item.effectiveScore})
                          </span>
                        </div>
                        <ProofChips chips={item.chips} compact />
                      </div>
                      <blockquote className="mt-1.5 text-xs leading-relaxed text-foreground/90">
                        &ldquo;{item.quote}&rdquo;
                      </blockquote>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Beat 4 · Uncertainty */}
            <div
              data-testid="beat-4-uncertainty"
              className="flex flex-col gap-2 p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  Uncertainty &amp; Flip Condition
                </div>
                <Button
                  size="xs"
                  variant={isKitTrayOpen ? 'default' : 'outline'}
                  data-testid="screen-kit-toggle-btn"
                  aria-expanded={isKitTrayOpen}
                  onClick={handleToggleKitTray}
                >
                  <MessageSquare className="size-3.5" />
                  <span>
                    {flipCondition ? 'Decision-Flipper Q' : 'Screen Kit'}
                  </span>
                </Button>
              </div>

              {flipCondition ? (
                <div className="rounded-xl border-l-[3px] border-l-primary bg-accent/55 px-4 py-2.5 text-xs font-medium text-accent-foreground">
                  <span className="font-mono">{flipCondition.copy}</span>
                </div>
              ) : failedGateIds.length > 0 ? (
                <p className="text-xs text-gate-ink">
                  Confirmed dealbreaker gate failure on{' '}
                  {failedGateIds.map(criterionName).join(', ')} caps this
                  candidate at <strong className="font-semibold">Not a Fit</strong>{' '}
                  regardless of Fit score.
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  No single-criterion rank-improving flip applies under the
                  current pool and weights.
                </p>
              )}

              {(unknownGateIds.length > 0 ||
                selectedRanked.downgradedCriterionIds.length > 0) && (
                <div className="flex flex-wrap gap-2 text-xs text-conflict-ink">
                  {unknownGateIds.length > 0 && (
                    <span className="rounded border border-conflict-border bg-conflict/70 px-2.5 py-1">
                      Unverified gate: {unknownGateIds.map(criterionName).join(', ')}{' '}
                      (routed to human check, never silently rejected).
                    </span>
                  )}
                  {selectedRanked.downgradedCriterionIds.length > 0 && (
                    <span className="rounded border border-unicorn-border bg-unicorn/70 px-2.5 py-1 text-unicorn-ink">
                      Downgrade trigger fired on{' '}
                      {selectedRanked.downgradedCriterionIds
                        .map(criterionName)
                        .join(', ')}
                      : high-stakes claim lacked verified entailment or artifact
                      support.
                    </span>
                  )}
                </div>
              )}

              {isKitTrayOpen && (
                <ScreenKitTray
                  screenKit={activeScreenKit}
                  traces={activeScreenKitTraces}
                  flipCriterionId={flipCriterionId}
                  loading={activeKitLoading}
                  elapsedSeconds={kitElapsedSeconds}
                  errorMessage={activeKitError}
                  onRetry={() => void requestScreenKitForSelected()}
                />
              )}
            </div>

            {/* Beat 5 · Action */}
            <div
              data-testid="beat-5-action"
              className="flex flex-col gap-3 p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                    Decision
                  </span>
                  {DECISION_OPTIONS.map((opt) => {
                    const isActive = selectedRecord.decision === opt.id;
                    return (
                      <Button
                        key={opt.id}
                        size="sm"
                        variant="outline"
                        data-testid={`decision-${opt.id}`}
                        aria-pressed={isActive}
                        onClick={() =>
                          setCandidateDecision(
                            selectedRecord.id,
                            isActive ? null : opt.id,
                          )
                        }
                        className={
                          isActive
                            ? `${opt.activeClass} font-semibold`
                            : 'bg-card text-foreground hover:bg-muted'
                        }
                      >
                        {opt.label}
                      </Button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-0.5 text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                    Message
                  </span>
                  <Button
                    size="xs"
                    variant={
                      activeMessageMode === 'next_step' ? 'default' : 'outline'
                    }
                    data-testid="message-toggle-next-step"
                    aria-expanded={activeMessageMode === 'next_step'}
                    onClick={() => handleToggleMessageMode('next_step')}
                  >
                    Next Step
                  </Button>
                  <Button
                    size="xs"
                    variant={
                      activeMessageMode === 'not_selected'
                        ? 'default'
                        : 'outline'
                    }
                    data-testid="message-toggle-not-selected"
                    aria-expanded={activeMessageMode === 'not_selected'}
                    onClick={() => handleToggleMessageMode('not_selected')}
                  >
                    Not Selected
                  </Button>
                </div>
              </div>

              {activeMessageMode === 'next_step' && (
                <div
                  data-testid="message-panel-next-step"
                  className="pl-panel-swap space-y-2.5 rounded-xl bg-surface-subtle p-4 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold uppercase tracking-[0.05em] text-primary">
                        Next Step Draft (approved evidence only)
                      </span>
                      <TraceBadge
                        trace={
                          activeScreenKitTraces[
                            activeScreenKitTraces.length - 1
                          ]
                        }
                      />
                    </div>
                    {activeScreenKit && (
                      <Button
                        size="xs"
                        variant="outline"
                        data-testid="copy-message-btn"
                        onClick={() =>
                          void handleCopyMessage(
                            activeScreenKit.outreachDraft,
                            'next_step',
                          )
                        }
                      >
                        {copiedMessageKey === 'next_step' ? (
                          <Check className="size-3 text-evidence-solid" />
                        ) : (
                          <Copy className="size-3" />
                        )}
                        <span>
                          {copiedMessageKey === 'next_step' ? 'Copied' : 'Copy'}
                        </span>
                      </Button>
                    )}
                  </div>

                  {activeKitLoading ? (
                    <div className="flex items-center gap-2 text-trace-ink">
                      <RefreshCw className="size-3.5 animate-spin" />
                      <span className="font-mono tabular-nums">
                        Generating outreach draft… {kitElapsedSeconds}s
                      </span>
                    </div>
                  ) : activeKitError ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-gate-ink">
                      <span>{activeKitError}</span>
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => void requestScreenKitForSelected()}
                      >
                        Retry
                      </Button>
                    </div>
                  ) : activeScreenKit ? (
                    <pre className="whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-foreground">
                      {activeScreenKit.outreachDraft}
                    </pre>
                  ) : null}
                </div>
              )}

              {activeMessageMode === 'not_selected' && (
                <div
                  data-testid="message-panel-not-selected"
                  className="pl-panel-swap space-y-2.5 rounded-xl bg-surface-subtle p-4 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold uppercase tracking-[0.05em] text-foreground">
                        Not Selected Draft
                      </span>
                      <Badge
                        variant="outline"
                        className="border-evidence-border bg-evidence font-mono text-xs text-evidence-ink"
                      >
                        deterministic · $0 · 0 gaps
                      </Badge>
                    </div>
                    <Button
                      size="xs"
                      variant="outline"
                      data-testid="copy-message-btn"
                      onClick={() =>
                        void handleCopyMessage(
                          notSelectedDraft.message,
                          'not_selected',
                        )
                      }
                    >
                      {copiedMessageKey === 'not_selected' ? (
                        <Check className="size-3 text-evidence-solid" />
                      ) : (
                        <Copy className="size-3" />
                      )}
                      <span>
                        {copiedMessageKey === 'not_selected' ? 'Copied' : 'Copy'}
                      </span>
                    </Button>
                  </div>
                  <pre className="whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-foreground">
                    {notSelectedDraft.message}
                  </pre>
                </div>
              )}
            </div>
          </article>

          {/* SVG / CSS Impact Map Strip */}
          <ImpactMapStrip
            nodes={impactNodes}
            candidateKey={selectedRecord.id}
          />
        </div>
      </div>

      {/* Single Inline Collapsible Inspection Drawer Panel (closed by default) */}
      <InspectionDrawers
        scorecard={scorecard}
        record={selectedRecord}
        evaluation={selectedRanked}
        effectiveWeights={effectiveWeights}
        weightsOverride={weightsOverride}
        calibrationPairs={calibrationPairs}
        calibrationPicks={calibrationPicks}
        calibrationCandidates={calibrationCandidates}
        calibrationResult={calibrationResult}
        baselineFitById={baselineFitById}
        candidateTraces={candidateTracesForDrawer}
        activeDrawer={activeDrawer}
        onSelectDrawer={setActiveDrawer}
        onSetWeightsOverride={setWeightsOverride}
        onSetCalibrationPicks={setCalibrationPicks}
        onResetCalibration={resetCalibration}
      />

      {/* Secondary Global Pool Tabs (Spec §7: closed by default) */}
      <section
        data-testid="global-pool-tabs"
        className="flex flex-col gap-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/80 bg-card px-4 py-3 shadow-card">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
              Global Pool
            </span>
            <div className="inline-flex flex-wrap items-center gap-1 rounded-2xl border border-border/80 bg-surface-subtle p-1 sm:rounded-full">
              <button
                type="button"
                data-testid="global-tab-pool-diagnostics"
                aria-expanded={activePoolTab === 'diagnostics'}
                onClick={() =>
                  setActivePoolTab((prev) =>
                    prev === 'diagnostics' ? null : 'diagnostics',
                  )
                }
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-medium transition-all ${
                  activePoolTab === 'diagnostics'
                    ? 'bg-card font-semibold text-primary shadow-pill-active'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <BarChart3 className="size-3.5" />
                <span>Pool Diagnostics</span>
              </button>
              <button
                type="button"
                data-testid="global-tab-eval"
                aria-expanded={activePoolTab === 'eval'}
                onClick={() =>
                  setActivePoolTab((prev) => (prev === 'eval' ? null : 'eval'))
                }
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-medium transition-all ${
                  activePoolTab === 'eval'
                    ? 'bg-card font-semibold text-primary shadow-pill-active'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <FlaskConical className="size-3.5" />
                <span>Eval</span>
              </button>
            </div>
          </div>
          {poolDiagnostics.poolSize >= 1 && (
            <Button
              size="xs"
              variant="ghost"
              data-testid="review-goto-posting-rewrite"
              onClick={() => setActiveStep('posting')}
              className="text-primary hover:bg-accent"
            >
              <span>Diagnose &amp; Rewrite in Posting Studio</span>
              <ArrowRight className="size-3.5" />
            </Button>
          )}
        </div>

        {activePoolTab === 'diagnostics' && (
          <div
            data-testid="global-panel-pool-diagnostics"
            className="pl-stage-enter space-y-3"
          >
            <PoolDiagnosticsPanel
              diagnostics={poolDiagnostics}
              calibrated={weightsOverride !== null}
            />
            {poolDiagnostics.poolSize >= 1 && (
              <div className="flex justify-end">
                <Button
                  size="sm"
                  data-testid="pool-panel-goto-posting-btn"
                  onClick={() => setActiveStep('posting')}
                >
                  <span>Diagnose &amp; Rewrite in Posting Studio</span>
                  <ArrowRight className="size-3.5" />
                </Button>
              </div>
            )}
          </div>
        )}

        {activePoolTab === 'eval' && (
          <EvalPanel snapshot={RECORDED_EVAL_SNAPSHOT} />
        )}
      </section>

      <div
        data-testid="review-next-step-bar"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/80 bg-card px-5 py-3.5 shadow-card"
      >
        <p className="text-xs text-muted-foreground">
          Ready to share? Package top picks, flip questions, and compare card
          into a zero-PII Hiring Manager Brief.
        </p>
        <Button
          size="sm"
          data-testid="review-goto-brief-btn"
          onClick={() => setActiveStep('brief')}
        >
          <span>Open Hiring Manager Brief</span>
          <ArrowRight className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}
