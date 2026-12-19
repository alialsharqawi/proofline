import type { IntakeConflict, Scorecard, TraceStage } from '../schemas.ts';

const ACRONYM_MAP: Readonly<Record<string, string>> = {
  ai: 'AI',
  llm: 'LLM',
  ml: 'ML',
  gtm: 'GTM',
  hr: 'HR',
  qa: 'QA',
  ui: 'UI',
  ux: 'UX',
  sql: 'SQL',
  api: 'API',
  crm: 'CRM',
  devops: 'DevOps',
  revops: 'RevOps',
};

export function formatRoleFamilyLabel(raw: string): string {
  const tokens = raw
    .trim()
    .split(/[_\-\s]+/)
    .filter((token) => token.length > 0);
  if (tokens.length === 0) return 'General';
  return tokens
    .map((token) => {
      const lower = token.toLowerCase();
      if (ACRONYM_MAP[lower]) return ACRONYM_MAP[lower];
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

export function formatDisplayName(raw: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const hasLetters = /[A-Za-z]/.test(cleaned);
  const isAllCaps = hasLetters && cleaned === cleaned.toUpperCase();
  const isAllLower = hasLetters && cleaned === cleaned.toLowerCase();
  if (!isAllCaps && !isAllLower) return cleaned;
  return cleaned
    .toLowerCase()
    .replace(/(^|[\s'’-])([a-z])/g, (_, sep: string, ch: string) => {
      return `${sep}${ch.toUpperCase()}`;
    });
}

export function deriveConflictTopic(
  conflict: Pick<IntakeConflict, 'jdSays' | 'realitySays'>,
  index: number,
): string {
  const text = `${conflict.jdSays} ${conflict.realitySays}`;

  if (/\b(cs|computer\s+science|bachelor'?s?|master'?s?|degree)\b/i.test(text)) {
    return /\b(cs|computer\s+science)\b/i.test(text) ? 'CS Degree' : 'Degree';
  }
  if (
    /\b(llm|llms|ai|gpt|agents?|generative)\b/i.test(text) &&
    /\b(years?|yrs?|tenure|experience)\b/i.test(text)
  ) {
    return /\bllms?\b/i.test(text) ? 'LLM Tenure' : 'AI Tenure';
  }
  if (
    /\b(remote|in-?office|hybrid|office|on-?site|time\s*zone|overlap)\b/i.test(
      text,
    )
  ) {
    return 'Remote Policy';
  }
  if (/\b(junior|mid\/senior|senior|staff|level|leveling)\b/i.test(text)) {
    return 'Leveling';
  }
  if (/\b(comp|compensation|salary|pay\s*band|equity|ote|stipend)\b/i.test(text)) {
    return 'Compensation';
  }
  if (
    /\b(visa|sponsor|sponsorship|work\s+authorization|relocat\w*|location)\b/i.test(
      text,
    )
  ) {
    return 'Visa & Location';
  }

  return `Requirement ${index + 1}`;
}

export type ConfirmedConstraint = {
  label: string;
  kind: 'dealbreaker' | 'constraint';
};

const MAX_CONFIRMED_CONSTRAINTS = 4;
const MAX_CONSTRAINT_LENGTH = 160;

const NEGATED_CONSTRAINT_RE =
  /\b(not\s+(?:a\s+)?dealbreakers?|nice\s+to\s+haves?|don'?t\s+need|do\s+not\s+need|ignore\s+the|doesn'?t\s+matter|no\s+office\s+requirement|nobody\s+goes\s+into)\b/i;

const DEALBREAKER_CUE_RE =
  /\b(hard\s+dealbreaker|dealbreaker|non-negotiable)\b/i;

const CONSTRAINT_CUE_RE =
  /\b(actually\s+require|must\s+have|must\s+be|required\s*:|>=?\s*\d+\s*h(?:ours?|rs?)?\b.*overlap|overlap\s+with)\b/i;

function clipLabel(raw: string, maxLen = MAX_CONSTRAINT_LENGTH): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

function capitalizeFirst(text: string): string {
  if (text.length === 0) return text;
  const first = text.charAt(0);
  if (/[a-z]/.test(first)) {
    return first.toUpperCase() + text.slice(1);
  }
  return text;
}

export function extractConfirmedConstraints(params: {
  hmNotes: string;
  scorecard?: Pick<Scorecard, 'criteria'> | null;
}): ConfirmedConstraint[] {
  const lines = params.hmNotes
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*[-*•]\s+/, '').trim())
    .filter((line) => line.length > 0 && !line.endsWith(':'));

  const found: ConfirmedConstraint[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    const bulletMentionsFullRemote = /\b100%\s*remote\b/i.test(line);
    const sentences = line
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    for (const sentence of sentences) {
      if (NEGATED_CONSTRAINT_RE.test(sentence)) continue;

      const isDealbreaker = DEALBREAKER_CUE_RE.test(sentence);
      const isConstraint = CONSTRAINT_CUE_RE.test(sentence);
      if (!isDealbreaker && !isConstraint) continue;

      let cleaned = sentence
        .replace(/^(hard\s+dealbreaker|dealbreaker|non-negotiable)\s*[:—–-]\s*/i, '')
        .replace(/^what\s+we\s+actually\s+require\s+is\s+/i, '')
        .trim();

      const suffix =
        bulletMentionsFullRemote &&
        !/\bremote\b/i.test(cleaned) &&
        /\boverlap\b/i.test(cleaned)
          ? ' (100% remote)'
          : '';

      if (suffix) {
        cleaned = cleaned.replace(/[.!?]+$/, '').trim();
        const maxBodyLen = MAX_CONSTRAINT_LENGTH - suffix.length;
        cleaned = `${clipLabel(capitalizeFirst(cleaned), maxBodyLen)}${suffix}`;
      } else {
        cleaned = clipLabel(capitalizeFirst(cleaned));
      }

      const key = cleaned.toLowerCase();
      if (cleaned.length === 0 || seen.has(key)) continue;
      seen.add(key);

      found.push({
        label: cleaned,
        kind: isDealbreaker ? 'dealbreaker' : 'constraint',
      });
    }
  }

  if (found.length > 0) {
    const dealbreakers = found.filter((item) => item.kind === 'dealbreaker');
    const constraints = found.filter((item) => item.kind === 'constraint');
    return [...dealbreakers, ...constraints].slice(0, MAX_CONFIRMED_CONSTRAINTS);
  }

  if (!params.scorecard) return [];

  return params.scorecard.criteria
    .filter((criterion) => criterion.dealbreaker)
    .slice(0, MAX_CONFIRMED_CONSTRAINTS)
    .map((criterion) => ({
      label: clipLabel(criterion.description || criterion.name),
      kind: 'dealbreaker' as const,
    }));
}

export function formatWorkflowTracePill(
  trace: Pick<TraceStage, 'latencyMs' | 'cache'>,
): { text: string; title: string } {
  const safeMs = Number.isFinite(trace.latencyMs)
    ? Math.max(0, trace.latencyMs)
    : 0;
  const title = `${safeMs.toLocaleString('en-US')} ms (${trace.cache})`;

  switch (trace.cache) {
    case 'fixture':
      return { text: 'fixture · $0', title };
    case 'hit':
      return { text: `${(safeMs / 1000).toFixed(1)}s · cached`, title };
    case 'miss':
      return {
        text: `${Math.max(0.1, safeMs / 1000).toFixed(1)}s · live`,
        title,
      };
  }
}

export type { IntakeConflict, Scorecard, TraceStage };
