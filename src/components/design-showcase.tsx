'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  FileSearch,
  Lock,
  Quote,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Unlink,
} from 'lucide-react';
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

const CORE_SWATCHES = [
  { name: 'Canvas', token: '--background', hex: '#F7F6F3', note: 'Warm archival paper', darkText: true },
  { name: 'Surface', token: '--card', hex: '#FFFFFF', note: 'Primary document cards', darkText: true },
  { name: 'Subtle Surface', token: '--surface-subtle', hex: '#FAF9F7', note: 'Nested quote & form trays', darkText: true },
  { name: 'Muted Tray', token: '--muted', hex: '#EFECE6', note: 'Narrative strips & lock bar', darkText: true },
  { name: 'Ink', token: '--foreground', hex: '#16181A', note: '16.47:1 on canvas', darkText: false },
  { name: 'Subtle Ink', token: '--muted-foreground', hex: '#545B63', note: '6.36:1 on canvas', darkText: false },
  { name: 'Border', token: '--border', hex: '#DFDCD4', note: '1px structural hairline', darkText: true },
  { name: 'Input Border', token: '--input', hex: '#CCC8BD', note: 'Controls & textareas', darkText: true },
  { name: 'Primary (Spruce)', token: '--primary', hex: '#134E4A', note: '9.06:1 w/ #F8FAFC', darkText: false },
  { name: 'Primary Hover', token: '--primary-hover', hex: '#0F3F3C', note: '11.17:1 w/ #F8FAFC', darkText: false },
  { name: 'Accent Tint', token: '--accent', hex: '#EAF2F1', note: 'Selected option wash', darkText: true },
  { name: 'Destructive', token: '--destructive', hex: '#B91C1C', note: '5.45:1 on 10% tint', darkText: false },
] as const;

const SEMANTIC_PAIRS = [
  {
    name: 'Evidence / Confirmed',
    usage: 'Verified verbatim quote, locked scorecard, passing gate, artifact verified',
    bgClass: 'bg-evidence border-evidence-border text-evidence-ink',
    dotClass: 'bg-evidence-solid',
    swatches: [
      { label: 'Surface', hex: '#ECFDF5' },
      { label: 'Border', hex: '#A7F3D0' },
      { label: 'Solid', hex: '#047857' },
      { label: 'Ink', hex: '#065F46' },
    ],
    contrast: '7.29:1',
  },
  {
    name: 'Unicorn Alert / High Risk',
    usage: 'Impossible role spec, severe mismatch, high-risk ungrounded claim',
    bgClass: 'bg-unicorn border-unicorn-border text-unicorn-ink',
    dotClass: 'bg-unicorn-solid',
    swatches: [
      { label: 'Surface', hex: '#FFF7ED' },
      { label: 'Border', hex: '#FDBA74' },
      { label: 'Solid', hex: '#C2410C' },
      { label: 'Ink', hex: '#7C2D12' },
    ],
    contrast: '8.83:1',
  },
  {
    name: 'Conflict / Warning',
    usage: 'JD-vs-HM contradiction, vague buzzword, auto-normalization notice',
    bgClass: 'bg-conflict border-conflict-border text-conflict-ink',
    dotClass: 'bg-conflict-solid',
    swatches: [
      { label: 'Surface', hex: '#FFFBEB' },
      { label: 'Border', hex: '#FCD34D' },
      { label: 'Solid', hex: '#92400E' },
      { label: 'Ink', hex: '#78350F' },
    ],
    contrast: '8.75:1',
  },
  {
    name: 'Dealbreaker Gate',
    usage: 'Must-pass gate (max 3), failed gate, critical API or parse error',
    bgClass: 'bg-gate border-gate-border text-gate-ink',
    dotClass: 'bg-gate-solid',
    swatches: [
      { label: 'Surface', hex: '#FEF2F2' },
      { label: 'Border', hex: '#FECACA' },
      { label: 'Solid', hex: '#B91C1C' },
      { label: 'Ink', hex: '#7F1D1D' },
    ],
    contrast: '9.16:1',
  },
  {
    name: 'Fallback / AI Trace',
    usage: 'Transparent strong → fast fallback, model IDs, latency & cache hits',
    bgClass: 'bg-trace border-trace-border text-trace-ink',
    dotClass: 'bg-trace-solid',
    swatches: [
      { label: 'Surface', hex: '#EEF2F7' },
      { label: 'Border', hex: '#C2D0E0' },
      { label: 'Solid', hex: '#334E68' },
      { label: 'Ink', hex: '#1E3A5F' },
    ],
    contrast: '10.23:1',
  },
  {
    name: 'Duplicate / Rejected',
    usage: 'Deduplicated resume, discarded draft, secondary disabled state',
    bgClass: 'bg-duplicate border-duplicate-border text-duplicate-ink',
    dotClass: 'bg-duplicate-solid',
    swatches: [
      { label: 'Surface', hex: '#F1F2F4' },
      { label: 'Border', hex: '#D1D5DB' },
      { label: 'Solid', hex: '#4B5563' },
      { label: 'Ink', hex: '#374151' },
    ],
    contrast: '9.20:1',
  },
] as const;

const TYPE_SCALE = [
  { role: 'Display Hero', spec: 'IBM Plex Sans · 36px · 600 · -0.025em', sample: 'Build the case for the hire.', className: 'text-3xl font-semibold tracking-tight sm:text-4xl leading-[1.12]' },
  { role: 'Page Title', spec: 'IBM Plex Sans · 24px · 600 · -0.02em', sample: 'Intake Reality-Check & Rubric Lock', className: 'text-2xl font-semibold tracking-tight leading-[1.22]' },
  { role: 'Card Heading', spec: 'IBM Plex Sans · 18px · 600 · -0.015em', sample: '2. JD vs. Hiring Manager Contradictions', className: 'text-lg font-semibold tracking-[-0.015em] leading-[1.3]' },
  { role: 'Subheading', spec: 'IBM Plex Sans · 14px · 600 · -0.005em', sample: 'Business Workflow Impact Nodes (4)', className: 'text-sm font-semibold leading-[1.4]' },
  { role: 'Body Copy', spec: 'IBM Plex Sans · 14px · 400 · 1.6 lh', sample: 'Three fictional resumes all claim "Built AI automations"—Proofline verifies every quote verbatim before computing a single tier.', className: 'text-sm leading-relaxed text-foreground' },
  { role: 'Subtle Meta', spec: 'IBM Plex Sans · 13px · 400 · #545B63', sample: 'Deterministic 100-point weights recomputed outside the LLM; no hidden boosts.', className: 'text-[13px] leading-snug text-muted-foreground' },
  { role: 'Micro Eyebrow', spec: 'IBM Plex Sans · 11px · 600 · +0.06em', sample: 'EVIDENCE AUDIT LEDGER · FICTIONAL FIXTURE', className: 'text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground' },
  { role: 'Mono Data', spec: 'IBM Plex Mono · 12px · 500 · tabular-nums', sample: 'sha256:a391cbf760e73d91  ·  wt 30/100  ·  12,229 ms  ·  1288→2903 tok', className: 'font-mono text-xs font-medium tabular-nums text-foreground break-all sm:break-normal' },
] as const;

const STEPPER_DEMO = [
  { id: 'role', label: 'Role', state: 'completed' as const },
  { id: 'posting', label: 'Posting', state: 'active' as const },
  { id: 'screen', label: 'Screen', state: 'enabled' as const },
  { id: 'review', label: 'Review', state: 'locked' as const },
  { id: 'brief', label: 'Brief', state: 'locked' as const },
];

export function DesignShowcase() {
  const [gateEnabled, setGateEnabled] = useState(true);
  const [gateMin, setGateMin] = useState(2);
  const [weight, setWeight] = useState(25);
  const [collapsedOpen, setCollapsedOpen] = useState(false);
  const [expandedOpen, setExpandedOpen] = useState(true);

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Compact Sticky Header */}
      <header className="sticky top-0 z-20 border-b border-border bg-card/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="inline-flex size-8 items-center justify-center rounded-md bg-primary font-mono text-xs font-semibold text-primary-foreground">
              P
            </span>
            <div>
              <div className="text-sm font-semibold leading-none tracking-tight">
                Proofline Design System
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">
                v1.0 · Editorial Evidence Workbench
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className="border-trace-border bg-trace font-mono text-[11px] text-trace-ink"
            >
              Preview · 0 LLM calls
            </Badge>
            <Link
              href="/debug"
              className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-subtle px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ArrowLeft className="size-3" />
              Diagnostics
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary-hover"
            >
              Open App
              <ArrowRight className="size-3" />
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10">
        {/* Intro Strip */}
        <section className="flex flex-col gap-3 border-b border-border pb-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-primary">
            Visual Sign-Off Surface · Pre-T3 Checkpoint
          </p>
          <h1 className="max-w-3xl text-3xl font-semibold leading-[1.14] tracking-tight sm:text-4xl">
            High-trust editorial primitives for auditable candidate screening.
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Every color pair is contrast-verified against WCAG AA (&ge; 4.5:1),
            every numeric token uses tabular <span className="font-mono text-foreground">IBM Plex Mono</span>,
            and semantic surfaces map 1:1 to real Proofline evidentiary states.
            All entries below use fictional placeholder data (Lanternfield Growth).
          </p>
        </section>

        {/* 1. Core Neutrals & Accent */}
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">
              1. Core Palette — Warm Stone &amp; Deep Spruce
            </h2>
            <p className="text-xs text-muted-foreground">
              Canonical tokens defined in <code className="font-mono text-foreground">src/app/globals.css</code> and mirrored in <code className="font-mono text-foreground">docs/06-design-system.md</code>.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {CORE_SWATCHES.map((swatch) => (
              <div
                key={swatch.token}
                className="overflow-hidden rounded-lg border border-border bg-card shadow-[0_1px_2px_rgba(22,24,26,0.04)]"
              >
                <div
                  className="flex h-16 items-end justify-between border-b border-border/60 p-2.5"
                  style={{ backgroundColor: swatch.hex }}
                >
                  <span
                    className={`font-mono text-[11px] font-medium tabular-nums ${
                      swatch.darkText ? 'text-[#16181A]' : 'text-[#F8FAFC]'
                    }`}
                  >
                    {swatch.hex}
                  </span>
                </div>
                <div className="p-3">
                  <div className="text-xs font-semibold text-foreground">
                    {swatch.name}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                    {swatch.token}
                  </div>
                  <div className="mt-1 text-[11px] text-muted-foreground">
                    {swatch.note}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 2. Semantic Status Pairs */}
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">
              2. Semantic Status Pairs (6 Evidentiary States)
            </h2>
            <p className="text-xs text-muted-foreground">
              Color always signals evidentiary status—never decoration. Each pair specifies surface, border, solid accent, and WCAG AA ink.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {SEMANTIC_PAIRS.map((pair) => (
              <div
                key={pair.name}
                className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-card p-4 shadow-[0_1px_2px_rgba(22,24,26,0.04)]"
              >
                <div className="flex flex-col gap-2">
                  <div
                    className={`flex items-center justify-between gap-2 rounded-md border px-3 py-2 ${pair.bgClass}`}
                  >
                    <span className="inline-flex items-center gap-2 text-xs font-semibold">
                      <span className={`size-2 rounded-full ${pair.dotClass}`} />
                      {pair.name}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums">
                      {pair.contrast}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {pair.usage}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {pair.swatches.map((s) => (
                    <div key={s.label} className="flex flex-col gap-1">
                      <div
                        className="h-6 rounded border border-border/80"
                        style={{ backgroundColor: s.hex }}
                      />
                      <span className="text-[10px] font-medium text-muted-foreground">
                        {s.label}
                      </span>
                      <span className="font-mono text-[10px] tabular-nums text-foreground">
                        {s.hex}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 3. Typography Scale */}
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">
              3. Typography Scale{' '}
              <span className="font-normal text-muted-foreground">
                (next/font/google)
              </span>
            </h2>
            <p className="text-xs text-muted-foreground">
              <strong className="text-foreground">IBM Plex Sans</strong> for UI and narrative clarity;{' '}
              <strong className="text-foreground">IBM Plex Mono</strong> for hashes, weights, timings, and verbatim quotes.
            </p>
          </div>

          <Card className="border border-border bg-card shadow-[0_1px_2px_rgba(22,24,26,0.04)] ring-0">
            <CardContent className="divide-y divide-border p-0">
              {TYPE_SCALE.map((row) => (
                <div
                  key={row.role}
                  className="grid gap-2 px-5 py-4 md:grid-cols-[230px_1fr] md:items-baseline"
                >
                  <div>
                    <div className="text-xs font-semibold text-foreground">
                      {row.role}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                      {row.spec}
                    </div>
                  </div>
                  <div className={`min-w-0 ${row.className}`}>{row.sample}</div>
                </div>
              ))}
            </CardContent>
          </Card>
        </section>

        {/* 4. Buttons & Badges */}
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card className="border border-border bg-card shadow-[0_1px_2px_rgba(22,24,26,0.04)] ring-0">
            <CardHeader>
              <CardTitle className="text-base font-semibold">
                4a. Button Variants &amp; Sizes
              </CardTitle>
              <CardDescription className="text-xs">
                Crisp 8px controls with restrained spruce primary and quiet secondary chrome.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <Button>
                  <Lock className="size-4" />
                  Lock Scorecard
                </Button>
                <Button variant="secondary">Open Posting</Button>
                <Button variant="outline">Load Fixture</Button>
                <Button variant="ghost">Clear</Button>
                <Button variant="destructive">Reset Role</Button>
                <Button variant="link">View Spec</Button>
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                <Button size="lg">
                  <Sparkles className="size-4" />
                  Run sample demo
                </Button>
                <Button size="sm" variant="outline">
                  Normalize to 100
                </Button>
                <Button size="xs" variant="ghost">
                  Dismiss
                </Button>
                <Button disabled>Disabled State</Button>
              </div>
            </CardContent>
          </Card>

          <Card className="border border-border bg-card shadow-[0_1px_2px_rgba(22,24,26,0.04)] ring-0">
            <CardHeader>
              <CardTitle className="text-base font-semibold">
                4b. Badge &amp; Status Pills
              </CardTitle>
              <CardDescription className="text-xs">
                Mapped strictly to Proofline states; long trace badges wrap safely on mobile.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge className="border border-evidence-border bg-evidence text-evidence-ink">
                  <CheckCircle2 className="size-3 text-evidence-solid" />
                  Evidence Verified
                </Badge>
                <Badge className="border border-unicorn-border bg-unicorn text-unicorn-ink">
                  <AlertTriangle className="size-3 text-unicorn-solid" />
                  Unicorn Risk
                </Badge>
                <Badge className="border border-conflict-border bg-conflict text-conflict-ink">
                  <AlertTriangle className="size-3 text-conflict-solid" />
                  Medium Conflict
                </Badge>
                <Badge className="border border-gate-border bg-gate text-gate-ink">
                  <ShieldAlert className="size-3 text-gate-solid" />
                  Gate ≥ 2
                </Badge>
                <Badge className="border border-duplicate-border bg-duplicate text-duplicate-ink">
                  <Copy className="size-3 text-duplicate-solid" />
                  Duplicate of 01
                </Badge>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                <Badge variant="outline" className="font-mono text-[11px] tabular-nums">
                  gemini-3-flash-preview
                </Badge>
                <Badge variant="outline" className="font-mono text-[11px] tabular-nums">
                  12,229 ms · miss
                </Badge>
                <Badge
                  className="h-auto max-w-full whitespace-normal break-words border border-trace-border bg-trace py-0.5 text-left text-[11px] text-trace-ink"
                  title="http_503_high_demand on gemini-3-flash-preview"
                >
                  Fallback to fast (http_503_high_demand on strong tier)
                </Badge>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* 5. 5-Stage Stepper Preview */}
        <section className="flex flex-col gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">
              5. Five-Stage Workflow Stepper
            </h2>
            <p className="text-xs text-muted-foreground">
              Completed (evidence check), Active (deep spruce), Enabled (neutral interactive), and Locked (muted slate).
            </p>
          </div>
          <div className="rounded-lg border border-border bg-card p-4 shadow-[0_1px_2px_rgba(22,24,26,0.04)]">
            <nav aria-label="Preview workflow steps" className="flex flex-wrap items-center gap-1.5">
              {STEPPER_DEMO.map((step, idx) => (
                <div key={step.id} className="flex items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                      step.state === 'active'
                        ? 'border-primary bg-primary text-primary-foreground'
                        : step.state === 'completed'
                          ? 'border-evidence-border bg-evidence text-evidence-ink'
                          : step.state === 'enabled'
                            ? 'border-border bg-surface-subtle text-foreground'
                            : 'border-transparent bg-muted/60 text-muted-foreground'
                    }`}
                  >
                    {step.state === 'completed' ? (
                      <CheckCircle2 className="size-3.5 text-evidence-solid" />
                    ) : step.state === 'locked' ? (
                      <Lock className="size-3" />
                    ) : (
                      <span className="font-mono text-[10px] tabular-nums opacity-80">
                        {idx + 1}
                      </span>
                    )}
                    {step.label}
                  </span>
                  {idx < STEPPER_DEMO.length - 1 && (
                    <span aria-hidden="true" className="text-xs text-muted-foreground/45">
                      →
                    </span>
                  )}
                </div>
              ))}
            </nav>
          </div>
        </section>

        {/* 6. Unicorn Alert + JD-vs-HM Conflict Card */}
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="flex flex-col gap-3 rounded-lg border border-unicorn-border bg-unicorn p-5 text-unicorn-ink">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <AlertTriangle className="size-4 text-unicorn-solid" />
                Unicorn Alert Triggered
              </div>
              <Badge className="border border-unicorn-border bg-card text-[10px] uppercase tracking-wider text-unicorn-ink">
                High Risk
              </Badge>
            </div>
            <ul className="list-disc space-y-1.5 pl-5 text-[13px] leading-relaxed">
              <li>
                Requires 7+ years production LLM infra alongside a mid-level compensation band and solo ownership of GTM automation.
              </li>
              <li>
                Combines staff-level distributed systems depth with hands-on HubSpot RevOps day-to-day maintenance.
              </li>
            </ul>
            <div className="rounded-md border border-unicorn-border/80 bg-card px-3 py-2 text-xs text-foreground">
              <span className="font-semibold text-unicorn-ink">Suggested relaxation:</span>{' '}
              Move enterprise Kubernetes ops to &ldquo;nice to have&rdquo; and anchor the core bar on shipping measurable Python/TS workflow automations.
            </div>
          </div>

          <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-5 shadow-[0_1px_2px_rgba(22,24,26,0.04)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <ShieldAlert className="size-4 text-conflict-solid" />
                JD vs. HM Conflict Card
              </div>
              <Badge className="border border-conflict-border bg-conflict text-[10px] uppercase tracking-wider text-conflict-ink">
                Medium
              </Badge>
            </div>
            <div className="space-y-2 text-[13px] leading-relaxed">
              <p className="text-muted-foreground">
                <span className="font-semibold text-foreground">JD says:</span>{' '}
                &ldquo;Fully remote role across any timezone with flexible async collaboration.&rdquo;
              </p>
              <p className="text-muted-foreground">
                <span className="font-semibold text-foreground">Reality (HM Notes):</span>{' '}
                &ldquo;Need 4+ hours overlap with London mornings for live sales-floor debugging during Q1.&rdquo;
              </p>
            </div>
            <div className="rounded-md border border-conflict-border/80 bg-conflict px-3 py-2 text-xs text-conflict-ink">
              <span className="font-semibold">Resolution:</span>{' '}
              State &ldquo;Remote (UTC–UTC+3, 4h London overlap)&rdquo; explicitly before posting to avoid wasting candidate loops.
            </div>
          </div>
        </section>

        {/* 7. Dealbreaker Toggle Row + Collapsed & Expanded 0-3 Anchors */}
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">
              6. Scorecard Criterion, Dealbreaker Gate &amp; 0–3 Anchors
            </h2>
            <p className="text-xs text-muted-foreground">
              Interactive preview of the rubric row. Collapsed state preserves scanability; expanded state exposes observable 0–3 behavioral bars.
            </p>
          </div>

          {/* Interactive Criterion Row — Collapsed by default */}
          <div className="rounded-lg border border-border bg-card p-4 shadow-[0_1px_2px_rgba(22,24,26,0.04)]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="font-mono text-[11px]">
                    C2
                  </Badge>
                  <span className="text-sm font-semibold text-foreground">
                    Production AI Workflow Reliability
                  </span>
                  <Badge variant="outline" className="text-[10px] text-muted-foreground">
                    HM Notes
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  Ships observable LLM automations with eval harnesses, fallbacks, and real latency or accuracy metrics.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label
                  className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors ${
                    gateEnabled
                      ? 'border-gate-border bg-gate text-gate-ink'
                      : 'border-input bg-background text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={gateEnabled}
                    onChange={(e) => setGateEnabled(e.target.checked)}
                    className="accent-gate-solid"
                  />
                  Dealbreaker Gate
                </label>

                {gateEnabled && (
                  <select
                    aria-label="Preview gate minimum score"
                    value={gateMin}
                    onChange={(e) => setGateMin(Number(e.target.value))}
                    className="h-8 rounded-md border border-input bg-background px-2 font-mono text-xs tabular-nums text-foreground"
                  >
                    <option value={1}>min ≥ 1</option>
                    <option value={2}>min ≥ 2</option>
                    <option value={3}>min ≥ 3</option>
                  </select>
                )}

                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Wt
                  </span>
                  <input
                    aria-label="Preview criterion weight"
                    type="number"
                    min={gateEnabled ? 0 : 1}
                    max={60}
                    value={weight}
                    onChange={(e) => setWeight(Number(e.target.value) || 0)}
                    className="h-8 w-14 rounded-md border border-input bg-background px-2 text-right font-mono text-xs tabular-nums text-foreground"
                  />
                </div>
              </div>
            </div>

            <div className="mt-3 border-t border-border pt-2.5">
              <button
                type="button"
                aria-expanded={collapsedOpen}
                onClick={() => setCollapsedOpen((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                {collapsedOpen ? (
                  <ChevronDown className="size-3.5" />
                ) : (
                  <ChevronRight className="size-3.5" />
                )}
                Behavioral anchors (0–3) · collapsed default
              </button>
              {collapsedOpen && (
                <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                  {[
                    ['0', 'Only generic buzzwords ("explored AI tools"); no production system named.'],
                    ['1', 'Built a local prototype or wrapper tutorial without users or monitoring.'],
                    ['2', 'Shipped an internal LLM workflow with error handling and basic user feedback.'],
                    ['3', 'Owned production automation with eval suite, fallback routing, and measured KPI lift.'],
                  ].map(([lvl, desc]) => (
                    <div
                      key={lvl}
                      className="rounded-md border border-border bg-surface-subtle p-2.5"
                    >
                      <div className="font-mono text-[11px] font-semibold text-primary">
                        Score {lvl}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-foreground">
                        {desc}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Expanded Reference Card */}
          <div className="rounded-lg border border-evidence-border bg-card p-4 shadow-[0_1px_2px_rgba(22,24,26,0.04)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                aria-expanded={expandedOpen}
                onClick={() => setExpandedOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-evidence-ink"
              >
                {expandedOpen ? (
                  <ChevronDown className="size-3.5 text-evidence-solid" />
                ) : (
                  <ChevronRight className="size-3.5 text-evidence-solid" />
                )}
                Behavioral anchors (0–3) · expanded example (C1 · System Execution)
              </button>
              <Badge className="border border-evidence-border bg-evidence font-mono text-[11px] tabular-nums text-evidence-ink">
                <Lock className="size-3 text-evidence-solid" />
                Locked · wt 30
              </Badge>
            </div>

            {expandedOpen && (
              <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  ['0 · Missing', 'No shipped backend or full-stack feature described.'],
                  ['1 · Assisted', 'Contributed tickets inside an existing architecture.'],
                  ['2 · Owned', 'Delivered end-to-end API + UI features into production.'],
                  ['3 · Multiplied', 'Led reliability/latency refactors with quantified impact.'],
                ].map(([title, desc]) => (
                  <div
                    key={title}
                    className="rounded-md border border-border bg-surface-subtle p-3"
                  >
                    <div className="font-mono text-[11px] font-semibold text-foreground">
                      {title}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {desc}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* 8. Evidence-Quote Pill & Transparent AI Fallback */}
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card className="border border-border bg-card shadow-[0_1px_2px_rgba(22,24,26,0.04)] ring-0">
            <CardHeader>
              <CardTitle className="text-base font-semibold">
                7a. Evidence-Quote Pills
              </CardTitle>
              <CardDescription className="text-xs">
                Exact resume excerpts verified by substring/entailment checks against fictional candidate fixtures.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <div className="flex flex-col gap-2 rounded-lg border border-evidence-border bg-evidence p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-evidence-ink">
                    <Check className="size-3.5 text-evidence-solid" />
                    Verbatim Verified · Artifact Confirmed
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-evidence-ink/80">
                    chars 412–498
                  </span>
                </div>
                <p className="flex items-start gap-2 rounded border border-evidence-border/70 bg-card px-2.5 py-2 font-mono text-xs leading-relaxed text-foreground">
                  <Quote className="mt-0.5 size-3.5 shrink-0 text-evidence-solid" />
                  <span>
                    &ldquo;Cut support triage time 41% using structured extraction + eval suite across 1,200 tickets.&rdquo;
                  </span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-evidence-border bg-evidence px-2.5 py-1 text-xs font-medium text-evidence-ink">
                  <CheckCircle2 className="size-3 text-evidence-solid" />
                  &ldquo;Built AI automations&rdquo; · verified repo
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-conflict-border bg-conflict px-2.5 py-1 text-xs font-medium text-conflict-ink">
                  <AlertTriangle className="size-3 text-conflict-solid" />
                  Claim only · no link
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-gate-border bg-gate px-2.5 py-1 text-xs font-medium text-gate-ink">
                  <Unlink className="size-3 text-gate-solid" />
                  Empty fork · contradicted
                </span>
              </div>
            </CardContent>
          </Card>

          <Card className="border border-border bg-card shadow-[0_1px_2px_rgba(22,24,26,0.04)] ring-0">
            <CardHeader>
              <CardTitle className="text-base font-semibold">
                7b. Transparent AI Fallback Trace
              </CardTitle>
              <CardDescription className="text-xs">
                When <code className="font-mono">models.strong</code> returns HTTP 503/429, fallback to fast is disclosed explicitly.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <div className="rounded-lg border border-trace-border bg-trace p-3.5 text-trace-ink">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                    <RefreshCw className="size-3.5 text-trace-solid" />
                    Single-Step Fallback Active
                  </span>
                  <span className="font-mono text-[11px] tabular-nums">
                    4,812 ms · miss
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed">
                  Primary <code className="font-mono font-medium">gemini-3-flash-preview</code> returned{' '}
                  <code className="font-mono font-medium">http_503_high_demand</code>. Retried once and served from{' '}
                  <code className="font-mono font-medium">gemini-3.5-flash-lite</code>. Output schema validated cleanly.
                </p>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  <Badge variant="outline" className="border-trace-border bg-card font-mono text-[11px] text-foreground">
                    modelUsed: gemini-3.5-flash-lite
                  </Badge>
                  <Badge variant="outline" className="border-trace-border bg-card font-mono text-[11px] text-foreground">
                    fallbackReason: http_503_high_demand
                  </Badge>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface-subtle px-3 py-2 text-xs text-muted-foreground">
                <Clock className="size-3.5 text-primary" />
                <span>
                  Running Reality-Check… <span className="font-mono tabular-nums text-foreground">11s elapsed</span>{' '}
                  (strong tier typically 12–18s with full reasoning)
                </span>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* 9. Loading Skeleton, Empty & Error States */}
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Skeleton */}
          <Card className="border border-border bg-card shadow-[0_1px_2px_rgba(22,24,26,0.04)] ring-0">
            <CardHeader>
              <CardTitle className="text-sm font-semibold">
                8a. Loading Skeleton
              </CardTitle>
              <CardDescription className="text-xs">
                Mirrors real card geometry with subtle warm-stone pulse.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3" aria-busy="true" aria-label="Loading preview">
              <div className="flex items-center justify-between gap-2">
                <div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
                <div className="h-5 w-14 animate-pulse rounded-full bg-muted" />
              </div>
              <div className="h-14 w-full animate-pulse rounded-md border border-border bg-surface-subtle" />
              <div className="space-y-2">
                <div className="h-3 w-full animate-pulse rounded bg-muted" />
                <div className="h-3 w-5/6 animate-pulse rounded bg-muted" />
              </div>
              <div className="flex items-center gap-2 pt-1 text-[11px] text-muted-foreground">
                <Clock className="size-3 text-primary" />
                <span className="font-mono tabular-nums">Evaluating rubric… 8s</span>
              </div>
            </CardContent>
          </Card>

          {/* Empty State */}
          <Card className="border border-dashed border-input bg-surface-subtle shadow-none ring-0">
            <CardContent className="flex h-full flex-col items-center justify-center gap-2.5 px-5 py-8 text-center">
              <span className="inline-flex size-10 items-center justify-center rounded-full border border-border bg-card text-muted-foreground">
                <FileSearch className="size-4" />
              </span>
              <div className="text-sm font-semibold text-foreground">
                No candidates screened yet
              </div>
              <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
                Lock your anchored scorecard in Stage 1 to upload PDF/DOCX resumes or load the 10 synthetic Lanternfield fixtures.
              </p>
              <Button size="sm" variant="outline" className="mt-1">
                Load sample cohort
              </Button>
            </CardContent>
          </Card>

          {/* Error State */}
          <div className="flex flex-col gap-3">
            <Alert className="border-gate-border bg-gate text-gate-ink">
              <ShieldAlert className="size-4 text-gate-solid" />
              <AlertTitle className="text-sm font-semibold text-gate-ink">
                Resume scan failed (gibberish guard)
              </AlertTitle>
              <AlertDescription className="mt-1 space-y-2.5 text-xs leading-relaxed text-gate-ink/90">
                <p>
                  <code className="font-mono">[PARSE_QUALITY_FAIL]</code>{' '}
                  Extracted only 14 readable tokens from <code className="font-mono">03-scanned.pdf</code>. Paste the resume text directly to continue without losing queue position.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="xs"
                    variant="outline"
                    className="border-gate-border bg-card text-gate-ink hover:bg-gate"
                  >
                    Paste text fallback
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    className="text-gate-ink hover:bg-gate-border/30"
                  >
                    Retry upload
                  </Button>
                </div>
              </AlertDescription>
            </Alert>

            <div className="rounded-lg border border-border bg-muted/60 px-3.5 py-3 text-xs text-muted-foreground">
              <span className="font-semibold text-foreground">Canva Reuse (T9):</span>{' '}
              Exact hex codes and font pairing live in{' '}
              <code className="font-mono text-foreground">docs/06-design-system.md</code>.
            </div>
          </div>
        </section>
      </main>

      <footer className="mt-6 border-t border-border bg-card/60 py-5">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 text-xs text-muted-foreground sm:px-6">
          <span>Proofline Design System v1.0 · Fictional placeholder data only</span>
          <span className="font-mono tabular-nums">IBM Plex Sans + IBM Plex Mono · WCAG AA verified</span>
        </div>
      </footer>
    </div>
  );
}
