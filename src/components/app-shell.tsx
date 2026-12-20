'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  Lock,
  RotateCcw,
} from 'lucide-react';
import { BriefStudio } from '@/components/brief/brief-studio';
import { LandingHero } from '@/components/landing/landing-hero';
import { PostingStudio } from '@/components/posting/posting-studio';
import { ReviewWorkbench } from '@/components/review/review-workbench';
import { RoleIntakeFlow } from '@/components/role-intake-flow';
import { ScreenBatchView } from '@/components/screen/screen-batch-view';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { ApiEnvelope } from '@/lib/api/envelope';
import type { HealthData } from '@/lib/schemas';
import {
  useProoflineStore,
  type WorkflowRouteStep,
  type WorkflowStep,
} from '@/store/use-proofline-store';

const STEPPER_ITEMS: Array<{
  id: WorkflowRouteStep;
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
    visitedSteps,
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
    resetSession,
    setPersistWarning,
  } = useProoflineStore();

  const [health, setHealth] = useState<HealthData | null>(null);
  const [sessionResetDone, setSessionResetDone] = useState(false);
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  function handleResetSession() {
    resetSession();
    setSessionResetDone(true);
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
    }
    resetTimerRef.current = window.setTimeout(() => {
      setSessionResetDone(false);
      resetTimerRef.current = null;
    }, 1800);
  }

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

  function isStepEnabled(stepId: WorkflowRouteStep): boolean {
    if (stepId === 'role') return true;
    if (stepId === 'posting' || stepId === 'screen') return isLocked;
    if (stepId === 'review' || stepId === 'brief') return scoredCount >= 1;
    return false;
  }

  function hasStepData(stepId: WorkflowRouteStep): boolean {
    return (
      (stepId === 'role' && isLocked) ||
      (stepId === 'posting' && hasPostingForScorecard) ||
      (stepId === 'screen' && scoredCount >= 1)
    );
  }

  function stepTooltip(stepId: WorkflowRouteStep): string {
    if (stepId === 'role') {
      return 'Intake reality-check and scorecard lock (unlocks Posting & Screen together)';
    }
    if (stepId === 'posting') {
      if (!isLocked) {
        return 'Lock the scorecard in Role to unlock (parallel with Screen)';
      }
      return scoredCount >= 1
        ? 'Open Posting — pool diagnostics ready for rewrite'
        : 'Open Posting (unlocked in parallel with Screen)';
    }
    if (stepId === 'screen') {
      return isLocked
        ? 'Open Screen (unlocked in parallel with Posting)'
        : 'Lock the scorecard in Role to unlock (parallel with Posting)';
    }
    return scoredCount >= 1
      ? `Open ${stepId}`
      : 'Requires at least 1 scored candidate';
  }

  function renderStepButton(
    item: { id: WorkflowRouteStep; label: string },
    idx: number,
  ) {
    const enabled = isStepEnabled(item.id);
    const isActive = displayedStep === item.id;
    const isVisited = visitedSteps.includes(item.id);
    const hasData = hasStepData(item.id);
    const isCompleted = isVisited && hasData && !isActive;
    const isReadyUnvisited = !isVisited && hasData && !isActive;

    return (
      <button
        key={item.id}
        type="button"
        data-testid={`stepper-${item.id}`}
        disabled={!enabled}
        title={
          isReadyUnvisited
            ? `${stepTooltip(item.id)} (data ready)`
            : stepTooltip(item.id)
        }
        onClick={() => setActiveStep(item.id)}
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-all sm:px-3 ${
          isActive
            ? 'border-primary bg-primary text-primary-foreground shadow-pill-active'
            : isCompleted
              ? 'border-evidence-border bg-evidence text-evidence-ink hover:bg-evidence/80'
              : enabled
                ? 'border-transparent text-foreground hover:border-border/80 hover:bg-surface-subtle'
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
        {isReadyUnvisited && (
          <span
            aria-label="data ready"
            className="size-1.5 rounded-full bg-evidence-solid"
          />
        )}
      </button>
    );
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
      <header className="sticky top-0 z-20 border-b border-border/75 bg-card/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => setActiveStep('landing')}
            className="group flex items-center gap-2.5 text-left"
          >
            <span className="inline-flex size-8 items-center justify-center rounded-lg bg-primary font-mono text-xs font-bold text-primary-foreground shadow-primary-cta transition-transform group-hover:scale-[1.04]">
              P
            </span>
            <div>
              <div className="text-sm font-semibold leading-none tracking-[-0.02em] text-foreground">
                Proofline
              </div>
              <div className="mt-1 text-xs font-medium text-muted-foreground">
                Evidence-backed hiring
              </div>
            </div>
          </button>

          <nav aria-label="Workflow steps" className="flex flex-wrap items-center gap-1">
            {renderStepButton(STEPPER_ITEMS[0]!, 0)}
            <div className="flex items-center gap-1">
              <span
                aria-hidden="true"
                className="mx-0.5 text-xs text-muted-foreground/45"
              >
                →
              </span>
              <div
                role="group"
                aria-label="Unlocked in parallel after Role lock"
                title="Unlocked in parallel once Role is locked — run either or both before Review"
                className="flex items-center gap-0.5 rounded-full border border-border/80 bg-surface-subtle p-0.5 shadow-control"
              >
                {renderStepButton(STEPPER_ITEMS[1]!, 1)}
                <span
                  aria-hidden="true"
                  className="px-0.5 text-xs text-muted-foreground/55"
                >
                  ·
                </span>
                {renderStepButton(STEPPER_ITEMS[2]!, 2)}
              </div>
            </div>
            <div className="flex items-center gap-1">
              <span
                aria-hidden="true"
                className="mx-0.5 text-xs text-muted-foreground/45"
              >
                →
              </span>
              {renderStepButton(STEPPER_ITEMS[3]!, 3)}
            </div>
            <div className="flex items-center gap-1">
              <span
                aria-hidden="true"
                className="mx-0.5 text-xs text-muted-foreground/45"
              >
                →
              </span>
              {renderStepButton(STEPPER_ITEMS[4]!, 4)}
            </div>
          </nav>

          <div className="flex items-center gap-2">
            {health && (
              <Badge
                variant="outline"
                className={
                  health.keyConfigured
                    ? 'border-evidence-border bg-evidence text-xs font-medium text-evidence-ink'
                    : 'border-duplicate-border bg-duplicate text-xs font-medium text-duplicate-ink'
                }
              >
                {health.keyConfigured && (
                  <span className="relative mr-1 inline-flex size-2 items-center justify-center">
                    <span className="pl-beacon-ring absolute inline-flex size-full rounded-full bg-evidence-solid" />
                    <span className="relative inline-flex size-1.5 rounded-full bg-evidence-solid" />
                  </span>
                )}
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
          <LandingHero
            onRunDemo={loadSampleDemo}
            onStartRole={() => setActiveStep('role')}
          />
        )}

        {displayedStep === 'role' && (
          <div key="role" className="pl-stage-enter mx-auto w-full max-w-5xl">
            <RoleIntakeFlow health={health} />
          </div>
        )}

        {displayedStep === 'posting' && scorecard && isLocked && (
          <div key="posting" className="pl-stage-enter mx-auto w-full max-w-5xl">
            <PostingStudio scorecard={scorecard} health={health} />
          </div>
        )}

        {displayedStep === 'screen' && scorecard && isLocked && (
          <div key="screen" className="pl-stage-enter mx-auto w-full max-w-5xl">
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
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              data-testid="reset-session-btn"
              onClick={handleResetSession}
              title="Clear saved local session and score cache, then return to Landing"
              className="inline-flex items-center gap-1.5 underline-offset-4 transition-colors hover:text-foreground hover:underline"
            >
              {sessionResetDone ? (
                <>
                  <CheckCircle2 className="size-3.5 text-evidence-solid" />
                  <span className="text-evidence-ink">Session cleared</span>
                </>
              ) : (
                <>
                  <RotateCcw className="size-3" />
                  <span>Reset session</span>
                </>
              )}
            </button>
            <Link
              href="/debug"
              className="underline-offset-4 hover:text-foreground hover:underline"
            >
              System diagnostics
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
