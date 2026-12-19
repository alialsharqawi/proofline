'use client';

import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  FileWarning,
  Loader2,
  Play,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import roleFixture from '@/fixtures/demo/role.json';
import { LockedScorecardSummary } from '@/components/locked-step-views';
import { RankedCandidatesCard } from '@/components/screen/ranked-candidates-card';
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
import {
  buildClientCacheHitTrace,
  buildClientScoreCacheKey,
  DEFAULT_BATCH_CONCURRENCY,
  findDuplicateMatch,
  MAX_SESSION_CANDIDATES,
  readClientScoreCache,
  runConcurrentBatchQueue,
  writeClientScoreCache,
  type BatchWorkerStepResult,
} from '@/lib/client/batch-queue';
import { useElapsedSeconds } from '@/lib/client/use-elapsed-seconds';
import { applyLinkVerdicts } from '@/lib/engine/artifacts';
import type {
  HealthData,
  LinkVerdict,
  ParseResult,
  Scorecard,
  ScoreResponseData,
  TraceStage,
} from '@/lib/schemas';
import {
  useProoflineStore,
  type CandidateRecord,
} from '@/store/use-proofline-store';

const PARSER_FIXTURES = [
  { file: '01-strong-builder.pdf', label: '01 Strong Builder (PDF)' },
  { file: '02-standard.docx', label: '02 Standard (DOCX)' },
  { file: '03-scanned.pdf', label: '03 Scanned (PDF fail)' },
  { file: '04-duplicate-of-01.pdf', label: '04 Duplicate of 01 (PDF)' },
] as const;

type ScreenBatchViewProps = {
  scorecard: Scorecard;
  health: HealthData | null;
};

function makeCandidateId(): string {
  const suffix = Math.random().toString(36).slice(2, 8);
  return `cand_${Date.now().toString(36)}_${suffix}`;
}

export function ScreenBatchView({ scorecard, health }: ScreenBatchViewProps) {
  const {
    jd,
    candidates,
    enqueueCandidates,
    updateCandidate,
    removeCandidate,
    clearCandidates,
    loadSampleDemo,
  } = useProoflineStore();

  const [batchActive, setBatchActive] = useState(false);
  const [batchNotice, setBatchNotice] = useState<string | null>(null);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [pasteFallbacks, setPasteFallbacks] = useState<Record<string, string>>(
    {},
  );
  const [standalonePasteOpen, setStandalonePasteOpen] = useState(false);
  const [standalonePasteName, setStandalonePasteName] = useState('');
  const [standalonePasteText, setStandalonePasteText] = useState('');

  const runningRef = useRef(false);
  const elapsedSeconds = useElapsedSeconds(batchActive);
  const liveDisabled = health !== null && !health.keyConfigured;
  const activeFastModel = health?.fastModel ?? 'gemini-3.5-flash-lite';
  const effectiveAsOf = jd.trim() === roleFixture.jd.trim() ? roleFixture.asOf : null;

  function classifyParsedDocument(
    candidateId: string,
    parseResult: ParseResult,
    trace: TraceStage[],
    emptyFailMessage?: string,
  ): 'ready' | 'duplicate' | 'parse_failed' | 'live_disabled' {
    if (parseResult.quality.level === 'fail') {
      updateCandidate(
        candidateId,
        {
          status: 'parse_failed',
          parse: parseResult,
          errorMessage: emptyFailMessage ?? null,
        },
        trace,
      );
      return 'parse_failed';
    }

    const existingBeforeThis = useProoflineStore
      .getState()
      .candidates.filter(
        (c) =>
          c.id !== candidateId &&
          c.parse !== null &&
          c.status !== 'parse_failed',
      );

    const dup = findDuplicateMatch(existingBeforeThis, parseResult, candidateId);
    if (dup) {
      updateCandidate(
        candidateId,
        {
          status: 'duplicate',
          parse: parseResult,
          duplicateOfId: dup.id,
          duplicateOfLabel: dup.filename,
          errorMessage: null,
        },
        trace,
      );
      return 'duplicate';
    }

    if (liveDisabled) {
      updateCandidate(
        candidateId,
        {
          status: 'error',
          parse: parseResult,
          errorMessage:
            '[llm_unconfigured] Set GOOGLE_GENERATIVE_AI_API_KEY to enable live scoring.',
          retryable: false,
        },
        trace,
      );
      return 'live_disabled';
    }

    updateCandidate(
      candidateId,
      {
        status: 'parsed_ready',
        parse: parseResult,
        errorMessage: null,
      },
      trace,
    );
    return 'ready';
  }

  async function scoreSingleCandidateRequest(
    candidateId: string,
    parse: ParseResult,
    activeScorecard: Scorecard,
  ): Promise<
    BatchWorkerStepResult<{ data: ScoreResponseData; trace: TraceStage[] }>
  > {
    const cacheKey = buildClientScoreCacheKey({
      fastModelId: activeFastModel,
      scorecardHash: activeScorecard.hash,
      rawText: parse.text,
      parseQuality: parse.quality.level,
      asOf: effectiveAsOf,
    });
    const cached = readClientScoreCache(cacheKey);
    if (cached) {
      return {
        ok: true,
        value: {
          data: cached,
          trace: [buildClientCacheHitTrace(activeFastModel)],
        },
      };
    }

    const res = await fetch('/api/score', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scorecard: activeScorecard,
        candidateId,
        text: parse.text,
        parseQuality: parse.quality.level,
        directiveHits: parse.sanitizer.directiveHits,
        ...(effectiveAsOf ? { asOf: effectiveAsOf } : {}),
      }),
    });

    const retryAfterHeader = res.headers.get('Retry-After');
    const retryAfterSeconds = retryAfterHeader
      ? Number.parseInt(retryAfterHeader, 10)
      : undefined;

    const body = (await res.json()) as ApiEnvelope<ScoreResponseData>;
    if (!body.ok) {
      return {
        ok: false,
        code: body.error.code,
        message: body.error.message,
        retryable: body.error.retryable,
        ...(retryAfterSeconds !== undefined && Number.isFinite(retryAfterSeconds)
          ? { retryAfterSeconds }
          : {}),
      };
    }

    writeClientScoreCache(cacheKey, body.data);
    return {
      ok: true,
      value: {
        data: body.data,
        trace: body.trace,
      },
    };
  }

  async function verifyCandidateLinksNonFatal(
    candidateId: string,
    scoreData: ScoreResponseData,
  ): Promise<{
    data: ScoreResponseData;
    linkVerdicts: LinkVerdict[];
    trace: TraceStage[];
  }> {
    if (scoreData.links.length === 0) {
      return { data: scoreData, linkVerdicts: [], trace: [] };
    }

    try {
      const res = await fetch('/api/verify-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candidateId,
          links: scoreData.links.slice(0, 3).map((link) => ({
            url: link.url,
            claimText: link.claimText,
            criterionIds: link.criterionIds,
          })),
          claimedStack: scoreData.llm.claimedExpertSkills.slice(0, 20),
        }),
      });
      if (!res.ok) {
        return { data: scoreData, linkVerdicts: [], trace: [] };
      }
      const body = (await res.json()) as ApiEnvelope<LinkVerdict[]>;
      if (!body.ok || !Array.isArray(body.data)) {
        return { data: scoreData, linkVerdicts: [], trace: [] };
      }

      const nextVerification = applyLinkVerdicts(
        scoreData.verification,
        body.data,
        scoreData.llm.criteria,
      );
      return {
        data: {
          ...scoreData,
          verification: nextVerification,
        },
        linkVerdicts: body.data,
        trace: body.trace,
      };
    } catch {
      // Non-fatal fallback: keep scoreData with unverified links on verify-links error.
      return { data: scoreData, linkVerdicts: [], trace: [] };
    }
  }

  async function runScoringQueueForIds(targetIds: string[]) {
    if (targetIds.length === 0) return;

    await runConcurrentBatchQueue<
      string,
      {
        data: ScoreResponseData;
        linkVerdicts: LinkVerdict[];
        trace: TraceStage[];
      }
    >({
      items: targetIds,
      concurrency: DEFAULT_BATCH_CONCURRENCY,
      retryDelaysMs: [1_000, 3_000],
      onAttemptStart: (candId, attempt) => {
        updateCandidate(candId, {
          status: 'scoring',
          attempts: attempt,
          errorMessage: null,
        });
      },
      onItemComplete: (candId, outcome) => {
        const latestScorecard = useProoflineStore.getState().scorecard;
        if (outcome.ok) {
          updateCandidate(
            candId,
            {
              status: 'scored',
              scoreData: outcome.value.data,
              linkVerdicts: outcome.value.linkVerdicts,
              scoredAgainstHash: latestScorecard?.hash ?? scorecard.hash,
              errorMessage: null,
              retryable: false,
              attempts: outcome.attempts,
            },
            outcome.value.trace,
          );
        } else {
          if (
            outcome.code === 'budget_exhausted' ||
            outcome.code === 'llm_unconfigured'
          ) {
            setBatchError(`[${outcome.code}] ${outcome.message}`);
          }
          updateCandidate(candId, {
            status: 'error',
            errorMessage: `[${outcome.code}] ${outcome.message}`,
            retryable: outcome.retryable,
            attempts: outcome.attempts,
          });
        }
      },
      worker: async (candId) => {
        const currentState = useProoflineStore.getState();
        const record = currentState.candidates.find((c) => c.id === candId);
        const activeScorecard = currentState.scorecard ?? scorecard;
        if (!record || !record.parse) {
          return {
            ok: false,
            code: 'bad_request',
            message: 'Missing parsed resume text.',
            retryable: false,
          };
        }
        const scoreOutcome = await scoreSingleCandidateRequest(
          candId,
          record.parse,
          activeScorecard,
        );
        if (!scoreOutcome.ok) {
          return scoreOutcome;
        }
        const verified = await verifyCandidateLinksNonFatal(
          candId,
          scoreOutcome.value.data,
        );
        return {
          ok: true,
          value: {
            data: verified.data,
            linkVerdicts: verified.linkVerdicts,
            trace: [...scoreOutcome.value.trace, ...verified.trace],
          },
        };
      },
    });
  }

  async function processUploadedFiles(
    items: ReadonlyArray<{ file: File; filename: string }>,
  ) {
    if (items.length === 0 || runningRef.current) return;
    runningRef.current = true;
    setBatchActive(true);
    setBatchError(null);
    setBatchNotice(null);

    try {
      const entries = items.map((item) => ({
        id: makeCandidateId(),
        filename: item.filename,
        file: item.file,
      }));

      const { acceptedIds, cappedCount } = enqueueCandidates(
        entries.map(({ id, filename }) => ({ id, filename })),
      );

      if (cappedCount > 0) {
        setBatchNotice(
          `Session cap is ${MAX_SESSION_CANDIDATES} resumes; ${cappedCount} extra file${cappedCount === 1 ? ' was' : 's were'} skipped.`,
        );
      }

      if (acceptedIds.length === 0) {
        return;
      }

      const acceptedEntries = entries.filter((e) => acceptedIds.includes(e.id));
      const readyToScoreIds: string[] = [];

      // Step 1: Guarded server parse + client dedup before scoring (sequential parse keeps dedup order deterministic)
      for (const entry of acceptedEntries) {
        updateCandidate(entry.id, { status: 'parsing', errorMessage: null });

        try {
          const formData = new FormData();
          formData.append('file', entry.file);
          const res = await fetch('/api/parse', {
            method: 'POST',
            body: formData,
          });
          const body = (await res.json()) as ApiEnvelope<ParseResult>;

          if (!body.ok) {
            updateCandidate(entry.id, {
              status: 'error',
              errorMessage: `[${body.error.code}] ${body.error.message}`,
              retryable: body.error.retryable,
            });
            continue;
          }

          const classification = classifyParsedDocument(
            entry.id,
            body.data,
            body.trace,
          );
          if (classification === 'ready') {
            readyToScoreIds.push(entry.id);
          } else if (classification === 'live_disabled') {
            setBatchError(
              'Live AI scoring is disabled because GOOGLE_GENERATIVE_AI_API_KEY is not configured.',
            );
          }
        } catch {
          updateCandidate(entry.id, {
            status: 'error',
            errorMessage: 'Network error while calling /api/parse.',
            retryable: true,
          });
        }
      }

      // Step 2: Score non-duplicate, readable resumes with 2 parallel workers
      if (readyToScoreIds.length > 0) {
        await runScoringQueueForIds(readyToScoreIds);
      }
    } finally {
      runningRef.current = false;
      setBatchActive(false);
    }
  }

  async function runFixtures(filenames: ReadonlyArray<string>) {
    if (runningRef.current) return;
    setBatchError(null);
    const loaded: Array<{ file: File; filename: string }> = [];

    for (const filename of filenames) {
      try {
        const res = await fetch(`/fixtures/${filename}`);
        if (!res.ok) {
          setBatchError(`Could not load fixture /fixtures/${filename}.`);
          continue;
        }
        const blob = await res.blob();
        loaded.push({
          file: new File([blob], filename, { type: blob.type }),
          filename,
        });
      } catch {
        setBatchError(`Network error loading fixture ${filename}.`);
      }
    }

    if (loaded.length > 0) {
      await processUploadedFiles(loaded);
    }
  }

  async function recoverFailedParseWithPaste(candidateId: string) {
    const textToParse = pasteFallbacks[candidateId]?.trim() ?? '';
    if (!textToParse || runningRef.current) return;

    runningRef.current = true;
    setBatchActive(true);
    setBatchError(null);

    try {
      updateCandidate(candidateId, { status: 'parsing', errorMessage: null });
      const res = await fetch('/api/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pasteText: textToParse }),
      });
      const body = (await res.json()) as ApiEnvelope<ParseResult>;
      if (!body.ok) {
        updateCandidate(candidateId, {
          status: 'parse_failed',
          errorMessage: `[${body.error.code}] ${body.error.message}`,
        });
        return;
      }

      const classification = classifyParsedDocument(
        candidateId,
        body.data,
        body.trace,
        'Pasted text is still too short or unreadable (requires ≥ 300 readable characters).',
      );
      if (classification === 'ready') {
        await runScoringQueueForIds([candidateId]);
      } else if (classification === 'live_disabled') {
        setBatchError(
          'Live AI scoring is disabled because GOOGLE_GENERATIVE_AI_API_KEY is not configured.',
        );
      }
    } finally {
      runningRef.current = false;
      setBatchActive(false);
    }
  }

  async function submitStandalonePaste() {
    const raw = standalonePasteText.trim();
    if (!raw || runningRef.current) return;
    const label =
      standalonePasteName.trim().length > 0
        ? standalonePasteName.trim()
        : `Pasted resume #${candidates.length + 1}`;

    runningRef.current = true;
    setBatchActive(true);
    setBatchError(null);

    try {
      const candId = makeCandidateId();
      const { acceptedIds } = enqueueCandidates([
        { id: candId, filename: label },
      ]);
      if (acceptedIds.length === 0) {
        setBatchNotice(
          `Session cap of ${MAX_SESSION_CANDIDATES} resumes reached.`,
        );
        return;
      }

      updateCandidate(candId, { status: 'parsing', errorMessage: null });
      const res = await fetch('/api/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pasteText: raw }),
      });
      const body = (await res.json()) as ApiEnvelope<ParseResult>;
      if (!body.ok) {
        updateCandidate(candId, {
          status: 'error',
          errorMessage: `[${body.error.code}] ${body.error.message}`,
          retryable: false,
        });
        return;
      }

      const classification = classifyParsedDocument(
        candId,
        body.data,
        body.trace,
      );
      if (classification === 'ready') {
        await runScoringQueueForIds([candId]);
      } else if (classification === 'live_disabled') {
        setBatchError(
          'Live AI scoring is disabled because GOOGLE_GENERATIVE_AI_API_KEY is not configured.',
        );
      }

      setStandalonePasteName('');
      setStandalonePasteText('');
      setStandalonePasteOpen(false);
    } finally {
      runningRef.current = false;
      setBatchActive(false);
    }
  }

  async function retryCandidateScoring(cand: CandidateRecord) {
    if (runningRef.current || !cand.parse) return;
    runningRef.current = true;
    setBatchActive(true);
    setBatchError(null);
    try {
      await runScoringQueueForIds([cand.id]);
    } finally {
      runningRef.current = false;
      setBatchActive(false);
    }
  }

  const counts = {
    total: candidates.length,
    scored: candidates.filter((c) => c.status === 'scored').length,
    inFlight: candidates.filter(
      (c) =>
        c.status === 'queued' ||
        c.status === 'parsing' ||
        c.status === 'parsed_ready' ||
        c.status === 'scoring',
    ).length,
    duplicates: candidates.filter((c) => c.status === 'duplicate').length,
    parseFailed: candidates.filter((c) => c.status === 'parse_failed').length,
    errors: candidates.filter((c) => c.status === 'error').length,
  };

  return (
    <div className="flex flex-col gap-5">
      <LockedScorecardSummary scorecard={scorecard} />

      <Alert className="border-border bg-surface-subtle">
        <AlertTitle className="text-xs font-semibold text-foreground">
          Privacy notice (Google AI Studio)
        </AlertTitle>
        <AlertDescription className="text-xs leading-relaxed text-muted-foreground">
          Live AI scoring sends sanitized resume text to Google AI Studio. Do
          not upload real personal resumes—use the built-in fictional fixtures
          or synthetic resumes only.
        </AlertDescription>
      </Alert>

      {/* Batch Upload & Queue Card */}
      <Card className="border border-border bg-card shadow-[0_1px_2px_rgba(22,24,26,0.04)] ring-0">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Upload className="size-4 text-primary" />
              <CardTitle className="text-lg">
                Batch Resume Screening ({counts.total} / {MAX_SESSION_CANDIDATES})
              </CardTitle>
              {batchActive && (
                <Badge
                  variant="outline"
                  data-testid="batch-active-badge"
                  className="border-trace-border bg-trace font-mono text-[12.5px] tabular-nums text-trace-ink"
                >
                  <Loader2 className="mr-1 size-3 animate-spin" />
                  Scoring batch… {elapsedSeconds}s
                </Badge>
              )}
            </div>
            <CardDescription className="mt-1">
              Upload up to 20 PDF/DOCX resumes (≤ 4 MB each). Proofline parses,
              guards unreadable scans, deduplicates at $0, and runs 2-pass
              rubric + blind entailment verification with {DEFAULT_BATCH_CONCURRENCY}{' '}
              parallel workers.
            </CardDescription>
          </div>

          {candidates.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              disabled={batchActive}
              onClick={clearCandidates}
            >
              Clear queue
            </Button>
          )}
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <label
              className={`inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg border border-input bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted ${
                batchActive || counts.total >= MAX_SESSION_CANDIDATES
                  ? 'pointer-events-none opacity-50'
                  : ''
              }`}
            >
              <Upload className="size-3.5 text-primary" />
              <span>Upload PDF / DOCX files</span>
              <input
                type="file"
                multiple
                data-testid="resume-file-input"
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                disabled={batchActive || counts.total >= MAX_SESSION_CANDIDATES}
                onChange={(event) => {
                  const fileList = event.target.files;
                  if (fileList && fileList.length > 0) {
                    const selected = Array.from(fileList).map((file) => ({
                      file,
                      filename: file.name,
                    }));
                    void processUploadedFiles(selected);
                  }
                  event.target.value = '';
                }}
                className="sr-only"
              />
            </label>

            <Button
              size="sm"
              data-testid="run-all-fixtures-btn"
              disabled={
                batchActive ||
                liveDisabled ||
                counts.total >= MAX_SESSION_CANDIDATES
              }
              title={
                liveDisabled
                  ? 'Set GOOGLE_GENERATIVE_AI_API_KEY to enable live scoring.'
                  : undefined
              }
              onClick={() =>
                void runFixtures(PARSER_FIXTURES.map((f) => f.file))
              }
            >
              <Play className="size-3.5" />
              Run 4 Parser Fixtures (01–04)
            </Button>

            <Button
              size="sm"
              variant="outline"
              disabled={batchActive || counts.total >= MAX_SESSION_CANDIDATES}
              onClick={() => setStandalonePasteOpen((prev) => !prev)}
            >
              <ClipboardPaste className="size-3.5" />
              Paste resume text
            </Button>

            <Button
              size="sm"
              variant="secondary"
              data-testid="screen-load-demo-btn"
              disabled={batchActive}
              onClick={loadSampleDemo}
            >
              Load 12-candidate sample demo ($0)
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-muted-foreground">
              Parser check fixtures (01–04):
            </span>
            {PARSER_FIXTURES.map((fixture) => (
              <Button
                key={fixture.file}
                variant="outline"
                size="xs"
                disabled={batchActive || counts.total >= MAX_SESSION_CANDIDATES}
                onClick={() => void runFixtures([fixture.file])}
              >
                {fixture.label}
              </Button>
            ))}
          </div>

          {standalonePasteOpen && (
            <div className="flex flex-col gap-2.5 rounded-lg border border-border bg-surface-subtle p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">
                  Paste Synthetic Resume Text
                </span>
                <input
                  type="text"
                  placeholder="Optional label (e.g. Tariq Mansour)"
                  value={standalonePasteName}
                  maxLength={80}
                  onChange={(e) => setStandalonePasteName(e.target.value)}
                  className="h-7 rounded-md border border-input bg-card px-2.5 text-xs"
                />
              </div>
              <Textarea
                rows={5}
                placeholder="Paste fictional resume text here (minimum 300 characters)..."
                value={standalonePasteText}
                onChange={(e) => setStandalonePasteText(e.target.value)}
              />
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  disabled={batchActive || standalonePasteText.trim().length < 20}
                  onClick={() => void submitStandalonePaste()}
                >
                  Parse &amp; Score Text
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setStandalonePasteOpen(false)}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}

          {batchNotice && (
            <Alert className="border-conflict-border bg-conflict text-conflict-ink">
              <AlertDescription className="text-xs text-conflict-ink">
                {batchNotice}
              </AlertDescription>
            </Alert>
          )}

          {batchError && (
            <Alert className="border-gate-border bg-gate text-gate-ink">
              <AlertTitle className="text-xs font-semibold text-gate-ink">
                Batch screening warning
              </AlertTitle>
              <AlertDescription className="text-xs text-gate-ink/90">
                {batchError}
              </AlertDescription>
            </Alert>
          )}

          {/* Queue Summary Strip */}
          {candidates.length > 0 && (
            <div
              data-testid="queue-summary-strip"
              className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface-subtle px-3.5 py-2.5 text-xs"
            >
              <Badge
                variant="outline"
                className="border-evidence-border bg-evidence font-mono tabular-nums text-evidence-ink"
              >
                Scored: {counts.scored}
              </Badge>
              {counts.inFlight > 0 && (
                <Badge
                  variant="outline"
                  className="border-trace-border bg-trace font-mono tabular-nums text-trace-ink"
                >
                  Active: {counts.inFlight}
                </Badge>
              )}
              <Badge
                variant="outline"
                className="border-duplicate-border bg-duplicate font-mono tabular-nums text-duplicate-ink"
              >
                Duplicates ($0): {counts.duplicates}
              </Badge>
              <Badge
                variant="outline"
                className={`font-mono tabular-nums ${
                  counts.parseFailed > 0
                    ? 'border-gate-border bg-gate text-gate-ink'
                    : 'border-border bg-card text-muted-foreground'
                }`}
              >
                Parse failed: {counts.parseFailed}
              </Badge>
              {counts.errors > 0 && (
                <Badge
                  variant="outline"
                  className="border-gate-border bg-gate font-mono tabular-nums text-gate-ink"
                >
                  Errors: {counts.errors}
                </Badge>
              )}
            </div>
          )}

          {/* Per-File Queue Status List */}
          {candidates.length > 0 && (
            <div className="flex flex-col gap-2">
              {candidates.map((cand) => {
                const latestScoreTrace = [...cand.traces]
                  .reverse()
                  .find((t) => t.stage === 'score');
                const latestEntailTrace = [...cand.traces]
                  .reverse()
                  .find((t) => t.stage === 'entail');
                const latestLinksTrace = [...cand.traces]
                  .reverse()
                  .find((t) => t.stage === 'verify_links');

                return (
                  <div
                    key={cand.id}
                    data-testid={`queue-item-${cand.filename}`}
                    className="flex flex-col gap-2.5 rounded-lg border border-border bg-card p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
                        <span className="font-medium text-foreground">
                          {cand.filename}
                        </span>

                        {cand.status === 'queued' && (
                          <Badge variant="outline" className="text-[12.5px]">
                            Queued
                          </Badge>
                        )}

                        {cand.status === 'parsing' && (
                          <Badge
                            variant="outline"
                            className="border-trace-border bg-trace text-[12.5px] text-trace-ink"
                          >
                            <Loader2 className="mr-1 size-3 animate-spin" />
                            Parsing…
                          </Badge>
                        )}

                        {(cand.status === 'parsed_ready' ||
                          cand.status === 'scoring') && (
                          <Badge
                            variant="outline"
                            className="border-trace-border bg-trace font-mono text-[12.5px] tabular-nums text-trace-ink"
                          >
                            <Loader2 className="mr-1 size-3 animate-spin" />
                            Scoring (pass 1+2
                            {cand.attempts > 1
                              ? `, retry ${cand.attempts - 1}`
                              : ''}
                            )…
                          </Badge>
                        )}

                        {cand.status === 'scored' && (
                          <Badge
                            variant="outline"
                            className="border-evidence-border bg-evidence text-[12.5px] text-evidence-ink"
                          >
                            <CheckCircle2 className="mr-1 size-3 text-evidence-solid" />
                            Scored
                          </Badge>
                        )}

                        {cand.status === 'duplicate' && (
                          <Badge
                            variant="outline"
                            className="h-auto max-w-full whitespace-normal break-words border-duplicate-border bg-duplicate py-0.5 text-left text-[12.5px] text-duplicate-ink"
                          >
                            <Copy className="mr-1 size-3 shrink-0 text-duplicate-solid" />
                            <span>
                              Duplicate of {cand.duplicateOfLabel ?? 'earlier file'}
                            </span>
                          </Badge>
                        )}

                        {cand.status === 'parse_failed' && (
                          <Badge
                            variant="outline"
                            className="border-gate-border bg-gate text-[12.5px] text-gate-ink"
                          >
                            <FileWarning className="mr-1 size-3 text-gate-solid" />
                            Unreadable file ({cand.parse?.quality.flags.join(', ') || 'fail'})
                          </Badge>
                        )}

                        {cand.status === 'error' && (
                          <Badge
                            variant="outline"
                            className="border-gate-border bg-gate text-[12.5px] text-gate-ink"
                          >
                            <AlertTriangle className="mr-1 size-3 text-gate-solid" />
                            Failed
                          </Badge>
                        )}

                        {cand.status === 'scored' &&
                          cand.scoredAgainstHash &&
                          cand.scoredAgainstHash !== scorecard.hash && (
                            <Badge
                              variant="outline"
                              className="border-conflict-border bg-conflict text-[12.5px] text-conflict-ink"
                            >
                              Stale rubric hash · re-score needed
                            </Badge>
                          )}

                        {latestScoreTrace && (
                          <span className="inline-flex flex-wrap items-center gap-1 font-mono text-[12.5px] tabular-nums text-muted-foreground">
                            {latestScoreTrace.model && (
                              <span className="rounded border border-trace-border bg-trace/70 px-1.5 py-0.5 text-trace-ink">
                                {latestScoreTrace.model}
                              </span>
                            )}
                            <span>
                              score:{latestScoreTrace.latencyMs}ms (
                              {latestScoreTrace.cache})
                              {latestEntailTrace
                                ? ` · entail:${latestEntailTrace.latencyMs}ms (${latestEntailTrace.cache})`
                                : ''}
                              {latestLinksTrace
                                ? ` · links:${cand.linkVerdicts.length} (${latestLinksTrace.cache})`
                                : ''}
                            </span>
                            {latestScoreTrace.fallbackReason && (
                              <span className="text-trace-ink">
                                · {latestScoreTrace.fallbackReason}
                              </span>
                            )}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {((cand.status === 'error' && cand.parse) ||
                          (cand.status === 'scored' &&
                            cand.scoredAgainstHash !== null &&
                            cand.scoredAgainstHash !== scorecard.hash &&
                            cand.parse)) && (
                          <Button
                            size="xs"
                            variant="outline"
                            disabled={batchActive || liveDisabled}
                            onClick={() => void retryCandidateScoring(cand)}
                          >
                            <RefreshCw className="size-3" />
                            Retry
                          </Button>
                        )}
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          disabled={batchActive}
                          aria-label={`Remove ${cand.filename}`}
                          onClick={() => removeCandidate(cand.id)}
                        >
                          <Trash2 className="size-3.5 text-muted-foreground" />
                        </Button>
                      </div>
                    </div>

                    {cand.errorMessage && (
                      <p className="text-xs text-gate-ink">{cand.errorMessage}</p>
                    )}

                    {/* Inline Paste Fallback on Unreadable / Scanned Files (spec §6) */}
                    {cand.status === 'parse_failed' && (
                      <div
                        data-testid={`paste-fallback-${cand.filename}`}
                        className="flex flex-col gap-2 rounded-md border border-gate-border bg-surface-subtle p-3"
                      >
                        <p className="text-xs font-medium text-gate-ink">
                          We couldn&apos;t read this file reliably. Paste the
                          resume text below to parse and score it without
                          restarting your batch.
                        </p>
                        <Textarea
                          rows={4}
                          placeholder="Paste fictional resume text here (≥ 300 characters)..."
                          value={pasteFallbacks[cand.id] ?? ''}
                          onChange={(e) =>
                            setPasteFallbacks((prev) => ({
                              ...prev,
                              [cand.id]: e.target.value,
                            }))
                          }
                        />
                        <div>
                          <Button
                            size="xs"
                            disabled={
                              batchActive ||
                              !(pasteFallbacks[cand.id]?.trim().length)
                            }
                            onClick={() =>
                              void recoverFailedParseWithPaste(cand.id)
                            }
                          >
                            Parse &amp; score pasted text
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Ranked Shortlist */}
      <RankedCandidatesCard
        scorecard={scorecard}
        candidates={candidates}
        showOpenReviewCta
      />
    </div>
  );
}
