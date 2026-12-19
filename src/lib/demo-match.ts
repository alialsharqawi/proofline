import recordedDemo from '@/fixtures/demo/recorded-demo.json';
import type {
  Posting,
  Region,
  Scorecard,
  ScreenKit,
  TraceStage,
} from '@/lib/schemas';

export type RecordedDemoPostings = {
  scorecardHash: string;
  baseline: Partial<Record<Region, Posting>>;
  rewritten: Partial<Record<Region, Posting>>;
  traces: {
    baseline: Partial<Record<Region, TraceStage[]>>;
    rewritten: Partial<Record<Region, TraceStage[]>>;
  };
};

export type RecordedDemoScreenKitEntry = {
  candidateId: string;
  scorecardHash: string;
  flipCriterionId: string | null;
  screenKit: ScreenKit;
  traces: TraceStage[];
};

/**
 * Safely extracts additive `screenKits` fixture data from `recorded-demo.json`.
 */
export function getRecordedDemoScreenKits(): Record<
  string,
  RecordedDemoScreenKitEntry
> {
  const maybe = (
    recordedDemo as { screenKits?: Record<string, RecordedDemoScreenKitEntry> }
  ).screenKits;
  if (!maybe || typeof maybe !== 'object') return {};
  return maybe;
}

/**
 * Safely extracts additive `postings` fixture data from `recorded-demo.json`
 * (returns null before postings have been recorded).
 */
export function getRecordedDemoPostings(): RecordedDemoPostings | null {
  const maybe = (recordedDemo as { postings?: RecordedDemoPostings }).postings;
  if (!maybe || typeof maybe !== 'object') return null;
  if (typeof maybe.scorecardHash !== 'string') return null;
  return {
    scorecardHash: maybe.scorecardHash,
    baseline: maybe.baseline ?? {},
    rewritten: maybe.rewritten ?? {},
    traces: {
      baseline: maybe.traces?.baseline ?? {},
      rewritten: maybe.traces?.rewritten ?? {},
    },
  };
}

/**
 * Returns true strictly when the active scorecard, weights, and candidate pool
 * match the unmodified pre-recorded demo fixture (Extra Safety Check #3).
 */
export function isUnmodifiedDemoPool(params: {
  scorecard: Scorecard;
  candidates: ReadonlyArray<{
    id: string;
    status: string;
    duplicateOfId: string | null;
    scoredAgainstHash: string | null;
  }>;
  weightsOverride: Record<string, number> | null;
}): boolean {
  const { scorecard, candidates, weightsOverride } = params;
  if (weightsOverride !== null) return false;
  if (scorecard.hash !== recordedDemo.scorecard.hash) return false;
  if (candidates.length !== recordedDemo.candidates.length) return false;

  for (let i = 0; i < candidates.length; i += 1) {
    const actual = candidates[i]!;
    const expected = recordedDemo.candidates[i]!;
    if (
      actual.id !== expected.id ||
      actual.status !== expected.status ||
      actual.duplicateOfId !== expected.duplicateOfId ||
      actual.scoredAgainstHash !== expected.scoredAgainstHash
    ) {
      return false;
    }
  }
  return true;
}
