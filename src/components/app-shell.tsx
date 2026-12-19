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
            className="flex items-center gap-2.5 text-left"
          >
            <span className="inline-flex size-8 items-center justify-center rounded-md bg-primary font-mono text-xs font-semibold text-primary-foreground">
              P
            </span>
            <div>
              <div className="text-sm font-semibold leading-none tracking-tight text-foreground">
                Proofline
              </div>
              <div className="mt-1 text-[12.5px] text-muted-foreground">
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
          <section className="pl-stage-enter mx-auto flex w-full max-w-3xl flex-col gap-8 py-8 sm:py-14">
            <div className="space-y-5">
              <Badge
                variant="outline"
                className="w-fit border-border bg-card font-mono text-[12.5px] text-muted-foreground"
              >
                Proofline · Auditable Candidate Screening
              </Badge>
              <h1 className="text-balance text-3xl font-semibold leading-[1.12] tracking-tight text-foreground sm:text-4xl">
                Don&apos;t just shortlist talent.{' '}
                <span className="sm:block">Build the case for the hire.</span>
              </h1>

              {/* 3-line narrative strip */}
              <div className="space-y-2.5 rounded-lg border border-border bg-card p-5 text-sm leading-relaxed text-muted-foreground shadow-[0_1px_2px_rgba(22,24,26,0.04)]">
                <p>
                  <strong className="font-mono text-xs text-primary">01.</strong>{' '}
                  Three resumes all claim &ldquo;Built AI automations&rdquo;—so
                  Proofline checks every quote verbatim, tests entailment blind,
                  and verifies public artifacts.
                </p>
                <p>
                  <strong className="font-mono text-xs text-primary">02.</strong>{' '}
                  Before a single resume is scored, Proofline reality-checks your
                  JD against hiring manager notes to catch contradictions, vague
                  buzzwords, and unicorn traps.
                </p>
                <p>
                  <strong className="font-mono text-xs text-primary">03.</strong>{' '}
                  Lock an anchored scorecard with explicit dealbreaker gates and
                  business workflow nodes to unlock Posting and Screen.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button
                  size="lg"
                  data-testid="run-sample-demo-btn"
                  onClick={loadSampleDemo}
                >
                  <Sparkles className="size-4" />
                  Run sample demo
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  onClick={() => setActiveStep('role')}
                >
                  Start a new role
                  <ArrowRight className="size-4" />
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Loads the pre-recorded 12-candidate fictional{' '}
                <strong className="text-foreground">Lanternfield Growth</strong>{' '}
                demo directly into Review at $0 (zero live LLM calls).
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <Card className="border border-border border-t-2 border-t-primary bg-card shadow-[0_1px_2px_rgba(22,24,26,0.04)] ring-0">
                <CardContent className="py-5">
                  <div className="text-[12.5px] font-semibold uppercase tracking-[0.06em] text-primary">
                    Reality-Check
                  </div>
                  <p className="mt-2 text-[13px] leading-relaxed text-foreground">
                    Surfaces JD-vs-HM conflicts, vague claims, and qualitative
                    Unicorn Alerts before screening starts.
                  </p>
                </CardContent>
              </Card>
              <Card className="border border-border border-t-2 border-t-primary bg-card shadow-[0_1px_2px_rgba(22,24,26,0.04)] ring-0">
                <CardContent className="py-5">
                  <div className="text-[12.5px] font-semibold uppercase tracking-[0.06em] text-primary">
                    Anchored Rubric
                  </div>
                  <p className="mt-2 text-[13px] leading-relaxed text-foreground">
                    Deterministic 100-point weights, ≤ 3 dealbreaker gates,
                    0–3 observable anchors, and SHA-256 lock hash.
                  </p>
                </CardContent>
              </Card>
              <Card className="border border-border border-t-2 border-t-primary bg-card shadow-[0_1px_2px_rgba(22,24,26,0.04)] ring-0">
                <CardContent className="py-5">
                  <div className="text-[12.5px] font-semibold uppercase tracking-[0.06em] text-primary">
                    Deterministic Math
                  </div>
                  <p className="mt-2 text-[13px] leading-relaxed text-foreground">
                    LLMs extract structured signals; pure TypeScript computes
                    weights, hashes, tiers, and verification rules.
                  </p>
                </CardContent>
              </Card>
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
