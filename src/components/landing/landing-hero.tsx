'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Eye,
  FileText,
  Lock,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { WorkflowRouteStep } from '@/store/use-proofline-store';

type PreviewTab = 'proof' | 'role' | 'posting';

type ProofCardKey = 'nadia' | 'jordan' | 'marcus';

const PROOF_CARDS: Array<{
  key: ProofCardKey;
  name: string;
  rank: string;
  quote: string;
  verdict: string;
  chips: Array<{ label: string; cls: string }>;
  topBar: string;
  activeRing: string;
}> = [
  {
    key: 'nadia',
    name: 'Nadia Haddad',
    rank: '#1',
    quote:
      'Owned production LLM classification and structured extraction service handling 42,000 inbound leads per month with schema validation…',
    verdict:
      'GitHub repo verified: original work, README, tests, and owner commits found.',
    topBar: 'border-t-evidence-solid',
    activeRing: 'border-evidence-border bg-evidence/35',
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
    key: 'jordan',
    name: 'Jordan Blake',
    rank: '#5',
    quote:
      'Built AI automations leveraging cutting-edge neural synergy and omnichannel LLM orchestration.',
    verdict:
      'Linked repo is private or unreachable — kept honestly as claim only, never penalized as fake.',
    topBar: 'border-t-duplicate-solid',
    activeRing: 'border-border bg-surface-subtle',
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
    key: 'marcus',
    name: 'Marcus Vance',
    rank: '#9',
    quote:
      'Worked with OpenAI and Gemini prompt templates and explored RAG prototypes for internal team brainstorming.',
    verdict:
      'Linked repo is an empty fork with 0 owner commits — flagged as contradiction on this criterion.',
    topBar: 'border-t-gate-solid',
    activeRing: 'border-gate-border bg-gate/35',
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
];

const SHOWCASE_TABS: Array<{
  id: PreviewTab;
  label: string;
  icon: typeof Eye;
}> = [
  { id: 'proof', label: 'Proof Lens', icon: Eye },
  { id: 'role', label: 'Role Reality-Check', icon: AlertTriangle },
  { id: 'posting', label: 'Clean Job Posting', icon: FileText },
];

type LandingHeroProps = {
  onRunDemo: (targetStep?: WorkflowRouteStep) => void;
  onStartRole: () => void;
};

export function LandingHero({ onRunDemo, onStartRole }: LandingHeroProps) {
  const [activeTab, setActiveTab] = useState<PreviewTab>('proof');
  const [selectedProof, setSelectedProof] = useState<ProofCardKey>('nadia');

  const activeProofCard =
    PROOF_CARDS.find((card) => card.key === selectedProof) ?? PROOF_CARDS[0]!;

  return (
    <div className="flex flex-col gap-16 pb-6 sm:gap-24 sm:pb-12">
      {/* Centered Open-Canvas Hero */}
      <section className="relative mx-auto flex w-full max-w-5xl flex-col items-center pt-6 text-center sm:pt-12">
        {/* Soft ambient spruce mist */}
        <div
          aria-hidden="true"
          className="pl-float-slow pointer-events-none absolute -top-10 left-1/2 -z-10 h-64 w-[min(90vw,780px)] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(19,78,74,0.09)_0%,rgba(19,78,74,0)_70%)] blur-2xl"
        />

        <div className="pl-stagger-1 inline-flex items-center gap-2 rounded-full border border-border/90 bg-card/90 px-3.5 py-1 text-xs font-medium text-muted-foreground shadow-control backdrop-blur-sm">
          <span className="size-1.5 rounded-full bg-evidence-solid" />
          <span>Evidence-backed hiring · No black-box match scores</span>
        </div>

        <h1 className="pl-stagger-2 mt-5 max-w-4xl text-balance text-[2.3rem] font-semibold leading-[1.06] tracking-[-0.038em] text-foreground sm:text-[3rem] lg:text-[3.35rem]">
          Don&apos;t just shortlist talent.
          <span className="mt-1 block text-primary">
            Build the case for the{' '}
            <span className="relative inline-block whitespace-nowrap">
              hire.
              <svg
                aria-hidden="true"
                viewBox="0 0 180 16"
                fill="none"
                preserveAspectRatio="none"
                className="pointer-events-none absolute -bottom-1 left-0 h-3 w-full text-primary/70 sm:-bottom-1.5 sm:h-3.5"
              >
                <path
                  pathLength={1}
                  d="M3 11.5C42 4.5 112 2.5 177 8.5"
                  stroke="currentColor"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  className="pl-draw-underline"
                />
              </svg>
            </span>
          </span>
        </h1>

        <p className="pl-stagger-2 mt-6 max-w-xl text-balance text-[1rem] font-normal leading-[1.68] text-muted-foreground sm:text-[1.125rem]">
          Catch contradictions in your job description, verify candidate claims
          against real proof, and share one shortlist brief you can defend.
        </p>

        <div className="pl-stagger-3 mt-8 flex flex-wrap items-center justify-center gap-3">
          <Button
            size="lg"
            data-testid="run-sample-demo-btn"
            onClick={() => onRunDemo('role')}
            className="h-12 rounded-xl px-7 text-sm font-semibold shadow-primary-cta transition-transform duration-200 hover:-translate-y-0.5"
          >
            <Sparkles className="size-4" />
            Run sample demo
          </Button>
          <Button
            size="lg"
            variant="outline"
            onClick={onStartRole}
            className="h-12 rounded-xl border-border bg-card px-7 text-sm font-semibold shadow-control transition-transform duration-200 hover:-translate-y-0.5"
          >
            Start a new role
            <ArrowRight className="size-4" />
          </Button>
        </div>

        <p className="pl-stagger-3 mt-3.5 text-xs text-muted-foreground">
          Pre-recorded 12-candidate fictional demo · Zero API keys required · $0 live calls ·{' '}
          <button
            type="button"
            data-testid="run-sample-demo-review-btn"
            onClick={() => onRunDemo('review')}
            className="font-semibold text-primary underline-offset-4 hover:underline"
          >
            Jump straight to Review →
          </button>
        </p>

        {/* Interactive 3-Tab Showcase Frame */}
        <div className="pl-stagger-4 mt-10 w-full sm:mt-12">
          <div
            role="tablist"
            aria-label="Product preview"
            className="mx-auto mb-4 inline-flex flex-wrap items-center justify-center gap-1 rounded-2xl border border-border/80 bg-card p-1 shadow-control sm:rounded-full"
          >
            {SHOWCASE_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  data-testid={`landing-preview-tab-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition-all duration-200 ${
                    isActive
                      ? 'bg-accent text-primary shadow-pill-active'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Icon className="size-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="relative overflow-hidden rounded-[22px] bg-surface-frame p-3 text-left shadow-[0_24px_60px_-28px_rgba(20,23,26,0.22),0_0_0_1px_rgba(20,23,26,0.05)] sm:p-6">
            <div className="overflow-hidden rounded-2xl bg-card shadow-[0_8px_28px_-12px_rgba(20,23,26,0.14),0_0_0_1px_rgba(20,23,26,0.06)]">
              {/* Mock app top chrome */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-background/80 px-4 py-2.5 sm:px-5">
                <div className="flex items-center gap-2">
                  <span className="inline-flex size-5 items-center justify-center rounded bg-primary font-mono text-xs font-bold text-primary-foreground">
                    P
                  </span>
                  <span className="text-xs font-semibold text-foreground">
                    AI-First Full-Stack Engineer
                  </span>
                  <span className="hidden text-xs text-muted-foreground sm:inline">
                    · Sample fixture · Lanternfield Growth
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onRunDemo(
                      activeTab === 'proof'
                        ? 'review'
                        : activeTab === 'posting'
                          ? 'posting'
                          : 'role',
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-primary transition-colors hover:bg-primary hover:text-primary-foreground"
                >
                  <span>Open full demo</span>
                  <ArrowRight className="size-3" />
                </button>
              </div>

              {/* Active tab body */}
              {activeTab === 'proof' && (
                <div
                  key="tab-proof"
                  className="pl-panel-swap space-y-4 p-4 sm:p-6"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-foreground sm:text-base">
                        Same claim on three resumes. Three very different verdicts.
                      </h2>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Click a candidate card to see how Proofline verifies claims before ranking.
                      </p>
                    </div>
                    <span className="rounded-md bg-surface-subtle px-2 py-0.5 font-mono text-xs text-muted-foreground">
                      C1 · Shipped LLM features
                    </span>
                  </div>

                  <div className="grid gap-3 md:grid-cols-3">
                    {PROOF_CARDS.map((card) => {
                      const isSelected = card.key === selectedProof;
                      return (
                        <button
                          key={card.key}
                          type="button"
                          onClick={() => setSelectedProof(card.key)}
                          className={`pl-hover-lift flex h-full min-w-0 flex-col justify-between gap-3 rounded-xl border border-t-[3px] p-4 text-left ${card.topBar} ${
                            isSelected
                              ? `${card.activeRing} shadow-card`
                              : 'border-border/75 bg-card hover:border-border'
                          }`}
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-semibold tracking-[-0.015em] text-foreground">
                                {card.name}
                              </span>
                              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                                {card.rank}
                              </span>
                            </div>
                            <p className="text-xs leading-relaxed text-muted-foreground">
                              &ldquo;{card.quote}&rdquo;
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {card.chips.map((chip) => (
                              <span
                                key={chip.label}
                                className={`rounded-full border px-2 py-0.5 font-mono text-xs font-medium ${chip.cls}`}
                              >
                                {chip.label}
                              </span>
                            ))}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-subtle px-4 py-2.5 text-xs text-foreground">
                    <span>
                      <strong className="font-semibold text-primary">
                        {activeProofCard.name}:
                      </strong>{' '}
                      <span className="text-muted-foreground">
                        {activeProofCard.verdict}
                      </span>
                    </span>
                  </div>
                </div>
              )}

              {activeTab === 'role' && (
                <div
                  key="tab-role"
                  className="pl-panel-swap space-y-4 p-4 sm:p-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-foreground sm:text-base">
                        Fix contradictions before the first resume arrives.
                      </h2>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Proofline compares the job description against hiring-manager notes automatically.
                      </p>
                    </div>
                    <span className="rounded-full border border-unicorn-border bg-unicorn px-2.5 py-0.5 text-xs font-semibold text-unicorn-ink">
                      Unicorn Alert Triggered
                    </span>
                  </div>

                  <div className="grid gap-3 md:grid-cols-3">
                    {[
                      {
                        topic: 'Remote Policy',
                        sev: 'HIGH',
                        jd: 'Occasional in-office days in Austin, TX',
                        real: '100% remote with 4h daily US Eastern overlap',
                      },
                      {
                        topic: 'LLM Tenure',
                        sev: 'HIGH',
                        jd: '5+ years shipping production LLM systems',
                        real: '1–2 years shipped LLM; 3–5 yrs full-stack',
                      },
                      {
                        topic: 'CS Degree',
                        sev: 'MEDIUM',
                        jd: 'Bachelor’s in Computer Science required',
                        real: 'Dropped — judge shipped production work instead',
                      },
                    ].map((row) => (
                      <div
                        key={row.topic}
                        className="flex flex-col gap-2 rounded-xl bg-surface-subtle p-4"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold tracking-[-0.015em] text-foreground">
                            {row.topic}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 font-mono text-xs font-medium ${
                              row.sev === 'HIGH'
                                ? 'border-unicorn-border bg-unicorn text-unicorn-ink'
                                : 'border-conflict-border bg-conflict text-conflict-ink'
                            }`}
                          >
                            {row.sev}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground line-through">
                          {row.jd}
                        </p>
                        <p className="text-xs font-medium text-primary">
                          → {row.real}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-evidence/60 px-4 py-2.5 text-xs text-evidence-ink">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <Lock className="size-3.5 text-evidence-solid" />
                      Locked Rubric · Weights sum to 100 · 1 explicit dealbreaker gate
                    </span>
                    <span className="font-mono text-evidence-ink/80">
                      sha256:16c2d912122b
                    </span>
                  </div>
                </div>
              )}

              {activeTab === 'posting' && (
                <div
                  key="tab-posting"
                  className="pl-panel-swap grid gap-4 p-4 sm:p-6 md:grid-cols-[1.35fr_1fr]"
                >
                  <div className="space-y-3 rounded-xl bg-surface-subtle p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold tracking-[-0.015em] text-foreground">
                        LinkedIn Post · Rewritten v2
                      </span>
                      <span className="rounded-full border border-evidence-border bg-evidence px-2.5 py-0.5 text-xs font-medium text-evidence-ink">
                        0 errors · 0 warnings
                      </span>
                    </div>
                    <p className="text-sm leading-relaxed text-foreground">
                      <strong>
                        Own production LLM workflows end-to-end. We are hiring a
                        Senior Full-Stack Engineer for a high-autonomy, 100%
                        remote role.
                      </strong>
                    </p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      All 4 resolved JD conflicts removed automatically — no
                      Austin office line, no CS degree filter, no &ldquo;rockstar&rdquo;
                      buzzwords, and realistic 1–2 year production LLM scope.
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs text-evidence-ink">
                      <CheckCircle2 className="size-3.5 text-evidence-solid" />
                      <span>
                        Updated from Pool Diagnostics (
                        <span className="font-mono">gapRate_C4</span>,{' '}
                        <span className="font-mono">gapRate_C1</span>)
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                      Top Platform Picks
                    </div>
                    {[
                      {
                        rank: '#1',
                        name: 'We Work Remotely',
                        note: 'High signal for autonomous senior builders',
                      },
                      {
                        rank: '#2',
                        name: "HN Who's Hiring",
                        note: 'Direct engineering audience, zero fluff',
                      },
                      {
                        rank: '#3',
                        name: 'Wellfound',
                        note: 'Strong fit for small 14-person team pace',
                      },
                    ].map((plat, idx) => (
                      <div
                        key={plat.name}
                        className="flex items-start gap-2.5 rounded-xl bg-surface-subtle p-3"
                      >
                        <span
                          className={`inline-flex size-6 shrink-0 items-center justify-center rounded-md font-mono text-xs font-bold ${
                            idx === 0
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-card text-foreground'
                          }`}
                        >
                          {plat.rank}
                        </span>
                        <div>
                          <div className="text-sm font-semibold text-foreground">
                            {plat.name}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {plat.note}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Plain-English 3-Step Story (Open Tonal Blocks, No Heavy Borders) */}
      <section className="mx-auto w-full max-w-5xl space-y-8">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="text-balance text-[1.85rem] font-semibold leading-[1.15] tracking-[-0.03em] text-foreground sm:text-[2.35rem]">
            From messy role brief to a shortlist you can defend.
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-balance text-[1rem] leading-relaxed text-muted-foreground">
            Three calm steps. One clear rule: AI reads the evidence, deterministic code does every calculation.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {[
            {
              step: '01',
              title: 'Fix the role first',
              body: 'Spot conflicting office, degree, and tenure expectations before posting — then publish a clean job listing on the right channels.',
            },
            {
              step: '02',
              title: 'Verify, don’t guess',
              body: 'Stop duplicates locally at $0, check quotes word-for-word, test entailment blind, and inspect public GitHub repos safely.',
            },
            {
              step: '03',
              title: 'Share one clear brief',
              body: 'Send the hiring manager your top picks, interview flip questions, and an honest record of every score and trade-off.',
            },
          ].map((item) => (
            <div
              key={item.step}
              className="pl-hover-lift flex flex-col gap-3 rounded-2xl bg-surface-subtle p-6"
            >
              <span className="inline-flex size-8 items-center justify-center rounded-lg bg-card font-mono text-xs font-bold text-primary shadow-control">
                {item.step}
              </span>
              <h3 className="text-[1.125rem] font-semibold tracking-[-0.02em] text-foreground">
                {item.title}
              </h3>
              <p className="text-[0.94rem] leading-[1.65] text-muted-foreground">
                {item.body}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Quiet Verified Trust / Engineering Strip */}
      <section className="mx-auto flex w-full max-w-5xl flex-col items-start justify-between gap-6 rounded-2xl bg-accent/70 p-6 sm:flex-row sm:items-center sm:p-8">
        <div className="max-w-xl space-y-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.06em] text-primary">
            <ShieldCheck className="size-4" />
            Built to be audited, not trusted blindly
          </div>
          <h3 className="text-[1.35rem] font-semibold tracking-[-0.025em] text-foreground sm:text-[1.5rem]">
            Zero server database. Fictional demo included.
          </h3>
          <p className="text-[0.94rem] leading-relaxed text-muted-foreground">
            Verified across <strong className="font-semibold text-foreground">33 test suites (153 tests)</strong> and an offline{' '}
            <strong className="font-semibold text-foreground">n = 6 eval smoke test</strong> — including honest sensitivity findings inside Review.
          </p>
        </div>
        <Button
          size="lg"
          onClick={() => onRunDemo('role')}
          className="h-11 shrink-0 rounded-xl px-6 text-sm font-semibold shadow-primary-cta"
        >
          Try the $0 demo
          <ArrowRight className="size-4" />
        </Button>
      </section>
    </div>
  );
}
