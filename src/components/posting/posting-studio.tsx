'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  Info,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { LockedScorecardSummary } from '@/components/locked-step-views';
import { PoolDiagnosticsPanel } from '@/components/posting/pool-diagnostics-panel';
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
import type { ApiEnvelope } from '@/lib/api/envelope';
import { useElapsedSeconds } from '@/lib/client/use-elapsed-seconds';
import {
  getRecordedDemoPostings,
  isUnmodifiedDemoPool,
} from '@/lib/demo-match';
import { computePoolDiagnostics } from '@/lib/engine/diagnostics';
import { lintPosting } from '@/lib/engine/lint';
import { PLATFORM_CATALOG, REGION_LABELS } from '@/lib/engine/posting';
import type {
  HealthData,
  Posting,
  Region,
  Scorecard,
  SignalVsNoise,
  TraceStage,
} from '@/lib/schemas';
import { useProoflineStore } from '@/store/use-proofline-store';

type OutputTab = 'linkedin' | 'job_board' | 'hn';

const REGIONS: Region[] = ['global_remote', 'india', 'mena_us'];

const SIGNAL_BADGE: Record<SignalVsNoise, { label: string; cls: string }> = {
  high: {
    label: 'High signal',
    cls: 'border-evidence-border bg-evidence text-evidence-ink',
  },
  medium: {
    label: 'Medium signal',
    cls: 'border-conflict-border bg-conflict text-conflict-ink',
  },
  low: {
    label: 'Low signal / broad',
    cls: 'border-duplicate-border bg-duplicate text-duplicate-ink',
  },
};

function pct(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

function formatLinkedInText(posting: Posting): string {
  const tags = posting.linkedinPost.hashtags.join(' ');
  return [
    posting.linkedinPost.hook,
    '',
    posting.linkedinPost.body,
    '',
    posting.linkedinPost.cta,
    ...(tags ? ['', tags] : []),
  ].join('\n');
}

function formatJobBoardMarkdown(posting: Posting): string {
  const jb = posting.jobBoard;
  const sections = [
    `# ${jb.title}`,
    '',
    jb.summary,
    '',
    `**Location:** ${jb.locationPolicy}`,
    `**Compensation:** ${jb.compensation ?? 'Not listed'}`,
    '',
    '## Responsibilities',
    ...jb.responsibilities.map((r) => `- ${r}`),
    '',
    '## Must-Haves',
    ...jb.mustHaves.map((m) => `- ${m}`),
  ];

  if (jb.niceToHaves.length > 0) {
    sections.push('', '## Nice-to-Haves', ...jb.niceToHaves.map((n) => `- ${n}`));
  }

  sections.push('', '## How to Apply', jb.howToApply);
  return sections.join('\n');
}

function CopyButton({
  text,
  label,
  testId,
}: {
  text: string;
  label: string;
  testId: string;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored if clipboard permissions are denied in headless contexts.
    }
  }

  return (
    <Button
      size="xs"
      variant="outline"
      data-testid={testId}
      onClick={() => void handleCopy()}
    >
      {copied ? (
        <>
          <Check className="size-3.5 text-evidence-solid" />
          Copied
        </>
      ) : (
        <>
          <Copy className="size-3.5" />
          {label}
        </>
      )}
    </Button>
  );
}

type PostingStudioProps = {
  scorecard: Scorecard;
  health: HealthData | null;
};

export function PostingStudio({ scorecard, health }: PostingStudioProps) {
  const {
    jd,
    intake,
    candidates,
    weightsOverride,
    postingRegion,
    postingsScorecardHash,
    baselinePostings,
    rewrittenPostings,
    postingVersionView,
    postingTraces,
    setPostingRegion,
    setPostingVersionView,
    setBaselinePosting,
    setRewrittenPosting,
    setActiveStep,
  } = useProoflineStore();

  const [outputTab, setOutputTab] = useState<OutputTab>('linkedin');
  const [diagExpanded, setDiagExpanded] = useState(false);
  const [loadingMode, setLoadingMode] = useState<
    null | 'generate' | 'rewrite'
  >(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const elapsedSeconds = useElapsedSeconds(loadingMode !== null);

  const hashMatches = postingsScorecardHash === scorecard.hash;
  const unmodifiedDemo = useMemo(
    () =>
      isUnmodifiedDemoPool({
        scorecard,
        candidates,
        weightsOverride,
      }),
    [scorecard, candidates, weightsOverride],
  );

  const demoFixtures = useMemo(() => getRecordedDemoPostings(), []);
  const canUseFixtureForHash =
    unmodifiedDemo &&
    demoFixtures !== null &&
    demoFixtures.scorecardHash === scorecard.hash;

  const diagnostics = useMemo(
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

  const baselineForRegion = hashMatches
    ? baselinePostings[postingRegion] ?? null
    : null;
  const rewrittenForRegion = hashMatches
    ? rewrittenPostings[postingRegion] ?? null
    : null;

  const effectiveVersion: 'v1' | 'v2' =
    postingVersionView === 'v2' && rewrittenForRegion ? 'v2' : 'v1';
  const activePosting: Posting | null =
    effectiveVersion === 'v2' ? rewrittenForRegion : baselineForRegion;

  const activeTraces: TraceStage[] | undefined = hashMatches
    ? effectiveVersion === 'v2'
      ? postingTraces.rewritten[postingRegion]
      : postingTraces.baseline[postingRegion]
    : undefined;
  const primaryTrace = activeTraces?.[activeTraces.length - 1];
  const isFixtureTrace = primaryTrace?.cache === 'fixture';

  const fixtureRewriteAvailable =
    canUseFixtureForHash && Boolean(demoFixtures?.rewritten[postingRegion]);

  const lintResult = useMemo(() => {
    if (!activePosting) return null;
    return lintPosting(activePosting, {
      intakeConflicts: intake?.conflicts ?? null,
    });
  }, [activePosting, intake?.conflicts]);

  const liveDisabled = health !== null && !health.keyConfigured;

  async function callPostingApi(params: {
    mode: 'generate' | 'rewrite';
    region: Region;
  }) {
    const { mode, region } = params;
    setErrorMsg(null);
    setLoadingMode(mode);

    try {
      const current = hashMatches ? baselinePostings[region] ?? null : null;
      const bodyPayload = {
        jd,
        scorecard,
        region,
        diagnostics: mode === 'rewrite' ? diagnostics : null,
        currentPosting: mode === 'rewrite' ? current : null,
        intakeConflicts: intake?.conflicts ?? null,
      };

      const res = await fetch('/api/posting', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });

      const envelope = (await res.json()) as ApiEnvelope<Posting>;
      if (!envelope.ok) {
        setErrorMsg(envelope.error.message);
        return;
      }

      if (mode === 'rewrite') {
        setRewrittenPosting(region, envelope.data, scorecard.hash, envelope.trace);
      } else {
        setBaselinePosting(region, envelope.data, scorecard.hash, envelope.trace);
      }
    } catch {
      setErrorMsg('Network error while generating job posting. Please retry.');
    } finally {
      setLoadingMode(null);
    }
  }

  function handleGenerate(forceLive = false) {
    if (
      !forceLive &&
      canUseFixtureForHash &&
      demoFixtures?.baseline[postingRegion]
    ) {
      setErrorMsg(null);
      setBaselinePosting(
        postingRegion,
        demoFixtures.baseline[postingRegion]!,
        scorecard.hash,
        demoFixtures.traces.baseline[postingRegion] ?? [],
      );
      setPostingVersionView('v1');
      return;
    }
    void callPostingApi({ mode: 'generate', region: postingRegion });
  }

  function handleDiagnoseAndRewrite(forceLive = false) {
    if (
      !forceLive &&
      canUseFixtureForHash &&
      demoFixtures?.rewritten[postingRegion]
    ) {
      setErrorMsg(null);
      setRewrittenPosting(
        postingRegion,
        demoFixtures.rewritten[postingRegion]!,
        scorecard.hash,
        demoFixtures.traces.rewritten[postingRegion] ?? [],
      );
      return;
    }
    void callPostingApi({ mode: 'rewrite', region: postingRegion });
  }

  function handleRegionSwitch(region: Region) {
    setErrorMsg(null);
    setPostingRegion(region);
    // If the user switches to a region without a pre-existing rewrite, show v1 cleanly.
    const nextRewrite = hashMatches ? rewrittenPostings[region] : null;
    if (!nextRewrite) {
      setPostingVersionView('v1');
    }
  }

  return (
    <div data-testid="posting-studio" className="flex flex-col gap-5">
      <LockedScorecardSummary scorecard={scorecard} />

      {/* Pool Diagnostics Banner (shown whenever >= 1 active scored candidate exists) */}
      {diagnostics.poolSize >= 1 && (
        <div
          data-testid="pool-diagnostics-banner"
          className="flex flex-col gap-3 rounded-xl border border-primary/25 bg-accent/45 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-accent-foreground">
                  Pool Diagnostics Available
                </span>
                <Badge
                  variant="outline"
                  className="border-primary/25 bg-card font-mono text-xs tabular-nums text-foreground"
                >
                  N = {diagnostics.poolSize}
                </Badge>
                <Badge
                  variant="outline"
                  className="border-primary/25 bg-card font-mono text-xs tabular-nums text-primary"
                >
                  Signal {pct(diagnostics.signalRatio)}
                </Badge>
                {diagnostics.topLeak && (
                  <Badge
                    variant="outline"
                    className="max-w-full break-all border-conflict-border bg-conflict font-mono text-xs tabular-nums text-conflict-ink"
                  >
                    Top leak: {diagnostics.topLeak.diagnosticKey} (
                    {pct(diagnostics.topLeak.score)})
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                Rewrite the posting for{' '}
                <strong className="font-medium text-foreground">
                  {REGION_LABELS[postingRegion]}
                </strong>{' '}
                to directly target the weakest signals measured in this pool
                {fixtureRewriteAvailable && !rewrittenForRegion
                  ? ' (pre-recorded $0 demo snapshot ready).'
                  : '.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="xs"
                variant="outline"
                data-testid="toggle-diagnostics-panel-btn"
                aria-expanded={diagExpanded}
                onClick={() => setDiagExpanded((prev) => !prev)}
              >
                {diagExpanded ? (
                  <>
                    <ChevronUp className="size-3.5" />
                    Hide diagnostics
                  </>
                ) : (
                  <>
                    <ChevronDown className="size-3.5" />
                    Inspect diagnostics
                  </>
                )}
              </Button>
              <Button
                size="sm"
                data-testid="diagnose-rewrite-btn"
                disabled={
                  loadingMode !== null ||
                  (!fixtureRewriteAvailable && liveDisabled)
                }
                title={
                  !fixtureRewriteAvailable && liveDisabled
                    ? 'Live AI is offline; load the sample demo for the pre-recorded rewrite.'
                    : 'Rewrite posting from pool diagnostics'
                }
                onClick={() => handleDiagnoseAndRewrite(false)}
              >
                {loadingMode === 'rewrite' ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" />
                    Rewriting… {elapsedSeconds}s
                  </>
                ) : (
                  <>
                    <Sparkles className="size-3.5" />
                    Diagnose &amp; Rewrite
                  </>
                )}
              </Button>
            </div>
          </div>

          {diagExpanded && (
            <PoolDiagnosticsPanel
              diagnostics={diagnostics}
              calibrated={weightsOverride !== null}
            />
          )}
        </div>
      )}

      {/* Region Controls & Header Card */}
      <Card className="border border-border bg-card shadow-[0_1px_2px_rgba(22,24,26,0.04)] ring-0">
        <CardHeader className="pb-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <FileText className="size-4 text-primary" />
                <CardTitle className="text-lg">Posting Studio</CardTitle>
              </div>
              <CardDescription>
                Generates clean, bias-neutral job postings directly from your
                locked scorecard — free of resolved JD conflicts and usable with
                zero resumes.
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {primaryTrace && <TraceBadge trace={primaryTrace} />}
              {activePosting && isFixtureTrace && health?.keyConfigured && (
                <Button
                  size="xs"
                  variant="outline"
                  data-testid="rerun-live-posting-btn"
                  disabled={loadingMode !== null}
                  onClick={() =>
                    effectiveVersion === 'v2' && diagnostics.poolSize >= 1
                      ? handleDiagnoseAndRewrite(true)
                      : handleGenerate(true)
                  }
                >
                  <RefreshCw className="size-3" />
                  Re-run live
                </Button>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Region Toggle */}
            <div
              role="group"
              aria-label="Target hiring region"
              className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-surface-subtle p-1"
            >
              {REGIONS.map((region) => {
                const active = postingRegion === region;
                const hasCached = hashMatches && Boolean(baselinePostings[region]);
                return (
                  <button
                    key={region}
                    type="button"
                    data-testid={`region-toggle-${region}`}
                    aria-pressed={active}
                    onClick={() => handleRegionSwitch(region)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${
                      active
                        ? 'bg-primary text-primary-foreground'
                        : 'text-foreground hover:bg-muted'
                    }`}
                  >
                    <span>{REGION_LABELS[region]}</span>
                    {hasCached && !active && (
                      <span
                        title="Ready"
                        className="size-1.5 rounded-full bg-evidence-solid"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {rewrittenForRegion && (
                <div
                  role="group"
                  aria-label="Posting version"
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-subtle p-1"
                >
                  <button
                    type="button"
                    data-testid="version-toggle-v2"
                    aria-pressed={effectiveVersion === 'v2'}
                    onClick={() => setPostingVersionView('v2')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      effectiveVersion === 'v2'
                        ? 'bg-primary text-primary-foreground'
                        : 'text-foreground hover:bg-muted'
                    }`}
                  >
                    Rewritten v2
                  </button>
                  <button
                    type="button"
                    data-testid="version-toggle-v1"
                    aria-pressed={effectiveVersion === 'v1'}
                    onClick={() => setPostingVersionView('v1')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      effectiveVersion === 'v1'
                        ? 'bg-primary text-primary-foreground'
                        : 'text-foreground hover:bg-muted'
                    }`}
                  >
                    Original v1
                  </button>
                </div>
              )}

              {!activePosting ? (
                <Button
                  size="sm"
                  data-testid="generate-posting-btn"
                  disabled={
                    loadingMode !== null ||
                    (!canUseFixtureForHash && liveDisabled)
                  }
                  onClick={() => handleGenerate(false)}
                >
                  {loadingMode === 'generate' ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin" />
                      Generating… {elapsedSeconds}s
                    </>
                  ) : (
                    <>
                      <Sparkles className="size-3.5" />
                      Generate Posting
                    </>
                  )}
                </Button>
              ) : (
                !isFixtureTrace && (
                  <Button
                    size="xs"
                    variant="outline"
                    data-testid="regenerate-posting-btn"
                    disabled={loadingMode !== null || liveDisabled}
                    onClick={() => handleGenerate(true)}
                  >
                    <RefreshCw className="size-3" />
                    Regenerate v1
                  </Button>
                )
              )}
            </div>
          </div>

          {errorMsg && (
            <Alert className="border-gate-border bg-gate text-gate-ink">
              <AlertTitle className="text-gate-ink">
                Posting generation failed
              </AlertTitle>
              <AlertDescription className="text-xs text-gate-ink/90">
                {errorMsg}
              </AlertDescription>
            </Alert>
          )}

          {loadingMode !== null && !activePosting && (
            <div className="space-y-2.5 rounded-lg border border-border bg-surface-subtle p-4">
              <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                <Loader2 className="size-3.5 animate-spin text-primary" />
                <span>
                  Drafting {REGION_LABELS[postingRegion]} posting from locked
                  scorecard… {elapsedSeconds}s
                </span>
              </div>
              <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
              <div className="h-20 w-full animate-pulse rounded bg-muted" />
            </div>
          )}

          {!activePosting && loadingMode === null && (
            <div
              data-testid="posting-empty-state"
              className="flex flex-col gap-3 rounded-lg border border-dashed border-border bg-surface-subtle p-5 text-sm text-muted-foreground"
            >
              <p>
                No posting generated yet for{' '}
                <strong className="font-medium text-foreground">
                  {REGION_LABELS[postingRegion]}
                </strong>
                . Click <strong className="font-medium text-foreground">Generate Posting</strong>{' '}
                to create the LinkedIn post, job-board listing, HN Who&apos;s
                Hiring one-liner, and 3–5 ranked platform recommendations from
                your locked rubric ({scorecard.criteria.length} criteria,{' '}
                {scorecard.impactNodes.length} workflow nodes).
              </p>
              {liveDisabled && !canUseFixtureForHash && (
                <p className="text-xs text-conflict-ink">
                  Live AI is currently paused (no API key configured on this
                  environment). Return to the landing page and click Run sample
                  demo to inspect the pre-recorded Posting Studio.
                </p>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  size="sm"
                  data-testid="generate-posting-empty-btn"
                  disabled={!canUseFixtureForHash && liveDisabled}
                  onClick={() => handleGenerate(false)}
                >
                  <Sparkles className="size-3.5" />
                  Generate Posting
                </Button>
                {diagnostics.poolSize === 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setActiveStep('screen')}
                  >
                    Skip to Screen
                  </Button>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Validated Rewrite Changelog (shown when viewing Rewritten v2) */}
      {effectiveVersion === 'v2' &&
        activePosting &&
        activePosting.changelog.length > 0 && (
          <div
            data-testid="rewrite-changelog-card"
            className="min-w-0 space-y-3 rounded-lg border border-evidence-border bg-evidence/50 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-evidence-solid" />
                <h3 className="text-sm font-semibold text-evidence-ink">
                  Validated Rewrite Changelog ({activePosting.changelog.length})
                </h3>
              </div>
              <span className="text-xs text-evidence-ink/85">
                Every key verified against live pool diagnostics metrics
              </span>
            </div>

            <ul className="space-y-2">
              {activePosting.changelog.map((item, idx) => {
                const metricVal = diagnostics.metrics[item.diagnosticKey];
                return (
                  <li
                    key={`${item.diagnosticKey}-${idx}`}
                    data-testid={`changelog-item-${item.diagnosticKey}`}
                    className="flex min-w-0 flex-wrap items-start justify-between gap-2 rounded-md border border-evidence-border/80 border-l-[3px] border-l-evidence-solid bg-card px-3.5 py-2.5 text-xs shadow-[0_1px_2px_rgba(17,19,21,0.03)]"
                  >
                    <p className="min-w-0 flex-1 break-words leading-relaxed text-foreground">
                      {item.change}
                    </p>
                    <div className="flex max-w-full shrink-0 flex-wrap items-center gap-1.5">
                      <Badge
                        variant="outline"
                        className="max-w-full break-all border-evidence-border bg-evidence font-mono text-xs tabular-nums text-evidence-ink"
                      >
                        {item.diagnosticKey}
                      </Badge>
                      {typeof metricVal === 'number' && (
                        <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                          {pct(metricVal)}
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

      {/* Main Outputs + Platforms + Lint Panel */}
      {activePosting && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
          {/* Left: 3 Output Tabs */}
          <div className="min-w-0 space-y-4">
            <Card className="border border-border bg-card shadow-[0_1px_2px_rgba(22,24,26,0.04)] ring-0">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    role="tablist"
                    aria-label="Posting output formats"
                    className="flex flex-wrap items-center gap-1"
                  >
                    {[
                      { id: 'linkedin' as const, label: 'LinkedIn Post' },
                      { id: 'job_board' as const, label: 'Job Board' },
                      { id: 'hn' as const, label: "HN Who's Hiring Line" },
                    ].map((tab) => {
                      const active = outputTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          data-testid={`output-tab-${tab.id}`}
                          onClick={() => setOutputTab(tab.id)}
                          className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                            active
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border bg-surface-subtle text-foreground hover:bg-muted'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>

                  {outputTab === 'linkedin' && (
                    <CopyButton
                      text={formatLinkedInText(activePosting)}
                      label="Copy post"
                      testId="copy-linkedin-btn"
                    />
                  )}
                  {outputTab === 'job_board' && (
                    <CopyButton
                      text={formatJobBoardMarkdown(activePosting)}
                      label="Copy markdown"
                      testId="copy-job-board-btn"
                    />
                  )}
                  {outputTab === 'hn' && (
                    <CopyButton
                      text={activePosting.hnLine}
                      label="Copy line"
                      testId="copy-hn-btn"
                    />
                  )}
                </div>
              </CardHeader>

              <CardContent className="min-w-0">
                {outputTab === 'linkedin' && (
                  <div
                    data-testid="output-panel-linkedin"
                    className="min-w-0 space-y-3 rounded-lg border border-border bg-surface-subtle p-4 text-sm"
                  >
                    <p className="break-words font-semibold leading-snug text-foreground">
                      {activePosting.linkedinPost.hook}
                    </p>
                    <p className="whitespace-pre-line break-words leading-relaxed text-foreground/90">
                      {activePosting.linkedinPost.body}
                    </p>
                    <p className="break-words font-medium text-primary">
                      {activePosting.linkedinPost.cta}
                    </p>
                    {activePosting.linkedinPost.hashtags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {activePosting.linkedinPost.hashtags.map((tag) => (
                          <Badge
                            key={tag}
                            variant="outline"
                            className="border-border bg-card font-mono text-xs text-muted-foreground"
                          >
                            {tag}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {outputTab === 'job_board' && (
                  <div
                    data-testid="output-panel-job-board"
                    className="min-w-0 space-y-4 rounded-lg border border-border bg-surface-subtle p-4 text-sm"
                  >
                    <div className="space-y-1.5">
                      <h3 className="break-words text-base font-semibold text-foreground">
                        {activePosting.jobBoard.title}
                      </h3>
                      <p className="break-words leading-relaxed text-foreground/90">
                        {activePosting.jobBoard.summary}
                      </p>
                    </div>

                    <div className="grid gap-2 text-xs sm:grid-cols-2">
                      <div className="min-w-0 rounded-md border border-border bg-card p-2.5">
                        <div className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                          Location Policy
                        </div>
                        <div className="mt-1 break-words text-foreground">
                          {activePosting.jobBoard.locationPolicy}
                        </div>
                      </div>
                      <div className="min-w-0 rounded-md border border-border bg-card p-2.5">
                        <div className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                          Compensation
                        </div>
                        <div className="mt-1 break-words text-foreground">
                          {activePosting.jobBoard.compensation ?? (
                            <span className="text-muted-foreground">
                              Not listed (see pay-transparency nudge)
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                        Responsibilities
                      </div>
                      <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-foreground">
                        {activePosting.jobBoard.responsibilities.map((r, i) => (
                          <li key={i} className="break-words">
                            {r}
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                        Must-Haves
                      </div>
                      <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-foreground">
                        {activePosting.jobBoard.mustHaves.map((m, i) => (
                          <li key={i} className="break-words">
                            {m}
                          </li>
                        ))}
                      </ul>
                    </div>

                    {activePosting.jobBoard.niceToHaves.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                          Nice-to-Haves
                        </div>
                        <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-foreground">
                          {activePosting.jobBoard.niceToHaves.map((n, i) => (
                            <li key={i} className="break-words">
                              {n}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="rounded-md border border-border bg-card p-3 text-xs">
                      <div className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                        How to Apply
                      </div>
                      <p className="mt-1 break-words text-foreground">
                        {activePosting.jobBoard.howToApply}
                      </p>
                    </div>
                  </div>
                )}

                {outputTab === 'hn' && (
                  <div
                    data-testid="output-panel-hn"
                    className="min-w-0 space-y-2"
                  >
                    <p className="text-xs text-muted-foreground">
                      Ready to paste directly into the monthly Hacker News
                      &ldquo;Who is hiring?&rdquo; thread.
                    </p>
                    <div className="min-w-0 overflow-x-auto rounded-lg border border-border bg-surface-subtle p-3.5">
                      <code className="block whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-foreground">
                        {activePosting.hnLine}
                      </code>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Deterministic Lint & Scrubbed JD Conflicts Panel */}
            {lintResult && (
              <Card
                data-testid="posting-lint-panel"
                className="border border-border bg-card shadow-[0_1px_2px_rgba(22,24,26,0.04)] ring-0"
              >
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="text-base">
                      Deterministic Lint &amp; Audit
                    </CardTitle>
                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs tabular-nums">
                      <Badge
                        variant="outline"
                        className={
                          lintResult.errorCount === 0
                            ? 'border-evidence-border bg-evidence text-evidence-ink'
                            : 'border-gate-border bg-gate text-gate-ink'
                        }
                      >
                        {lintResult.errorCount}{' '}
                        {lintResult.errorCount === 1 ? 'error' : 'errors'}
                      </Badge>
                      <Badge
                        variant="outline"
                        className={
                          lintResult.warningCount === 0
                            ? 'border-border bg-surface-subtle text-muted-foreground'
                            : 'border-conflict-border bg-conflict text-conflict-ink'
                        }
                      >
                        {lintResult.warningCount}{' '}
                        {lintResult.warningCount === 1 ? 'warning' : 'warnings'}
                      </Badge>
                      <Badge
                        variant="outline"
                        className="border-trace-border bg-trace text-trace-ink"
                      >
                        {lintResult.infoCount}{' '}
                        {lintResult.infoCount === 1 ? 'note' : 'notes'}
                      </Badge>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="min-w-0 space-y-4">
                  {lintResult.findings.length === 0 ? (
                    <div className="flex items-center gap-2 rounded-md border border-evidence-border bg-evidence/60 p-3 text-xs text-evidence-ink">
                      <CheckCircle2 className="size-4 shrink-0 text-evidence-solid" />
                      <span>
                        No inclusive-language warnings, seniority contradictions,
                        or remote/office conflicts found in this draft.
                      </span>
                    </div>
                  ) : (
                    <ul className="space-y-2">
                      {lintResult.findings.map((finding, idx) => {
                        const isError = finding.severity === 'error';
                        const isWarn = finding.severity === 'warning';
                        return (
                          <li
                            key={`${finding.rule}-${idx}`}
                            data-testid={`lint-finding-${finding.rule}`}
                            className={`flex min-w-0 items-start gap-2 rounded-md border p-3 text-xs ${
                              isError
                                ? 'border-gate-border bg-gate text-gate-ink'
                                : isWarn
                                  ? 'border-conflict-border bg-conflict text-conflict-ink'
                                  : 'border-trace-border bg-trace text-trace-ink'
                            }`}
                          >
                            {isError || isWarn ? (
                              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                            ) : (
                              <Info className="mt-0.5 size-3.5 shrink-0" />
                            )}
                            <div className="min-w-0 space-y-0.5">
                              <div className="font-mono text-xs font-semibold uppercase tracking-[0.04em]">
                                {finding.rule.replace(/_/g, ' ')}
                                {finding.match ? ` · "${finding.match}"` : ''}
                              </div>
                              <p className="break-words leading-relaxed">
                                {finding.message}
                              </p>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {/* Distinct Scrubbed Conflicts Audit List */}
                  {lintResult.scrubbedConflicts.length > 0 && (
                    <div
                      data-testid="scrubbed-conflicts-audit"
                      className="min-w-0 space-y-2 border-t border-border pt-3"
                    >
                      <div className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                        Scrubbed from Raw JD during Intake (
                        {lintResult.scrubbedConflicts.length})
                      </div>
                      <ul className="space-y-1.5">
                        {lintResult.scrubbedConflicts.map((c, idx) => (
                          <li
                            key={idx}
                            className="min-w-0 rounded-md border border-border border-l-[3px] border-l-conflict-solid bg-surface-subtle p-3 text-xs"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge
                                variant="outline"
                                className="border-evidence-border bg-evidence px-1.5 py-0 text-xs text-evidence-ink"
                              >
                                Scrubbed
                              </Badge>
                              <span className="break-words text-muted-foreground/85 line-through">
                                {c.jdSays}
                              </span>
                            </div>
                            <p className="mt-1.5 break-words font-medium text-foreground">
                              {c.realitySays}
                            </p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
          </div>

          {/* Right: Ranked Platform Recommendations */}
          <Card
            data-testid="platform-recommendations-card"
            className="h-fit min-w-0 border border-border bg-card shadow-[0_1px_2px_rgba(22,24,26,0.04)] ring-0"
          >
            <CardHeader className="pb-3">
              <CardTitle className="text-base">
                Recommended Platforms ({REGION_LABELS[postingRegion]})
              </CardTitle>
              <CardDescription className="text-xs">
                Ranked highest-signal first for this role&apos;s locked rubric
                and target region.
              </CardDescription>
            </CardHeader>
            <CardContent className="min-w-0 space-y-2.5">
              {activePosting.platforms.map((rec) => {
                const meta = PLATFORM_CATALOG[rec.platformId];
                const signal = SIGNAL_BADGE[rec.signalVsNoise];
                return (
                  <div
                    key={rec.platformId}
                    data-testid={`platform-card-${rec.platformId}`}
                    className="min-w-0 space-y-2 rounded-lg border border-border bg-surface-subtle p-3.5 text-xs"
                  >
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`inline-flex size-6 shrink-0 items-center justify-center rounded-md border font-mono text-xs font-bold tabular-nums ${
                            rec.rank === 1
                              ? 'border-primary bg-primary text-primary-foreground'
                              : rec.rank === 2
                                ? 'border-primary/35 bg-accent text-primary'
                                : 'border-border bg-card text-foreground'
                          }`}
                        >
                          #{rec.rank}
                        </span>
                        <span className="min-w-0 break-words text-sm font-semibold text-foreground">
                          {meta.label}
                        </span>
                      </div>
                      <Badge
                        variant="outline"
                        className={`shrink-0 text-xs ${signal.cls}`}
                      >
                        {signal.label}
                      </Badge>
                    </div>
                    <p className="break-words leading-relaxed text-foreground/90">
                      {rec.why}
                    </p>
                    <div className="rounded border border-border bg-card px-2.5 py-1.5 text-xs text-muted-foreground">
                      <span className="font-semibold text-foreground">Tip:</span>{' '}
                      <span className="break-words">{rec.postingTip}</span>
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>
      )}

      {(activePosting || diagnostics.poolSize >= 1) && (
        <div
          data-testid="posting-next-step-bar"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 shadow-[0_1px_2px_rgba(22,24,26,0.04)]"
        >
          <p className="text-xs text-muted-foreground">
            {diagnostics.poolSize === 0
              ? 'Publish this posting alongside screening — or proceed directly to Screen.'
              : effectiveVersion === 'v2'
                ? 'Rewritten v2 ready. Return to Review or package the shortlist into a Hiring Manager Brief.'
                : 'Scored pool already available. Inspect or rewrite above, then return to Review.'}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {diagnostics.poolSize >= 1 ? (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  data-testid="posting-goto-screen-btn"
                  onClick={() => setActiveStep('screen')}
                >
                  Open Screen
                </Button>
                <Button
                  key={
                    effectiveVersion === 'v2'
                      ? 'review-outline'
                      : 'review-primary'
                  }
                  size="sm"
                  variant={effectiveVersion === 'v2' ? 'outline' : 'default'}
                  data-testid="posting-goto-review-btn"
                  onClick={() => setActiveStep('review')}
                >
                  <span>Continue to Review</span>
                  <ArrowRight className="size-3.5" />
                </Button>
                {effectiveVersion === 'v2' && (
                  <Button
                    size="sm"
                    data-testid="posting-goto-brief-btn"
                    onClick={() => setActiveStep('brief')}
                  >
                    <span>Open Brief</span>
                    <ArrowRight className="size-3.5" />
                  </Button>
                )}
              </>
            ) : (
              <Button
                size="sm"
                data-testid="posting-goto-screen-btn"
                onClick={() => setActiveStep('screen')}
              >
                <span>Continue to Screen</span>
                <ArrowRight className="size-3.5" />
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
