'use client';

import { useEffect, useState } from 'react';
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
import type { HealthData, ParseResult } from '@/lib/schemas';

const FIXTURES = [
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

export function T1Workbench() {
  const [health, setHealth] = useState<HealthData | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [pingLoading, setPingLoading] = useState(false);
  const [pingResult, setPingResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [records, setRecords] = useState<ParsedRecord[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [pasteText, setPasteText] = useState('');

  useEffect(() => {
    let cancelled = false;
    async function loadHealth() {
      try {
        const res = await fetch('/api/health');
        const body = (await res.json()) as ApiEnvelope<HealthData>;
        if (cancelled) return;
        if (body.ok) {
          setHealth(body.data);
        } else {
          setHealthError(body.error.message);
        }
      } catch {
        if (!cancelled) {
          setHealthError('Could not reach /api/health.');
        }
      }
    }
    void loadHealth();
    return () => {
      cancelled = true;
    };
  }, []);

  async function runSmokePing() {
    setPingLoading(true);
    setPingResult(null);
    try {
      const res = await fetch('/api/health?ping=1');
      const body = (await res.json()) as ApiEnvelope<HealthData>;
      if (body.ok) {
        setHealth(body.data);
        const fastTiming =
          body.data.ping?.fastMs !== undefined
            ? ` (${body.data.ping.fastMs} ms)`
            : '';
        const strongTiming =
          body.data.ping?.strongMs !== undefined
            ? ` (${body.data.ping.strongMs} ms)`
            : '';
        setPingResult({
          ok: true,
          message: `Both tiers passed structured-output ping: fast ${body.data.fastModel}${fastTiming}, strong ${body.data.strongModel}${strongTiming}.`,
        });
      } else {
        setPingResult({
          ok: false,
          message: `[${body.error.code}] ${body.error.message}`,
        });
      }
    } catch {
      setPingResult({
        ok: false,
        message: 'Network error while calling /api/health?ping=1.',
      });
    } finally {
      setPingLoading(false);
    }
  }

  function appendParsedRecord(
    label: string,
    result: ParseResult,
    latencyMs: number,
  ) {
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
      const res = await fetch('/api/parse', {
        method: 'POST',
        body: formData,
      });
      const body = (await res.json()) as ApiEnvelope<ParseResult>;
      if (!body.ok) {
        setParseError(`[${body.error.code}] ${body.error.message}`);
        return;
      }
      const latencyMs = body.trace[0]?.latencyMs ?? 0;
      appendParsedRecord(label, body.data, latencyMs);
    } catch {
      setParseError('Failed to call /api/parse.');
    } finally {
      setParsing(false);
    }
  }

  async function testFixture(filename: string) {
    setParsing(true);
    setParseError(null);
    try {
      const fixtureRes = await fetch(`/fixtures/${filename}`);
      if (!fixtureRes.ok) {
        setParseError(`Could not fetch fixture /fixtures/${filename}.`);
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
      const latencyMs = body.trace[0]?.latencyMs ?? 0;
      appendParsedRecord('Pasted resume text', body.data, latencyMs);
    } catch {
      setParseError('Failed to submit pasted text to /api/parse.');
    } finally {
      setParsing(false);
    }
  }

  const activeRecord =
    records.find((r) => r.id === activeId) ?? records[0] ?? null;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-8">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">Proofline</h1>
            <Badge variant="secondary">T1 · Foundation</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Don&apos;t just shortlist talent. Build the case for the hire.
          </p>
        </div>
        {health && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge variant="outline">Provider: {health.provider}</Badge>
            <Badge variant="outline">Fast: {health.fastModel}</Badge>
            <Badge variant="outline">Strong: {health.strongModel}</Badge>
            <Badge variant={health.keyConfigured ? 'default' : 'secondary'}>
              {health.keyConfigured ? 'API Key Configured' : 'Offline / No Key'}
            </Badge>
          </div>
        )}
      </header>

      <Alert>
        <AlertTitle>Privacy Notice (Google AI Studio)</AlertTitle>
        <AlertDescription>
          Live AI calls use Google AI Studio, which has tier rate limits and
          provider content-handling policies. Please do not upload real personal
          resumes—use the built-in fictional fixtures or synthetic test resumes
          only.
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader>
          <CardTitle>LLM Structured-Output Smoke Ping</CardTitle>
          <CardDescription>
            Tests <code>generateText</code> + <code>Output.object</code> on both{' '}
            <code>LLM_FAST_MODEL</code> and <code>LLM_STRONG_MODEL</code> via{' '}
            <code>GET /api/health?ping=1</code> (rate-limited 5/hr per IP).
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {healthError && (
            <p className="text-sm text-destructive">{healthError}</p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={runSmokePing} disabled={pingLoading}>
              {pingLoading ? 'Pinging models…' : 'Run Smoke Ping'}
            </Button>
            {pingResult && (
              <p
                className={
                  pingResult.ok
                    ? 'text-sm text-emerald-700 dark:text-emerald-400'
                    : 'text-sm text-amber-700 dark:text-amber-400'
                }
              >
                {pingResult.message}
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Guarded Resume Parser (PDF / DOCX / Paste)</CardTitle>
          <CardDescription>
            Verifies <code>unpdf</code>, <code>mammoth</code>, magic-byte checks,
            sanitizer, gibberish guard, and dedup keys in the Next.js Node.js
            runtime.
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
            {FIXTURES.map((fixture) => (
              <Button
                key={fixture.file}
                variant="outline"
                size="sm"
                disabled={parsing}
                onClick={() => void testFixture(fixture.file)}
              >
                Test {fixture.label}
              </Button>
            ))}
          </div>

          {parseError && (
            <Alert variant="destructive">
              <AlertTitle>Parse request rejected</AlertTitle>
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
                  {rec.duplicateOf ? ' · duplicate' : ''}
                </Button>
              ))}
            </div>
          )}

          {activeRecord && (
            <div className="flex flex-col gap-4 rounded-lg border bg-muted/30 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{activeRecord.label}</span>
                <Badge variant="outline">kind: {activeRecord.result.kind}</Badge>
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
                {activeRecord.result.pages !== null && (
                  <Badge variant="outline">
                    pages: {activeRecord.result.pages}
                  </Badge>
                )}
                <Badge variant="outline">{activeRecord.latencyMs} ms</Badge>
                {activeRecord.duplicateOf && (
                  <Badge variant="secondary">
                    Duplicate of {activeRecord.duplicateOf}
                  </Badge>
                )}
              </div>

              <div className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
                <div>
                  Flags:{' '}
                  <code>
                    {activeRecord.result.quality.flags.length > 0
                      ? activeRecord.result.quality.flags.join(', ')
                      : 'none'}
                  </code>
                </div>
                <div>
                  Sanitizer: removed{' '}
                  <code>{activeRecord.result.sanitizer.removedChars}</code>,
                  directive hits{' '}
                  <code>{activeRecord.result.sanitizer.directiveHits}</code>
                </div>
                <div>
                  Email key:{' '}
                  <code>{activeRecord.result.dedupe.emailKey ?? 'null'}</code>
                </div>
                <div>
                  Phone key:{' '}
                  <code>{activeRecord.result.dedupe.phoneKey ?? 'null'}</code>
                </div>
                <div className="sm:col-span-2">
                  Text hash:{' '}
                  <code>
                    {activeRecord.result.dedupe.textHash.slice(0, 24)}…
                  </code>{' '}
                  ({activeRecord.result.text.length} chars
                  {activeRecord.result.truncated ? ', truncated' : ''})
                </div>
              </div>

              {activeRecord.result.quality.level === 'fail' ? (
                <div className="flex flex-col gap-2 rounded-md border border-destructive/40 bg-background p-3">
                  <p className="text-sm font-medium text-destructive">
                    We couldn&apos;t read this file reliably. Paste the resume
                    text below to continue.
                  </p>
                  <Textarea
                    rows={6}
                    placeholder="Paste fictional resume text here (≥ 300 characters)..."
                    value={pasteText}
                    onChange={(event) => setPasteText(event.target.value)}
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
                <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-md border bg-background p-3 text-xs leading-relaxed">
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
