'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  Lock,
  Sparkles,
} from 'lucide-react';
import { BriefStudio } from '@/components/brief/brief-studio';
import { PostingStudio } from '@/components/posting/posting-studio';
import { ReviewWorkbench } from '@/components/review/review-workbench';
import { RoleIntakeFlow } from '@/components/role-intake-flow';
import { ScreenBatchView } from '@/components/screen/screen-batch-view';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import type { ApiEnvelope } from '@/lib/api/envelope';
import type { HealthData } from '@/lib/schemas';
import {
  useProoflineStore,
  type WorkflowStep,
} from '@/store/use-proofline-store';

const STEPPER_ITEMS: Array<{
  id: Exclude<WorkflowStep, 'landing'>;
  label: string;
}> = [
  { id: 'role', label: 'Role' },
  { id: 'posting', label: 'Posting' },
  { id: 'screen', label: 'Screen' },
  { id: 'review', label: 'Review' },
  { id: 'brief', label: 'Brief' },
];

export function AppShell() {
  const {
    activeStep,
    scorecard,
    candidates,
    scoredCount,
    postingsScorecardHash,
    baselinePostings,
    rewrittenPostings,
    persistWarning,
    hasHydrated,
    setActiveStep,
    loadSampleDemo,
    setPersistWarning,
  } = useProoflineStore();

  const [health, setHealth] = useState<HealthData | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function fetchHealth() {
      try {
        const res = await fetch('/api/health');
        const body = (await res.json()) as ApiEnvelope<HealthData>;
        if (!cancelled && body.ok) {
          setHealth(body.data);
        }
      } catch {
        // Non-blocking status check; keep UI responsive even offline.
      }
    }
    void fetchHealth();
    return () => {
      cancelled = true;
    };
  }, []);

  const isLocked = Boolean(scorecard?.lockedAt);
  const hasPostingForScorecard =
    Boolean(scorecard?.hash) &&
    postingsScorecardHash === scorecard?.hash &&
    (Object.keys(baselinePostings).length > 0 ||
      Object.keys(rewrittenPostings).length > 0);

  function isStepEnabled(stepId: Exclude<WorkflowStep, 'landing'>): boolean {
    if (stepId === 'role') return true;
    if (stepId === 'posting' || stepId === 'screen') return isLocked;
    if (stepId === 'review' || stepId === 'brief') return scoredCount >= 1;
    return false;
  }

  function stepTooltip(stepId: Exclude<WorkflowStep, 'landing'>): string {
    if (stepId === 'role') return 'Intake reality-check and scorecard lock';
    if (stepId === 'posting' || stepId === 'screen') {
      return isLocked
        ? `Open ${stepId}`
        : 'Lock the scorecard in Role to unlock';
    }
    return scoredCount >= 1
      ? `Open ${stepId}`
      : 'Requires at least 1 scored candidate';
  }

  const displayedStep: WorkflowStep = !hasHydrated
    ? 'landing'
    : (activeStep === 'posting' || activeStep === 'screen') && !isLocked
      ? 'role'
      : (activeStep === 'review' || activeStep === 'brief') && scoredCount < 1
        ? isLocked
          ? 'screen'
          : 'role'
        : activeStep;

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      {/* Top Bar + 5-Stage Stepper */}
      <header className="sticky top-0 z-20 border-b border-border bg-card/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => setActiveStep('landing')}
            className="group flex items-center gap-2.5 text-left"
          >
            <span className="inline-flex size-8 items-center justify-center rounded-lg bg-primary font-mono text-xs font-bold text-primary-foreground shadow-[0_1px_2px_rgba(19,78,74,0.28)] transition-transform group-hover:scale-[1.04]">
              P
            </span>
            <div>
              <div className="text-sm font-bold leading-none tracking-tight text-foreground">
                Proofline
              </div>
              <div className="mt-1 text-[12.5px] font-medium text-muted-foreground">
                Evidence-backed hiring
              </div>
            </div>
          </button>

          <nav aria-label="Workflow steps" className="flex flex-wrap items-center gap-1">
            {STEPPER_ITEMS.map((item, idx) => {
              const enabled = isStepEnabled(item.id);
              const isActive = displayedStep === item.id;
              const isCompleted =
                (item.id === 'role' && isLocked) ||
                (item.id === 'posting' && hasPostingForScorecard) ||
                (item.id === 'screen' && scoredCount >= 1);

              return (
                <div key={item.id} className="flex items-center">
                  <button
                    type="button"
                    data-testid={`stepper-${item.id}`}
                    disabled={!enabled}
                    title={stepTooltip(item.id)}
                    onClick={() => setActiveStep(item.id)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors sm:px-3 ${
                      isActive
                        ? 'border-primary bg-primary text-primary-foreground'
                        : isCompleted
                          ? 'border-evidence-border bg-evidence text-evidence-ink hover:bg-evidence/80'
                          : enabled
                            ? 'border-transparent text-foreground hover:border-border hover:bg-muted'
                            : 'cursor-not-allowed border-transparent text-muted-foreground/65'
                    }`}
                  >
                    {isCompleted ? (
                      <CheckCircle2 className="size-3.5 text-evidence-solid" />
                    ) : !enabled ? (
                      <Lock className="size-3" />
                    ) : (
                      <span className="font-mono text-xs tabular-nums opacity-75">
                        {idx + 1}
                      </span>
                    )}
                    <span>{item.label}</span>
                  </button>
                  {idx < STEPPER_ITEMS.length - 1 && (
                    <span
                      aria-hidden="true"
                      className="mx-0.5 text-xs text-muted-foreground/45"
                    >
                      →
                    </span>
                  )}
                </div>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            {health && (
              <Badge
                variant="outline"
                className={
                  health.keyConfigured
                    ? 'border-evidence-border bg-evidence text-[12.5px] font-medium text-evidence-ink'
                    : 'border-duplicate-border bg-duplicate text-[12.5px] font-medium text-duplicate-ink'
                }
              >
                {health.keyConfigured ? 'Live AI Ready' : 'Offline Mode'}
              </Badge>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
        {persistWarning && (
          <Alert className="border-conflict-border bg-conflict text-conflict-ink">
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs text-conflict-ink">
              <span>{persistWarning}</span>
              <Button
                size="xs"
                variant="ghost"
                className="text-conflict-ink hover:bg-conflict-border/30"
                onClick={() => setPersistWarning(null)}
              >
                Dismiss
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {displayedStep === 'landing' && (
          <section className="pl-stage-enter mx-auto flex w-full max-w-4xl flex-col gap-7 py-6 sm:py-12">
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant="outline"
                  className="w-fit border-primary/30 bg-accent font-mono text-[12.5px] font-semibold text-accent-foreground"
                >
                  Proofline · Auditable Candidate Screening
                </Badge>
                <Badge
                  variant="outline"
                  className="w-fit border-border bg-card font-mono text-[12.5px] text-muted-foreground"
                >
                  LLMs extract · TypeScript scores
                </Badge>
              </div>
              <h1 className="text-balance text-3xl font-bold leading-[1.08] tracking-tight text-foreground sm:text-[2.75rem]">
                Don&apos;t just shortlist talent.{' '}
                <span className="text-primary sm:block">
                  Build the case for the hire.
                </span>
              </h1>

              {/* 3-line narrative strip */}
              <div className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_3px_rgba(17,19,21,0.05)]">
                {[
                  {
                    num: '01',
                    lead: 'Three identical claims.',
                    body: 'Three resumes all claim “Built AI automations”—so Proofline verifies quotes verbatim, tests entailment blind, and checks public artifacts.',
                  },
                  {
                    num: '02',
                    lead: 'Reality-check before screening.',
                    body: 'Compare your JD against hiring manager notes to catch office/tenure contradictions, vague buzzwords, and unicorn traps upfront.',
                  },
                  {
                    num: '03',
                    lead: 'Deterministic, auditable math.',
                    body: 'Lock an anchored scorecard with weight-0 dealbreaker gates and a SHA-256 hash to unlock Posting, Screen, Review, and Brief.',
                  },
                ].map((item) => (
                  <div
                    key={item.num}
                    className="flex items-start gap-3.5 px-5 py-3.5 text-sm leading-relaxed text-muted-foreground"
                  >
                    <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-accent font-mono text-xs font-bold text-primary">
                      {item.num}
                    </span>
                    <p>
                      <strong className="font-semibold text-foreground">
                        {item.lead}
                      </strong>{' '}
                      {item.body}
                    </p>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button
                  size="lg"
                  className="px-5 shadow-[0_1px_3px_rgba(19,78,74,0.28)]"
                  data-testid="run-sample-demo-btn"
                  onClick={loadSampleDemo}
                >
                  <Sparkles className="size-4" />
                  Run sample demo
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  className="px-5"
                  onClick={() => setActiveStep('role')}
                >
                  Start a new role
                  <ArrowRight className="size-4" />
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Loads the pre-recorded 12-candidate fictional{' '}
                <strong className="font-semibold text-foreground">
                  Lanternfield Growth
                </strong>{' '}
                demo directly into Review at $0 (zero live LLM calls).
              </p>
            </div>

            {/* Compact static Proof Lens teaser */}
            <div className="grid gap-3 sm:grid-cols-3">
              {[
                {
                  top: 'border-t-evidence-solid',
                  title: 'Verified in Artifact',
                  quote:
                    '“Built AI automations…” → live repo, README, commits & tests.',
                  chips: [
                    {
                      label: '✓ span',
                      cls: 'border-evidence-border bg-evidence text-evidence-ink',
                    },
                    {
                      label: 'entails',
                      cls: 'border-evidence-border bg-evidence text-evidence-ink',
                    },
                    {
                      label: 'artifact ✓',
                      cls: 'border-evidence-border bg-evidence text-evidence-ink',
                    },
                  ],
                },
                {
                  top: 'border-t-duplicate-solid',
                  title: 'Claim Only',
                  quote:
                    '“Built AI automations…” → private/unreachable link, unverified.',
                  chips: [
                    {
                      label: '✓ span',
                      cls: 'border-evidence-border bg-evidence text-evidence-ink',
                    },
                    {
                      label: 'unchecked',
                      cls: 'border-trace-border bg-trace text-trace-ink',
                    },
                    {
                      label: 'claim only',
                      cls: 'border-duplicate-border bg-duplicate text-duplicate-ink',
                    },
                  ],
                },
                {
                  top: 'border-t-gate-solid',
                  title: 'Contradiction',
                  quote:
                    '“Built AI automations…” → forked repo with 0 owner commits.',
                  chips: [
                    {
                      label: '✓ span',
                      cls: 'border-evidence-border bg-evidence text-evidence-ink',
                    },
                    {
                      label: 'unchecked',
                      cls: 'border-trace-border bg-trace text-trace-ink',
                    },
                    {
                      label: '✗ contradiction',
                      cls: 'border-gate-border bg-gate text-gate-ink',
                    },
                  ],
                },
              ].map((card) => (
                <Card
                  key={card.title}
                  className={`border border-border border-t-[3px] ${card.top} bg-card shadow-[0_1px_3px_rgba(17,19,21,0.05)] ring-0 transition-shadow hover:shadow-[0_4px_12px_rgba(17,19,21,0.08)]`}
                >
                  <CardContent className="flex h-full flex-col justify-between gap-3 py-4">
                    <div>
                      <div className="text-xs font-bold uppercase tracking-[0.05em] text-foreground">
                        {card.title}
                      </div>
                      <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
                        {card.quote}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {card.chips.map((chip) => (
                        <span
                          key={chip.label}
                          className={`rounded-full border px-2 py-0.5 font-mono text-xs font-semibold ${chip.cls}`}
                        >
                          {chip.label}
                        </span>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </section>
        )}

        {displayedStep === 'role' && (
          <div key="role" className="pl-stage-enter">
            <RoleIntakeFlow health={health} />
          </div>
        )}

        {displayedStep === 'posting' && scorecard && isLocked && (
          <div key="posting" className="pl-stage-enter">
            <PostingStudio scorecard={scorecard} health={health} />
          </div>
        )}

        {displayedStep === 'screen' && scorecard && isLocked && (
          <div key="screen" className="pl-stage-enter">
            <ScreenBatchView scorecard={scorecard} health={health} />
          </div>
        )}

        {displayedStep === 'review' && scorecard && scoredCount >= 1 && (
          <div key="review" className="pl-stage-enter">
            <ReviewWorkbench scorecard={scorecard} candidates={candidates} />
          </div>
        )}

        {displayedStep === 'brief' && scorecard && scoredCount >= 1 && (
          <div key="brief" className="pl-stage-enter">
            <BriefStudio scorecard={scorecard} candidates={candidates} />
          </div>
        )}
      </main>

      <footer className="mt-8 border-t border-border bg-card/60 py-5">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 text-xs text-muted-foreground sm:px-6">
          <span>
            Proofline · Local browser session storage · Fictional fixtures only
          </span>
          <Link
            href="/debug"
            className="underline-offset-4 hover:text-foreground hover:underline"
          >
            System diagnostics
          </Link>
        </div>
      </footer>
    </div>
  );
}
