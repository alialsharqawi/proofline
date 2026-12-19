'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  Lock,
  Sparkles,
} from 'lucide-react';
import {
  PostingUnlockedView,
  ScreenUnlockedView,
} from '@/components/locked-step-views';
import { RoleIntakeFlow } from '@/components/role-intake-flow';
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
    scoredCount,
    persistWarning,
    hasHydrated,
    setActiveStep,
    loadRoleFixture,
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
    <div className="min-h-screen bg-background text-foreground">
      {/* Top Bar + 5-Stage Stepper */}
      <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <button
            type="button"
            onClick={() => setActiveStep('landing')}
            className="flex items-center gap-2 text-left"
          >
            <span className="inline-flex size-7 items-center justify-center rounded-lg bg-primary text-xs font-bold text-primary-foreground">
              P
            </span>
            <div>
              <div className="text-sm font-semibold leading-none tracking-tight">
                Proofline
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">
                Evidence-backed hiring
              </div>
            </div>
          </button>

          <nav aria-label="Workflow steps" className="flex flex-wrap items-center gap-1">
            {STEPPER_ITEMS.map((item, idx) => {
              const enabled = isStepEnabled(item.id);
              const isActive = displayedStep === item.id;
              const isCompleted = item.id === 'role' && isLocked;

              return (
                <div key={item.id} className="flex items-center">
                  <button
                    type="button"
                    data-testid={`stepper-${item.id}`}
                    disabled={!enabled}
                    title={stepTooltip(item.id)}
                    onClick={() => setActiveStep(item.id)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                      isActive
                        ? 'bg-primary text-primary-foreground'
                        : enabled
                          ? 'text-foreground hover:bg-muted'
                          : 'cursor-not-allowed text-muted-foreground/60'
                    }`}
                  >
                    {isCompleted ? (
                      <CheckCircle2 className="size-3.5 text-emerald-500" />
                    ) : !enabled ? (
                      <Lock className="size-3" />
                    ) : (
                      <span className="font-mono text-[10px] opacity-75">
                        {idx + 1}
                      </span>
                    )}
                    <span>{item.label}</span>
                  </button>
                  {idx < STEPPER_ITEMS.length - 1 && (
                    <span
                      aria-hidden="true"
                      className="mx-0.5 text-xs text-muted-foreground/40"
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
                variant={health.keyConfigured ? 'outline' : 'secondary'}
                className="text-[11px]"
              >
                {health.keyConfigured ? 'Live AI Ready' : 'Offline Mode'}
              </Badge>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-8">
        {persistWarning && (
          <Alert>
            <AlertDescription className="flex items-center justify-between gap-2 text-xs">
              <span>{persistWarning}</span>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => setPersistWarning(null)}
              >
                Dismiss
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {displayedStep === 'landing' && (
          <section className="mx-auto flex max-w-3xl flex-col gap-8 py-8">
            <div className="space-y-4">
              <Badge variant="outline" className="w-fit font-mono text-xs">
                Proofline · Auditable Candidate Screening
              </Badge>
              <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
                Don&apos;t just shortlist talent. Build the case for the hire.
              </h1>

              {/* 3-line narrative strip */}
              <div className="space-y-2 rounded-xl border bg-muted/25 p-5 text-sm leading-relaxed text-muted-foreground">
                <p>
                  <strong className="text-foreground">1.</strong> Three resumes
                  all claim &ldquo;Built AI automations&rdquo;—so Proofline
                  checks every quote verbatim, tests entailment blind, and
                  verifies public artifacts.
                </p>
                <p>
                  <strong className="text-foreground">2.</strong> Before a
                  single resume is scored, Proofline reality-checks your JD
                  against hiring manager notes to catch contradictions, vague
                  buzzwords, and unicorn traps.
                </p>
                <p>
                  <strong className="text-foreground">3.</strong> Lock an
                  anchored scorecard with explicit dealbreaker gates and
                  business workflow nodes to unlock Posting and Screen.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Button size="lg" onClick={loadRoleFixture}>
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
                Sample demo loads the fictional <strong>Lanternfield Growth</strong>{' '}
                AI-First Full-Stack Engineer role into Intake Reality-Check.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <Card>
                <CardContent className="pt-4">
                  <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Reality-Check
                  </div>
                  <p className="mt-1.5 text-sm text-foreground">
                    Surfaces JD-vs-HM conflicts, vague claims, and qualitative
                    Unicorn Alerts before screening starts.
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="pt-4">
                  <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Anchored Rubric
                  </div>
                  <p className="mt-1.5 text-sm text-foreground">
                    Deterministic 100-point weights, ≤ 3 dealbreaker gates,
                    0–3 observable anchors, and SHA-256 lock hash.
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="pt-4">
                  <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Deterministic Math
                  </div>
                  <p className="mt-1.5 text-sm text-foreground">
                    LLMs extract structured signals; pure TypeScript computes
                    weights, hashes, tiers, and verification rules.
                  </p>
                </CardContent>
              </Card>
            </div>
          </section>
        )}

        {displayedStep === 'role' && <RoleIntakeFlow health={health} />}

        {displayedStep === 'posting' && scorecard && isLocked && (
          <PostingUnlockedView scorecard={scorecard} />
        )}

        {displayedStep === 'screen' && scorecard && isLocked && (
          <ScreenUnlockedView scorecard={scorecard} />
        )}
      </main>

      <footer className="mt-8 border-t py-4">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 text-xs text-muted-foreground">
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
