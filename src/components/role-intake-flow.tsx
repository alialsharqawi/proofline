'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react';
import { TraceBadge } from '@/components/trace-badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import type { ApiEnvelope } from '@/lib/api/envelope';
import { useElapsedSeconds } from '@/lib/client/use-elapsed-seconds';
import {
  deriveConflictTopic,
  extractConfirmedConstraints,
  formatRoleFamilyLabel,
} from '@/lib/engine/intake-display';
import type {
  Criterion,
  HealthData,
  Intake,
  Scorecard,
} from '@/lib/schemas';
import { useProoflineStore } from '@/store/use-proofline-store';

type RoleIntakeFlowProps = {
  health: HealthData | null;
};

const SENIORITY_LABELS: Record<Intake['seniority'], string> = {
  junior: 'Junior',
  mid: 'Mid-level',
  senior: 'Senior',
  staff_plus: 'Staff+',
};

const SOURCE_LABELS: Record<Criterion['source'], string> = {
  jd: 'JD',
  hm_notes: 'HM Notes',
  framing_answer: 'Framing Q',
};

function IntakeSkeletonCard() {
  return (
    <Card
      aria-busy="true"
      aria-label="Loading Intake Reality-Check"
      data-testid="intake-skeleton"
      className="pl-stage-enter border border-border bg-card shadow-[0_1px_2px_rgba(22,24,26,0.04)] ring-0"
    >
      <CardHeader className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="h-5 w-48 animate-pulse rounded bg-muted" />
          <div className="h-5 w-28 animate-pulse rounded-full bg-muted" />
          <div className="h-5 w-24 animate-pulse rounded-full bg-muted" />
        </div>
        <div className="h-3.5 w-3/4 animate-pulse rounded bg-muted/80" />
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="h-20 w-full animate-pulse rounded-lg border border-border bg-surface-subtle" />
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-2.5">
            <div className="h-4 w-44 animate-pulse rounded bg-muted" />
            <div className="h-24 animate-pulse rounded-lg border border-border bg-surface-subtle" />
            <div className="h-24 animate-pulse rounded-lg border border-border bg-surface-subtle" />
          </div>
          <div className="space-y-2.5">
            <div className="h-4 w-36 animate-pulse rounded bg-muted" />
            <div className="h-24 animate-pulse rounded-lg border border-border bg-surface-subtle" />
            <div className="h-24 animate-pulse rounded-lg border border-border bg-surface-subtle" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function ScorecardSkeletonCard() {
  return (
    <Card
      aria-busy="true"
      aria-label="Loading Anchored Scorecard"
      data-testid="scorecard-skeleton"
      className="pl-stage-enter border border-border bg-card shadow-[0_1px_2px_rgba(22,24,26,0.04)] ring-0"
    >
      <CardHeader className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="h-5 w-56 animate-pulse rounded bg-muted" />
          <div className="h-5 w-24 animate-pulse rounded-full bg-muted" />
        </div>
        <div className="h-3.5 w-2/3 animate-pulse rounded bg-muted/80" />
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="h-16 w-full animate-pulse rounded-lg border border-border bg-surface-subtle" />
        <div className="h-16 w-full animate-pulse rounded-lg border border-border bg-surface-subtle" />
        <div className="h-16 w-full animate-pulse rounded-lg border border-border bg-surface-subtle" />
        <div className="h-16 w-full animate-pulse rounded-lg border border-border bg-surface-subtle" />
      </CardContent>
    </Card>
  );
}

export function RoleIntakeFlow({ health }: RoleIntakeFlowProps) {
  const {
    jd,
    hmNotes,
    intake,
    framingAnswers,
    scorecard,
    traces,
    setJd,
    setHmNotes,
    loadRoleFixture,
    setIntake,
    setFramingAnswer,
    setScorecard,
    updateScorecardMeta,
    updateCriterion,
    addCriterion,
    removeCriterion,
    updateImpactNode,
    normalizeDraftScorecard,
    lockScorecard,
    unlockScorecard,
    resetRole,
    setActiveStep,
  } = useProoflineStore();

  const [intakeLoading, setIntakeLoading] = useState(false);
  const [intakeError, setIntakeError] = useState<string | null>(null);
  const [scorecardLoading, setScorecardLoading] = useState(false);
  const [scorecardError, setScorecardError] = useState<string | null>(null);
  const [expandedAnchors, setExpandedAnchors] = useState<
    Record<string, boolean>
  >({});

  const intakeElapsed = useElapsedSeconds(intakeLoading);
  const scorecardElapsed = useElapsedSeconds(scorecardLoading);

  const liveDisabled = health !== null && !health.keyConfigured;
  const isLocked = Boolean(scorecard?.lockedAt);
  const latestIntakeTrace = [...traces]
    .reverse()
    .find((t) => t.stage === 'intake');
  const latestScorecardTrace = [...traces]
    .reverse()
    .find((t) => t.stage === 'scorecard');

  async function runIntake() {
    if (jd.trim().length < 50) {
      setIntakeError('Enter a job description of at least 50 characters.');
      return;
    }
    setIntakeLoading(true);
    setIntakeError(null);
    setScorecardError(null);

    try {
      const res = await fetch('/api/intake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jd: jd.trim(),
          hmNotes: hmNotes.trim().length > 0 ? hmNotes.trim() : null,
        }),
      });
      const body = (await res.json()) as ApiEnvelope<Intake>;
      if (!body.ok) {
        setIntakeError(`[${body.error.code}] ${body.error.message}`);
        return;
      }
      setIntake(body.data, body.trace);
    } catch {
      setIntakeError('Network error while calling /api/intake. Please retry.');
    } finally {
      setIntakeLoading(false);
    }
  }

  async function generateScorecard() {
    if (!intake) return;
    setScorecardLoading(true);
    setScorecardError(null);

    try {
      const answers = intake.framingQuestions.map((q) => ({
        id: q.id,
        answer: framingAnswers[q.id] ?? q.recommendedOption,
      }));

      const res = await fetch('/api/scorecard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jd: jd.trim(),
          hmNotes: hmNotes.trim().length > 0 ? hmNotes.trim() : null,
          intake,
          answers,
        }),
      });
      const body = (await res.json()) as ApiEnvelope<Scorecard>;
      if (!body.ok) {
        setScorecardError(`[${body.error.code}] ${body.error.message}`);
        return;
      }
      setScorecard(body.data, body.trace);
      setExpandedAnchors({});
    } catch {
      setScorecardError(
        'Network error while calling /api/scorecard. Please retry.',
      );
    } finally {
      setScorecardLoading(false);
    }
  }

  function toggleAnchors(criterionId: string) {
    setExpandedAnchors((prev) => ({
      ...prev,
      [criterionId]: !prev[criterionId],
    }));
  }

  function toggleNodeCriterion(nodeId: string, criterionId: string) {
    if (!scorecard || isLocked) return;
    const node = scorecard.impactNodes.find((n) => n.id === nodeId);
    if (!node) return;
    const exists = node.criterionIds.includes(criterionId);
    if (exists) {
      if (node.criterionIds.length <= 1) return;
      updateImpactNode(nodeId, {
        criterionIds: node.criterionIds.filter((id) => id !== criterionId),
      });
    } else if (node.criterionIds.length < 3) {
      updateImpactNode(nodeId, {
        criterionIds: [...node.criterionIds, criterionId],
      });
    }
  }

  const weightSum = scorecard
    ? scorecard.criteria.reduce((sum, c) => sum + c.weight, 0)
    : 0;
  const dealbreakerCount = scorecard
    ? scorecard.criteria.filter((c) => c.dealbreaker).length
    : 0;
  const hasInvalidNonGateZero = scorecard
    ? scorecard.criteria.some((c) => !c.dealbreaker && c.weight === 0)
    : false;
  const needsNormalization = weightSum !== 100 || hasInvalidNonGateZero;
  const confirmedConstraints = extractConfirmedConstraints({
    hmNotes,
    scorecard,
  });

  return (
    <div className="flex flex-col gap-6">
      {/* Step 1: Role Input */}
      <Card className="border border-border bg-card shadow-[0_1px_2px_rgba(22,24,26,0.04)] ring-0">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="outline"
                className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground"
              >
                Input
              </Badge>
              <CardTitle className="text-lg">
                Job Description &amp; Hiring Manager Notes
              </CardTitle>
            </div>
            <CardDescription>
              Paste the JD and any messy Slack/intake notes. Proofline checks
              for contradictions, vague buzzwords, and unicorn traps before
              building your rubric.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={loadRoleFixture}
              disabled={intakeLoading || scorecardLoading}
            >
              <Sparkles className="size-3.5" />
              Load Lanternfield fixture
            </Button>
            {(jd.length > 0 || hmNotes.length > 0 || intake || scorecard) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={resetRole}
                disabled={intakeLoading || scorecardLoading}
              >
                Clear
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs">
                <label
                  htmlFor="jd-input"
                  className="font-medium text-foreground"
                >
                  Job Description <span className="text-destructive">*</span>
                </label>
                <span className="font-mono text-muted-foreground">
                  {jd.length.toLocaleString()} / 12,000
                </span>
              </div>
              <Textarea
                id="jd-input"
                rows={11}
                maxLength={12_000}
                placeholder="Paste the job description here (minimum 50 characters)..."
                value={jd}
                onChange={(e) => setJd(e.target.value)}
                disabled={isLocked}
                className="font-sans text-sm leading-relaxed"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs">
                <label
                  htmlFor="hm-notes-input"
                  className="font-medium text-foreground"
                >
                  Hiring Manager Notes{' '}
                  <span className="text-muted-foreground">(optional)</span>
                </label>
                <span className="font-mono text-muted-foreground">
                  {hmNotes.length.toLocaleString()} / 6,000
                </span>
              </div>
              <Textarea
                id="hm-notes-input"
                rows={11}
                maxLength={6_000}
                placeholder="Optional Slack dump or calibration notes — e.g. what actually matters vs. boilerplate in the JD, real dealbreakers, timezone overlap..."
                value={hmNotes}
                onChange={(e) => setHmNotes(e.target.value)}
                disabled={isLocked}
                className="font-sans text-sm leading-relaxed"
              />
            </div>
          </div>

          <Alert className="border-border bg-surface-subtle">
            <AlertTitle className="text-xs font-semibold text-foreground">
              Privacy notice (Google AI Studio)
            </AlertTitle>
            <AlertDescription className="text-xs leading-relaxed text-muted-foreground">
              Live AI calls are sent to Google AI Studio under its tier
              policies. Use fictional roles and synthetic resumes—do not paste
              real personal data or private candidate resumes.
            </AlertDescription>
          </Alert>

          {intakeError && (
            <Alert className="border-gate-border bg-gate text-gate-ink">
              <AlertTitle className="text-gate-ink">
                Intake Reality-Check failed
              </AlertTitle>
              <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-gate-ink/90">
                <span>{intakeError}</span>
                <Button
                  size="xs"
                  variant="outline"
                  className="border-gate-border bg-card text-gate-ink hover:bg-gate"
                  onClick={() => void runIntake()}
                  disabled={intakeLoading || liveDisabled}
                >
                  Retry
                </Button>
              </AlertDescription>
            </Alert>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <Button
                onClick={() => void runIntake()}
                disabled={
                  intakeLoading ||
                  scorecardLoading ||
                  liveDisabled ||
                  isLocked ||
                  jd.trim().length < 50
                }
                title={
                  liveDisabled
                    ? 'Set GOOGLE_GENERATIVE_AI_API_KEY to enable live AI calls.'
                    : undefined
                }
              >
                {intakeLoading ? (
                  <>
                    <RefreshCw className="size-4 animate-spin" />
                    <span className="tabular-nums">
                      Running Reality-Check… {intakeElapsed}s
                    </span>
                  </>
                ) : intake ? (
                  'Re-run Intake Reality-Check'
                ) : (
                  'Run Intake Reality-Check'
                )}
              </Button>
              {liveDisabled && (
                <span className="text-xs text-muted-foreground">
                  Live AI disabled (no <code>GOOGLE_GENERATIVE_AI_API_KEY</code>
                  ).
                </span>
              )}
              {isLocked && (
                <span className="text-xs text-muted-foreground">
                  Unlock the scorecard below to edit inputs or re-run intake.
                </span>
              )}
            </div>
            <TraceBadge trace={latestIntakeTrace} />
          </div>
        </CardContent>
      </Card>

      {/* Step 2: Reality-Check Card + 3 Framing Questions */}
      {intakeLoading && !intake && <IntakeSkeletonCard />}
      {intake && (
        <Card className="pl-stage-enter border border-border bg-card shadow-[0_1px_2px_rgba(22,24,26,0.04)] ring-0">
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant="outline"
                  className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground"
                >
                  Analysis
                </Badge>
                <CardTitle className="text-lg">
                  Intake Reality-Check
                </CardTitle>
                <Badge variant="default">{intake.roleTitle}</Badge>
                <Badge variant="secondary">
                  {SENIORITY_LABELS[intake.seniority]}
                </Badge>
                <Badge variant="outline" className="font-sans text-xs">
                  {formatRoleFamilyLabel(intake.roleFamily)}
                </Badge>
              </div>
              <CardDescription className="mt-1">
                Review detected contradictions, vague claims, and unicorn
                signals, then answer the 3 framing questions before generating
                your anchored scorecard.
              </CardDescription>
            </div>
          </CardHeader>

          <CardContent className="flex flex-col gap-6">
            {/* Unicorn Alert */}
            {intake.unicornAlert.triggered ? (
              <div
                data-testid="unicorn-alert"
                className="rounded-lg border border-unicorn-border bg-unicorn p-4 text-unicorn-ink"
              >
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <AlertTriangle className="size-4 text-unicorn-solid" />
                  <span>Unicorn Alert Triggered</span>
                </div>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed">
                  {intake.unicornAlert.reasons.map((reason, idx) => (
                    <li key={idx}>{reason}</li>
                  ))}
                </ul>
                {intake.unicornAlert.relaxSuggestion && (
                  <p className="mt-2.5 rounded-md border border-unicorn-border/80 bg-card px-3 py-2 text-xs font-medium text-foreground">
                    Suggested relaxation: {intake.unicornAlert.relaxSuggestion}
                  </p>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-lg border border-evidence-border bg-evidence px-3 py-2 text-xs text-evidence-ink">
                <Check className="size-3.5 text-evidence-solid" />
                <span>No Unicorn Alert triggered for this role specification.</span>
              </div>
            )}

            {/* Conflicts & Vague Claims */}
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                    <ShieldAlert className="size-4 text-gate-solid" />
                    JD vs. Reality Conflicts ({intake.conflicts.length})
                  </h3>
                </div>
                {intake.conflicts.length === 0 ? (
                  <p className="rounded-lg border border-border bg-surface-subtle p-3 text-xs text-muted-foreground">
                    No direct conflicts detected between the JD and hiring
                    manager notes.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {intake.conflicts.map((conflict, idx) => (
                      <div
                        key={idx}
                        data-testid="intake-conflict"
                        className="rounded-lg border border-border bg-surface-subtle p-3.5 text-xs"
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <span className="font-semibold text-foreground">
                            {deriveConflictTopic(conflict, idx)}
                          </span>
                          <Badge
                            variant="outline"
                            className={`text-xs uppercase tracking-wider ${
                              conflict.severity === 'high'
                                ? 'border-gate-border bg-gate text-gate-ink'
                                : conflict.severity === 'medium'
                                  ? 'border-conflict-border bg-conflict text-conflict-ink'
                                  : 'border-border bg-card text-muted-foreground'
                            }`}
                          >
                            {conflict.severity}
                          </Badge>
                        </div>
                        <p className="leading-relaxed text-muted-foreground">
                          <span className="font-medium text-foreground">
                            JD says:
                          </span>{' '}
                          {conflict.jdSays}
                        </p>
                        <p className="mt-1 leading-relaxed text-muted-foreground">
                          <span className="font-medium text-foreground">
                            Reality:
                          </span>{' '}
                          {conflict.realitySays}
                        </p>
                        <p className="mt-2.5 rounded-md border border-primary/20 border-l-[3px] border-l-primary bg-accent/40 px-2.5 py-2 leading-relaxed text-foreground">
                          <span className="font-semibold text-primary">
                            Resolution:
                          </span>{' '}
                          {conflict.suggestedResolution}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2.5">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                  <AlertTriangle className="size-4 text-conflict-solid" />
                  Vague Claims ({intake.vagueClaims.length})
                </h3>
                {intake.vagueClaims.length === 0 ? (
                  <p className="rounded-lg border border-border bg-surface-subtle p-3 text-xs text-muted-foreground">
                    No vague buzzwords flagged in this JD.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {intake.vagueClaims.map((claim, idx) => (
                      <div
                        key={idx}
                        className="rounded-lg border border-border bg-surface-subtle p-3.5 text-xs"
                      >
                        <div className="font-semibold text-foreground">
                          &ldquo;{claim.phrase}&rdquo;
                        </div>
                        <p className="mt-1 leading-relaxed text-muted-foreground">
                          {claim.whyVague}
                        </p>
                        <p className="mt-2 border-t border-border pt-2 leading-relaxed text-foreground">
                          <span className="font-medium">Sharper rewrite:</span>{' '}
                          {claim.sharperRewrite}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                <div
                  data-testid="confirmed-constraints"
                  className="mt-1.5 flex flex-col gap-2"
                >
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                    <ShieldCheck className="size-4 text-primary" />
                    Confirmed Constraints &amp; Explicit Dealbreakers (
                    {confirmedConstraints.length})
                  </h3>
                  {confirmedConstraints.length === 0 ? (
                    <p className="rounded-lg border border-border bg-surface-subtle p-3 text-xs text-muted-foreground">
                      No explicit non-conflicting constraints extracted from
                      hiring manager notes yet.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {confirmedConstraints.map((item, idx) => (
                        <div
                          key={idx}
                          className={`rounded-lg border p-3 text-xs ${
                            item.kind === 'dealbreaker'
                              ? 'border-gate-border bg-gate/55'
                              : 'border-evidence-border bg-evidence/45'
                          }`}
                        >
                          <div className="mb-1 flex items-center gap-2">
                            <Badge
                              variant="outline"
                              className={`text-xs uppercase tracking-wider ${
                                item.kind === 'dealbreaker'
                                  ? 'border-gate-border bg-card text-gate-ink'
                                  : 'border-evidence-border bg-card text-evidence-ink'
                              }`}
                            >
                              {item.kind === 'dealbreaker'
                                ? 'Dealbreaker'
                                : 'Constraint'}
                            </Badge>
                          </div>
                          <p className="leading-relaxed text-foreground">
                            {item.label}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* 3 Framing Questions */}
            <div className="flex flex-col gap-3 border-t border-border pt-5">
              <div>
                <h3 className="text-sm font-semibold">
                  3 Framing Questions (recommended defaults pre-selected)
                </h3>
                <p className="text-xs text-muted-foreground">
                  Confirm how Proofline should weight trade-offs and dealbreaker
                  gates when generating your scorecard.
                </p>
              </div>

              <div className="grid gap-3 md:grid-cols-3">
                {intake.framingQuestions.map((q, idx) => {
                  const selected = framingAnswers[q.id] ?? q.recommendedOption;
                  return (
                    <div
                      key={q.id}
                      className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-surface-subtle p-3.5"
                    >
                      <div>
                        <div className="font-mono text-xs tabular-nums text-muted-foreground">
                          Question {idx + 1} · {q.id}
                        </div>
                        <p className="mt-1 text-sm font-medium leading-snug text-foreground">
                          {q.question}
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                          {q.whyItMatters}
                        </p>
                      </div>

                      <div
                        role="radiogroup"
                        aria-label={q.question}
                        className="flex flex-col gap-1.5"
                      >
                        {q.options.map((option) => {
                          const isSelected = selected === option;
                          const isRec = option === q.recommendedOption;
                          return (
                            <button
                              key={option}
                              type="button"
                              role="radio"
                              aria-checked={isSelected}
                              disabled={isLocked}
                              onClick={() => setFramingAnswer(q.id, option)}
                              className={`flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-xs transition-all ${
                                isSelected
                                  ? 'border-primary bg-accent/70 font-semibold text-accent-foreground shadow-[0_1px_2px_rgba(19,78,74,0.08)]'
                                  : 'border-border bg-card text-muted-foreground hover:border-border/90 hover:bg-muted/60 hover:text-foreground'
                              } disabled:cursor-not-allowed disabled:opacity-60`}
                            >
                              <span>{option}</span>
                              {isRec && (
                                <Badge
                                  variant="secondary"
                                  className="shrink-0 bg-muted text-xs text-foreground"
                                >
                                  Rec
                                </Badge>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {scorecardError && (
                <Alert className="border-gate-border bg-gate text-gate-ink">
                  <AlertTitle className="text-gate-ink">
                    Scorecard generation failed
                  </AlertTitle>
                  <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-gate-ink/90">
                    <span>{scorecardError}</span>
                    <Button
                      size="xs"
                      variant="outline"
                      className="border-gate-border bg-card text-gate-ink hover:bg-gate"
                      onClick={() => void generateScorecard()}
                      disabled={scorecardLoading || liveDisabled}
                    >
                      Retry
                    </Button>
                  </AlertDescription>
                </Alert>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <Button
                  onClick={() => void generateScorecard()}
                  disabled={scorecardLoading || liveDisabled || isLocked}
                >
                  {scorecardLoading ? (
                    <>
                      <RefreshCw className="size-4 animate-spin" />
                      <span className="tabular-nums">
                        Generating Anchored Scorecard… {scorecardElapsed}s
                      </span>
                    </>
                  ) : scorecard ? (
                    'Regenerate Scorecard'
                  ) : (
                    'Generate Anchored Scorecard'
                  )}
                </Button>
                <TraceBadge trace={latestScorecardTrace} />
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 3: Scorecard Editor & Lock */}
      {scorecardLoading && !scorecard && <ScorecardSkeletonCard />}
      {scorecard && (
        <Card
          className={`pl-stage-enter border bg-card shadow-[0_1px_2px_rgba(22,24,26,0.04)] ring-0 ${
            isLocked ? 'border-evidence-border' : 'border-border'
          }`}
        >
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant="outline"
                  className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground"
                >
                  Rubric Lock
                </Badge>
                <CardTitle className="text-lg">
                  Anchored Scorecard &amp; Impact Nodes
                </CardTitle>
                {isLocked ? (
                  <Badge className="border border-evidence-border bg-evidence text-evidence-ink">
                    <Lock className="mr-1 size-3 text-evidence-solid" />
                    Locked
                  </Badge>
                ) : (
                  <Badge variant="secondary">Draft · Unlocked</Badge>
                )}
              </div>
              <CardDescription>
                Adjust weights, dealbreaker gates (max 3), and anchors (0–3
                collapsed by default). Locking computes the canonical SHA-256
                hash and unlocks Posting and Screen.
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="outline"
                className={`font-mono text-xs tabular-nums ${
                  needsNormalization
                    ? 'border-gate-border bg-gate text-gate-ink'
                    : 'border-evidence-border bg-evidence text-evidence-ink'
                }`}
              >
                Weight sum: {weightSum} / 100
              </Badge>
              <Badge variant="outline" className="font-mono text-xs tabular-nums">
                Gates: {dealbreakerCount} / 3
              </Badge>
              {!isLocked && needsNormalization && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={normalizeDraftScorecard}
                >
                  Normalize to 100
                </Button>
              )}
            </div>
          </CardHeader>

          <CardContent className="flex flex-col gap-5">
            {/* Summary + Top Priorities */}
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface-subtle p-3.5">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="scorecard-summary"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Role Success Summary
                </label>
                <input
                  id="scorecard-summary"
                  type="text"
                  value={scorecard.summary}
                  maxLength={300}
                  disabled={isLocked}
                  onChange={(e) =>
                    updateScorecardMeta({ summary: e.target.value })
                  }
                  className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-sm disabled:opacity-70"
                />
              </div>

              <div className="flex flex-col justify-center gap-1">
                <span className="text-xs font-medium text-muted-foreground">
                  Top 3 Priorities
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {scorecard.topPriorities.map((cid) => {
                    const crit = scorecard.criteria.find((c) => c.id === cid);
                    if (!crit) return null;
                    return (
                      <Badge key={cid} variant="secondary" className="text-xs">
                        {crit.id} · {crit.name} ({crit.weight})
                      </Badge>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Criteria Table/Rows */}
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">
                  Scoring Criteria ({scorecard.criteria.length} / 8)
                </h3>
                {!isLocked && scorecard.criteria.length < 8 && (
                  <Button size="xs" variant="outline" onClick={addCriterion}>
                    <Plus className="size-3.5" />
                    Add criterion
                  </Button>
                )}
              </div>

              {scorecard.criteria.map((criterion) => {
                const anchorsOpen = Boolean(expandedAnchors[criterion.id]);
                const dealbreakerBlocked =
                  !criterion.dealbreaker && dealbreakerCount >= 3;

                return (
                  <div
                    key={criterion.id}
                    data-testid={`criterion-row-${criterion.id}`}
                    className="rounded-lg border border-border bg-card p-3.5"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
                      <div className="flex w-full min-w-0 flex-col gap-1.5 sm:min-w-[240px] sm:flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge
                            variant="outline"
                            className="font-mono text-xs"
                          >
                            {criterion.id}
                          </Badge>
                          <input
                            type="text"
                            aria-label={`${criterion.id} name`}
                            value={criterion.name}
                            maxLength={60}
                            disabled={isLocked}
                            onChange={(e) =>
                              updateCriterion(criterion.id, {
                                name: e.target.value,
                              })
                            }
                            className="min-w-[140px] flex-1 rounded-md border border-transparent bg-transparent px-1.5 py-0.5 text-sm font-semibold hover:border-border focus:border-input focus:bg-background focus:outline-none disabled:opacity-80"
                          />
                          <Badge
                            variant="outline"
                            className="text-xs text-muted-foreground"
                          >
                            {SOURCE_LABELS[criterion.source]}
                          </Badge>
                        </div>

                        <input
                          type="text"
                          aria-label={`${criterion.id} description`}
                          value={criterion.description}
                          maxLength={240}
                          disabled={isLocked}
                          onChange={(e) =>
                            updateCriterion(criterion.id, {
                              description: e.target.value,
                            })
                          }
                          className="w-full rounded-md border border-transparent bg-transparent px-1.5 py-0.5 text-xs text-muted-foreground hover:border-border focus:border-input focus:bg-background focus:text-foreground focus:outline-none disabled:opacity-80"
                        />
                      </div>

                      {/* Controls: priority, dealbreaker gate, gateMin, weight, remove */}
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label={`${criterion.id} priority`}
                          value={criterion.priority}
                          disabled={isLocked || criterion.dealbreaker}
                          onChange={(e) =>
                            updateCriterion(criterion.id, {
                              priority: e.target.value as 'must' | 'nice',
                            })
                          }
                          className="h-7 rounded-md border border-input bg-background px-2 text-xs disabled:opacity-60"
                        >
                          <option value="must">Must</option>
                          <option value="nice">Nice</option>
                        </select>

                        <label
                          className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs ${
                            criterion.dealbreaker
                              ? 'border-gate-border bg-gate font-medium text-gate-ink'
                              : 'border-input bg-card text-muted-foreground'
                          } ${isLocked || dealbreakerBlocked ? 'opacity-60' : 'cursor-pointer'}`}
                          title={
                            dealbreakerBlocked
                              ? 'Maximum 3 dealbreaker gates allowed.'
                              : 'Dealbreaker gate (forces priority to must)'
                          }
                        >
                          <input
                            type="checkbox"
                            checked={criterion.dealbreaker}
                            disabled={isLocked || dealbreakerBlocked}
                            onChange={(e) =>
                              updateCriterion(criterion.id, {
                                dealbreaker: e.target.checked,
                              })
                            }
                            className="accent-gate-solid"
                          />
                          Gate
                        </label>

                        {criterion.dealbreaker && (
                          <select
                            aria-label={`${criterion.id} gate minimum score`}
                            value={criterion.gateMin}
                            disabled={isLocked}
                            onChange={(e) =>
                              updateCriterion(criterion.id, {
                                gateMin: Number(e.target.value),
                              })
                            }
                            className="h-7 rounded-md border border-input bg-background px-2 text-xs disabled:opacity-60"
                            title="Minimum score (1–3) required to pass this dealbreaker gate"
                          >
                            <option value={1}>min ≥ 1</option>
                            <option value={2}>min ≥ 2</option>
                            <option value={3}>min ≥ 3</option>
                          </select>
                        )}

                        <div className="flex items-center gap-1">
                          <label
                            htmlFor={`weight-${criterion.id}`}
                            className="text-xs text-muted-foreground"
                          >
                            Wt
                          </label>
                          <input
                            id={`weight-${criterion.id}`}
                            type="number"
                            min={criterion.dealbreaker ? 0 : 1}
                            max={60}
                            value={criterion.weight}
                            disabled={isLocked}
                            onChange={(e) => {
                              const parsed = Number(e.target.value);
                              updateCriterion(criterion.id, {
                                weight: Number.isFinite(parsed) ? parsed : 0,
                              });
                            }}
                            className="h-7 w-14 rounded-md border border-input bg-background px-2 text-right font-mono text-xs disabled:opacity-60"
                          />
                        </div>

                        {criterion.dealbreaker && criterion.weight === 0 && (
                          <Badge variant="outline" className="text-xs">
                            Pure gate
                          </Badge>
                        )}

                        {!isLocked && scorecard.criteria.length > 4 && (
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            onClick={() => removeCriterion(criterion.id)}
                            aria-label={`Remove ${criterion.id}`}
                            title="Remove criterion"
                          >
                            <Trash2 className="size-3.5 text-muted-foreground" />
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* Collapsed Anchors Disclosure (0-3) */}
                    <div className="mt-2.5 border-t pt-2">
                      <button
                        type="button"
                        onClick={() => toggleAnchors(criterion.id)}
                        aria-expanded={anchorsOpen}
                        className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                      >
                        {anchorsOpen ? (
                          <ChevronDown className="size-3.5" />
                        ) : (
                          <ChevronRight className="size-3.5" />
                        )}
                        Behavioral anchors (0–3)
                      </button>

                      {anchorsOpen && (
                        <div className="pl-stage-enter mt-2 grid gap-2 sm:grid-cols-2">
                          {(['a0', 'a1', 'a2', 'a3'] as const).map(
                            (anchorKey, level) => (
                              <div
                                key={anchorKey}
                                className="flex flex-col gap-1 rounded-md border border-border bg-surface-subtle p-2"
                              >
                                <label
                                  htmlFor={`${criterion.id}-${anchorKey}`}
                                  className="font-mono text-xs font-semibold tabular-nums text-primary"
                                >
                                  Score {level}
                                </label>
                                <input
                                  id={`${criterion.id}-${anchorKey}`}
                                  type="text"
                                  maxLength={160}
                                  disabled={isLocked}
                                  value={criterion.anchors[anchorKey]}
                                  onChange={(e) =>
                                    updateCriterion(criterion.id, {
                                      anchors: {
                                        ...criterion.anchors,
                                        [anchorKey]: e.target.value,
                                      },
                                    })
                                  }
                                  className="rounded border border-input bg-background px-2 py-1 text-xs disabled:opacity-70"
                                />
                              </div>
                            ),
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Impact Nodes */}
            <div className="flex flex-col gap-2.5 border-t pt-4">
              <div>
                <h3 className="text-sm font-semibold">
                  Business Workflow Impact Nodes ({scorecard.impactNodes.length})
                </h3>
                <p className="text-xs text-muted-foreground">
                  Maps each criterion to the workflows this role owns (used
                  later on the Review Impact Map with zero extra LLM calls).
                </p>
              </div>

              <div className="grid gap-2.5 md:grid-cols-2">
                {scorecard.impactNodes.map((node) => (
                  <div
                    key={node.id}
                    className="flex flex-col gap-2 rounded-lg border border-border bg-surface-subtle p-3"
                  >
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="font-mono text-xs">
                        {node.id}
                      </Badge>
                      <input
                        type="text"
                        aria-label={`${node.id} label`}
                        maxLength={40}
                        disabled={isLocked}
                        value={node.label}
                        onChange={(e) =>
                          updateImpactNode(node.id, { label: e.target.value })
                        }
                        className="flex-1 rounded border border-transparent bg-transparent px-1 text-sm font-medium focus:border-input focus:bg-background focus:outline-none disabled:opacity-80"
                      />
                    </div>
                    <input
                      type="text"
                      aria-label={`${node.id} workflow`}
                      maxLength={140}
                      disabled={isLocked}
                      value={node.workflow}
                      onChange={(e) =>
                        updateImpactNode(node.id, { workflow: e.target.value })
                      }
                      className="rounded border border-transparent bg-transparent px-1 text-xs text-muted-foreground focus:border-input focus:bg-background focus:text-foreground focus:outline-none disabled:opacity-80"
                    />
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {scorecard.criteria.map((c) => {
                        const active = node.criterionIds.includes(c.id);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            disabled={isLocked}
                            onClick={() => toggleNodeCriterion(node.id, c.id)}
                            className={`rounded-full border px-2 py-0.5 font-mono text-xs transition-colors ${
                              active
                                ? 'border-primary bg-primary text-primary-foreground'
                                : 'border-border bg-background text-muted-foreground hover:text-foreground'
                            } disabled:cursor-not-allowed disabled:opacity-70`}
                            title={`${c.id}: ${c.name}`}
                          >
                            {c.id}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Lock Bar */}
            <div
              className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4 ${
                isLocked
                  ? 'border-evidence-border bg-evidence/60'
                  : 'border-border bg-muted/70'
              }`}
            >
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                  {isLocked ? (
                    <>
                      <Lock className="size-4 text-evidence-solid" />
                      <span className="text-evidence-ink">
                        Scorecard locked — Posting &amp; Screen unlocked in parallel
                      </span>
                    </>
                  ) : (
                    <>
                      <Unlock className="size-4 text-muted-foreground" />
                      <span>Ready to lock scorecard</span>
                    </>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums text-muted-foreground">
                  <span data-testid="scorecard-hash">
                    sha256: {scorecard.hash.slice(0, 16)}…
                  </span>
                  {scorecard.lockedAt && (
                    <span>
                      · locked {new Date(scorecard.lockedAt).toLocaleTimeString()}
                    </span>
                  )}
                </div>
                {!isLocked && needsNormalization && (
                  <p className="text-xs text-conflict-ink">
                    Locking will automatically renormalize weights to sum to 100
                    (and lift any non-gate 0s to ≥ 1).
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!isLocked ? (
                  <Button key="lock-scorecard-btn" onClick={() => void lockScorecard()}>
                    <Lock className="size-4" />
                    Lock Scorecard
                  </Button>
                ) : (
                  <>
                    <Button
                      key="unlock-scorecard-btn"
                      variant="outline"
                      onClick={unlockScorecard}
                    >
                      <Unlock className="size-4" />
                      Unlock to Edit
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => setActiveStep('posting')}
                    >
                      Open Posting
                      <ArrowRight className="size-4" />
                    </Button>
                    <Button onClick={() => setActiveStep('screen')}>
                      Continue to Screen
                      <ArrowRight className="size-4" />
                    </Button>
                  </>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
