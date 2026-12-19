'use client';

import { useState } from 'react';
import { ArrowLeft, FileText, Lock, Upload } from 'lucide-react';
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
import type { ParseResult, Scorecard } from '@/lib/schemas';
import { useProoflineStore } from '@/store/use-proofline-store';

const PARSER_FIXTURES = [
  { file: '01-strong-builder.pdf', label: '01 Strong Builder (PDF)' },
  { file: '02-standard.docx', label: '02 Standard (DOCX)' },
  { file: '03-scanned.pdf', label: '03 Scanned (PDF fail)' },
  { file: '04-duplicate-of-01.pdf', label: '04 Duplicate of 01 (PDF)' },
] as const;

type ParsedRecord = {
  id: string;
  label: string;
  result: ParseResult;
  latencyMs: number;
  duplicateOf: string | null;
};

function findDuplicateOf(
  existing: ParsedRecord[],
  candidate: ParseResult,
): string | null {
  for (const record of existing) {
    const prev = record.result.dedupe;
    const next = candidate.dedupe;
    if (prev.emailKey && next.emailKey && prev.emailKey === next.emailKey) {
      return record.label;
    }
    if (prev.phoneKey && next.phoneKey && prev.phoneKey === next.phoneKey) {
      return record.label;
    }
    if (
      candidate.text.trim().length > 0 &&
      prev.textHash === next.textHash
    ) {
      return record.label;
    }
  }
  return null;
}

function LockedScorecardSummary({ scorecard }: { scorecard: Scorecard }) {
  const { setActiveStep } = useProoflineStore();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
          <Lock className="mr-1 size-3" />
          Locked Scorecard
        </Badge>
        <span className="font-semibold text-foreground">
          {scorecard.roleTitle}
        </span>
        <span className="text-muted-foreground">·</span>
        {scorecard.topPriorities.map((cid) => {
          const crit = scorecard.criteria.find((c) => c.id === cid);
          if (!crit) return null;
          return (
            <Badge key={cid} variant="outline" className="text-[11px]">
              {crit.name} ({crit.weight})
            </Badge>
          );
        })}
        <span className="font-mono text-[11px] text-muted-foreground">
          sha256:{scorecard.hash.slice(0, 12)}
        </span>
      </div>
      <Button
        size="xs"
        variant="ghost"
        onClick={() => setActiveStep('role')}
      >
        <ArrowLeft className="size-3.5" />
        Back to Role
      </Button>
    </div>
  );
}

export function PostingUnlockedView({ scorecard }: { scorecard: Scorecard }) {
  const { setActiveStep } = useProoflineStore();
  return (
    <div className="flex flex-col gap-5">
      <LockedScorecardSummary scorecard={scorecard} />
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <FileText className="size-4 text-muted-foreground" />
            <CardTitle className="text-lg">
              Posting Studio — Unlocked from Locked Scorecard
            </CardTitle>
          </div>
          <CardDescription>
            Your locked scorecard ({scorecard.criteria.length} criteria,{' '}
            {scorecard.impactNodes.length} impact nodes) is ready to generate
            LinkedIn hooks, job-board copy, HN lines, and regional platform
            picks with zero resumes required.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border p-3.5">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Locked Priorities
              </div>
              <ul className="mt-2 space-y-1.5 text-sm">
                {scorecard.criteria.map((c) => (
                  <li
                    key={c.id}
                    className="flex items-center justify-between gap-2"
                  >
                    <span>
                      <span className="font-mono text-xs text-muted-foreground">
                        {c.id}
                      </span>{' '}
                      {c.name}
                    </span>
                    <Badge variant={c.dealbreaker ? 'destructive' : 'outline'}>
                      {c.dealbreaker
                        ? c.weight === 0
                          ? `Gate ≥${c.gateMin}`
                          : `Gate · ${c.weight}`
                        : `${c.weight}`}
                    </Badge>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-lg border p-3.5">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Role Impact Workflows
              </div>
              <ul className="mt-2 space-y-2 text-sm">
                {scorecard.impactNodes.map((n) => (
                  <li key={n.id}>
                    <div className="font-medium">{n.label}</div>
                    <div className="text-xs text-muted-foreground">
                      {n.workflow}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <Alert>
            <AlertTitle>Ready for Ticket 6 (Posting Studio)</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              <span>
                The Posting Studio generator, inclusive lint panel, and
                Pool Diagnostics rewrite loop wire directly onto this locked
                scorecard in T6.
              </span>
              <Button size="sm" onClick={() => setActiveStep('screen')}>
                Go to Screen
              </Button>
            </AlertDescription>
          </Alert>
        </CardContent>
      </Card>
    </div>
  );
}

export function ScreenUnlockedView({ scorecard }: { scorecard: Scorecard }) {
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [records, setRecords] = useState<ParsedRecord[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [pasteText, setPasteText] = useState('');

  function appendRecord(label: string, result: ParseResult, latencyMs: number) {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setRecords((prev) => {
      const duplicateOf = findDuplicateOf(prev, result);
      return [{ id, label, result, latencyMs, duplicateOf }, ...prev];
    });
    setActiveId(id);
  }

  async function submitFile(file: File, label = file.name) {
    setParsing(true);
    setParseError(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/parse', { method: 'POST', body: formData });
      const body = (await res.json()) as ApiEnvelope<ParseResult>;
      if (!body.ok) {
        setParseError(`[${body.error.code}] ${body.error.message}`);
        return;
      }
      appendRecord(label, body.data, body.trace[0]?.latencyMs ?? 0);
    } catch {
      setParseError('Failed to call /api/parse.');
    } finally {
      setParsing(false);
    }
  }

  async function runFixture(filename: string) {
    setParsing(true);
    setParseError(null);
    try {
      const fixtureRes = await fetch(`/fixtures/${filename}`);
      if (!fixtureRes.ok) {
        setParseError(`Could not load fixture /fixtures/${filename}.`);
        return;
      }
      const blob = await fixtureRes.blob();
      const file = new File([blob], filename, { type: blob.type });
      await submitFile(file, filename);
    } catch {
      setParseError(`Failed to load fixture ${filename}.`);
      setParsing(false);
    }
  }

  async function submitPaste() {
    if (!pasteText.trim()) return;
    setParsing(true);
    setParseError(null);
    try {
      const res = await fetch('/api/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pasteText }),
      });
      const body = (await res.json()) as ApiEnvelope<ParseResult>;
      if (!body.ok) {
        setParseError(`[${body.error.code}] ${body.error.message}`);
        return;
      }
      appendRecord('Pasted resume text', body.data, body.trace[0]?.latencyMs ?? 0);
    } catch {
      setParseError('Failed to call /api/parse.');
    } finally {
      setParsing(false);
    }
  }

  const activeRecord =
    records.find((r) => r.id === activeId) ?? records[0] ?? null;

  return (
    <div className="flex flex-col gap-5">
      <LockedScorecardSummary scorecard={scorecard} />

      <Alert>
        <AlertTitle>Privacy Notice (Google AI Studio)</AlertTitle>
        <AlertDescription>
          Live AI scoring uses Google AI Studio. Do not upload real personal
          resumes—use the built-in fictional fixtures or synthetic resumes only.
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Upload className="size-4 text-muted-foreground" />
            <CardTitle className="text-lg">
              Screen Resumes (Guarded Parse Active · Batch Scoring in T3)
            </CardTitle>
          </div>
          <CardDescription>
            Upload PDF/DOCX resumes (≤ 4 MB) or run the 4 fictional fixtures to
            verify parsing, gibberish guard, paste fallback, and duplicate
            detection against this locked scorecard.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="file"
              accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              disabled={parsing}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) {
                  void submitFile(file);
                }
                event.target.value = '';
              }}
              className="text-sm file:mr-3 file:rounded-md file:border file:border-input file:bg-secondary file:px-3 file:py-1.5 file:text-sm file:font-medium"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            {PARSER_FIXTURES.map((fixture) => (
              <Button
                key={fixture.file}
                variant="outline"
                size="sm"
                disabled={parsing}
                onClick={() => void runFixture(fixture.file)}
              >
                {fixture.label}
              </Button>
            ))}
          </div>

          {parseError && (
            <Alert variant="destructive">
              <AlertTitle>Parse error</AlertTitle>
              <AlertDescription>{parseError}</AlertDescription>
            </Alert>
          )}

          {records.length > 0 && (
            <div className="flex flex-wrap gap-2 border-t pt-3">
              {records.map((rec) => (
                <Button
                  key={rec.id}
                  variant={rec.id === activeRecord?.id ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setActiveId(rec.id)}
                >
                  {rec.label} · {rec.result.quality.level}
                  {rec.duplicateOf ? ' · ⧉ duplicate' : ''}
                </Button>
              ))}
            </div>
          )}

          {activeRecord && (
            <div className="flex flex-col gap-3 rounded-lg border bg-muted/20 p-4">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-foreground">
                  {activeRecord.label}
                </span>
                <Badge variant="outline">{activeRecord.result.kind}</Badge>
                <Badge
                  variant={
                    activeRecord.result.quality.level === 'fail'
                      ? 'destructive'
                      : activeRecord.result.quality.level === 'warn'
                        ? 'secondary'
                        : 'default'
                  }
                >
                  quality: {activeRecord.result.quality.level}
                </Badge>
                <Badge variant="outline">{activeRecord.latencyMs} ms</Badge>
                {activeRecord.duplicateOf && (
                  <Badge variant="secondary">
                    ⧉ Duplicate of {activeRecord.duplicateOf}
                  </Badge>
                )}
              </div>

              {activeRecord.result.quality.level === 'fail' ? (
                <div className="flex flex-col gap-2 rounded-md border border-destructive/40 bg-background p-3">
                  <p className="text-sm font-medium text-destructive">
                    We couldn&apos;t read this file reliably. Paste the resume
                    text below to continue.
                  </p>
                  <Textarea
                    rows={5}
                    placeholder="Paste fictional resume text here (≥ 300 characters)..."
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                  />
                  <div>
                    <Button
                      size="sm"
                      disabled={parsing || !pasteText.trim()}
                      onClick={() => void submitPaste()}
                    >
                      Parse pasted text
                    </Button>
                  </div>
                </div>
              ) : (
                <pre className="max-h-60 overflow-auto whitespace-pre-wrap rounded-md border bg-background p-3 text-xs leading-relaxed">
                  {activeRecord.result.text}
                </pre>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
