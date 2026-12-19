import type { IntakeConflict } from '@/lib/schemas';

export type LintRuleId =
  | 'inclusive_lexicon'
  | 'seniority_contradiction'
  | 'location_contradiction'
  | 'pay_transparency'
  | 'wishlist_warning';

export type LintSeverity = 'error' | 'warning' | 'info';

export type PostingLintFinding = {
  rule: LintRuleId;
  severity: LintSeverity;
  message: string;
  match?: string;
};

export type PostingLintInput = {
  linkedinPost: {
    hook: string;
    body: string;
    cta: string;
    hashtags: ReadonlyArray<string>;
  };
  jobBoard: {
    title: string;
    summary: string;
    responsibilities: ReadonlyArray<string>;
    mustHaves: ReadonlyArray<string>;
    niceToHaves: ReadonlyArray<string>;
    compensation: string | null;
    locationPolicy: string;
    howToApply: string;
  };
  hnLine: string;
};

export type PostingLintResult = {
  findings: PostingLintFinding[];
  scrubbedConflicts: IntakeConflict[];
  errorCount: number;
  warningCount: number;
  infoCount: number;
};

const INCLUSIVE_LEXICON_RE =
  /\b(?:rockstar|ninja|guru|wizard|superstar|dominant|aggressive|young|digital native|native english|culture fit|work hard,? play hard|he will|his team)\b/gi;

const JUNIOR_TERM_RE = /\b(?:junior(?:-friendly|-level)?|entry[-\s]level)\b/gi;
const MENTOR_PREFIX_RE = /\bmentor(?:ing|s|ed)?\s+$/i;
const FIVE_PLUS_YEARS_RE =
  /\b([5-9]|\d{2,})\s*\+?\s*(?:-\s*\d+\s*)?(?:years?|yrs?)\b/gi;

const REMOTE_TERM_RE = /\bremote\b/i;
const ONSITE_TERM_RE = /\b(?:on-?site|relocat(?:e|ion|ing)|in-?office)\b/gi;
const CLAUSE_NEGATION_RE = /\b(?:no|not|never|zero|without)\b/i;
const CLAUSE_BOUNDARY_RE = /[.;!?\n—–]/;

function getBoundedClausePrefix(
  text: string,
  matchIndex: number,
  maxLookback = 35,
): string {
  const start = Math.max(0, matchIndex - maxLookback);
  const window = text.slice(start, matchIndex);
  // Stop lookback at the nearest sentence or em/en-dash clause boundary so
  // negations from an earlier sentence ("No CS degree required. Occasional in-office...")
  // never suppress contradictions in the next clause.
  let boundaryIdx = -1;
  for (let i = window.length - 1; i >= 0; i -= 1) {
    if (CLAUSE_BOUNDARY_RE.test(window[i] ?? '')) {
      boundaryIdx = i;
      break;
    }
  }
  return boundaryIdx >= 0 ? window.slice(boundaryIdx + 1) : window;
}

function collectPostingText(posting: PostingLintInput): string {
  return [
    posting.linkedinPost.hook,
    posting.linkedinPost.body,
    posting.linkedinPost.cta,
    posting.jobBoard.title,
    posting.jobBoard.summary,
    ...posting.jobBoard.responsibilities,
    ...posting.jobBoard.mustHaves,
    ...posting.jobBoard.niceToHaves,
    posting.jobBoard.locationPolicy,
    posting.jobBoard.howToApply,
    posting.hnLine,
  ]
    .filter((s) => s.trim().length > 0)
    .join('\n');
}

/**
 * Deterministic posting linter per docs/03-spec.md §7.
 * Reuses `intakeConflicts` strictly as a separate `scrubbedConflicts` audit list.
 */
export function lintPosting(
  posting: PostingLintInput,
  options: { intakeConflicts?: ReadonlyArray<IntakeConflict> | null } = {},
): PostingLintResult {
  const findings: PostingLintFinding[] = [];
  const combinedText = collectPostingText(posting);

  // 1. Inclusive lexicon (word-bounded, deduplicated case-insensitively)
  const seenLexicon = new Set<string>();
  INCLUSIVE_LEXICON_RE.lastIndex = 0;
  let lexMatch: RegExpExecArray | null;
  while ((lexMatch = INCLUSIVE_LEXICON_RE.exec(combinedText)) !== null) {
    const matched = lexMatch[0];
    const key = matched.toLowerCase();
    if (seenLexicon.has(key)) continue;
    seenLexicon.add(key);
    findings.push({
      rule: 'inclusive_lexicon',
      severity: 'warning',
      match: matched,
      message: `Consider replacing "${matched}" with observable, bias-neutral delivery expectations.`,
    });
  }

  // 2. Seniority contradiction: junior/entry-level (not "mentor junior") + >= 5 years
  let juniorTerm: string | null = null;
  JUNIOR_TERM_RE.lastIndex = 0;
  let jrMatch: RegExpExecArray | null;
  while ((jrMatch = JUNIOR_TERM_RE.exec(combinedText)) !== null) {
    const prefix = combinedText.slice(Math.max(0, jrMatch.index - 18), jrMatch.index);
    if (MENTOR_PREFIX_RE.test(prefix)) continue;
    juniorTerm = jrMatch[0];
    break;
  }
  FIVE_PLUS_YEARS_RE.lastIndex = 0;
  const yearsMatch = FIVE_PLUS_YEARS_RE.exec(combinedText);
  if (juniorTerm && yearsMatch) {
    findings.push({
      rule: 'seniority_contradiction',
      severity: 'error',
      match: `${juniorTerm} + ${yearsMatch[0]}`,
      message: `Seniority contradiction: posting mentions "${juniorTerm}" alongside "${yearsMatch[0]}".`,
    });
  }

  // 3. Location contradiction: remote + un-negated on-site / relocation / in-office
  if (REMOTE_TERM_RE.test(combinedText)) {
    ONSITE_TERM_RE.lastIndex = 0;
    let locMatch: RegExpExecArray | null;
    while ((locMatch = ONSITE_TERM_RE.exec(combinedText)) !== null) {
      const clausePrefix = getBoundedClausePrefix(combinedText, locMatch.index, 35);
      if (CLAUSE_NEGATION_RE.test(clausePrefix)) {
        continue;
      }
      findings.push({
        rule: 'location_contradiction',
        severity: 'error',
        match: locMatch[0],
        message: `Location contradiction: posting describes the role as remote alongside "${locMatch[0]}".`,
      });
      break;
    }
  }

  // 4. Pay-transparency nudge when compensation is null or empty
  if (
    posting.jobBoard.compensation === null ||
    posting.jobBoard.compensation.trim().length === 0
  ) {
    findings.push({
      rule: 'pay_transparency',
      severity: 'info',
      message:
        'No salary band listed. Adding an explicit compensation range improves candidate self-selection and pay transparency.',
    });
  }

  // 5. Wishlist warning (> 8 must-haves)
  if (posting.jobBoard.mustHaves.length > 8) {
    findings.push({
      rule: 'wishlist_warning',
      severity: 'warning',
      match: String(posting.jobBoard.mustHaves.length),
      message: `${posting.jobBoard.mustHaves.length} must-have requirements exceed 8; consider trimming or moving secondary items to nice-to-have.`,
    });
  }

  const errorCount = findings.filter((f) => f.severity === 'error').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;
  const infoCount = findings.filter((f) => f.severity === 'info').length;

  return {
    findings,
    scrubbedConflicts: options.intakeConflicts ? [...options.intakeConflicts] : [],
    errorCount,
    warningCount,
    infoCount,
  };
}
