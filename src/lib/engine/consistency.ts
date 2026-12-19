import type { CandidateRoleHistory, ConsistencyFlag } from '@/lib/schemas';

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countSkillOccurrences(text: string, skill: string): number {
  const trimmed = skill.trim();
  if (trimmed.length === 0) return 0;
  // Alphanumeric boundary handles C++, C#, .NET, Next.js, Node.js cleanly where \b fails.
  const re = new RegExp(
    `(?<![A-Za-z0-9])${escapeRegExp(trimmed)}(?![A-Za-z0-9])`,
    'gi',
  );
  return text.match(re)?.length ?? 0;
}

type ParsedMonth = {
  monthIndex: number;
  isPresent: boolean;
  label: string;
};

function parseYearMonth(
  raw: string | null,
  asOfMonthIndex: number,
  isEndField: boolean,
): ParsedMonth | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase();
  if (cleaned.length === 0) return null;

  if (
    cleaned === 'present' ||
    cleaned === 'current' ||
    cleaned === 'now' ||
    cleaned === 'ongoing'
  ) {
    return {
      monthIndex: asOfMonthIndex,
      isPresent: true,
      label: 'present',
    };
  }

  const ymMatch = cleaned.match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/);
  if (ymMatch) {
    const year = Number.parseInt(ymMatch[1]!, 10);
    const month = Number.parseInt(ymMatch[2]!, 10);
    if (year >= 1950 && year <= 2100 && month >= 1 && month <= 12) {
      return {
        monthIndex: year * 12 + (month - 1),
        isPresent: false,
        label: `${year}-${String(month).padStart(2, '0')}`,
      };
    }
  }

  const yearOnlyMatch = cleaned.match(/^(\d{4})$/);
  if (yearOnlyMatch) {
    const year = Number.parseInt(yearOnlyMatch[1]!, 10);
    if (year >= 1950 && year <= 2100) {
      const rawMonthIndex = year * 12 + (isEndField ? 11 : 0);
      const clampedEnd =
        isEndField && Math.floor(asOfMonthIndex / 12) === year
          ? Math.min(rawMonthIndex, asOfMonthIndex)
          : rawMonthIndex;
      const outMonth = (clampedEnd % 12) + 1;
      return {
        monthIndex: clampedEnd,
        isPresent: false,
        label: `${year}-${String(outMonth).padStart(2, '0')}`,
      };
    }
  }

  return null;
}

function resolveAsOfMonthIndex(asOf?: string): number {
  if (asOf) {
    const match = asOf.trim().match(/^(\d{4})-(\d{1,2})/);
    if (match) {
      const year = Number.parseInt(match[1]!, 10);
      const month = Number.parseInt(match[2]!, 10);
      if (month >= 1 && month <= 12) {
        return year * 12 + (month - 1);
      }
    }
  }
  const now = new Date();
  return now.getUTCFullYear() * 12 + now.getUTCMonth();
}

/**
 * Deterministic internal consistency checks per spec §3.8:
 * - `expert_unbacked`: claimed-expert skill appears <= 1 time in resume text
 * - `timeline_overlap`: two fullTime roles overlap by > 3 months
 * - `date_inversion`: role end < start
 * - `future_date`: role start (or explicit end) > asOf
 * - `instruction_like_text`: sanitizer directiveHits > 0
 * - Career gaps are NEVER flagged.
 */
export function checkInternalConsistency(params: {
  resumeText: string;
  claimedExpertSkills: ReadonlyArray<string>;
  roles: ReadonlyArray<CandidateRoleHistory>;
  directiveHits: number;
  asOf?: string;
}): ConsistencyFlag[] {
  const flags: ConsistencyFlag[] = [];
  const asOfMonth = resolveAsOfMonthIndex(params.asOf);

  // 1. Claimed-expert skills appearing <= 1 time
  const unbackedSkills: string[] = [];
  for (const skill of params.claimedExpertSkills) {
    const count = countSkillOccurrences(params.resumeText, skill);
    if (count <= 1) {
      unbackedSkills.push(skill.trim());
    }
  }
  // Emit up to 6 individual or grouped flags so a 20-skill keyword stuffer stays concise and readable
  if (unbackedSkills.length > 4) {
    const preview = unbackedSkills.slice(0, 4).join(', ');
    flags.push({
      kind: 'expert_unbacked',
      detail: `${unbackedSkills.length} claimed expert skills appear ≤1 time in the document (${preview}, +${unbackedSkills.length - 4} more).`.slice(
        0,
        200,
      ),
    });
  } else {
    for (const skill of unbackedSkills) {
      flags.push({
        kind: 'expert_unbacked',
        detail: `Claimed expert skill "${skill}" appears ≤1 time in the resume text.`.slice(
          0,
          200,
        ),
      });
    }
  }

  // 2. Role date inversions, future dates, and full-time overlaps (> 3 months)
  type ValidFullTimeSpan = {
    roleLabel: string;
    startMonth: number;
    endMonth: number;
    startStr: string;
    endStr: string;
  };
  const fullTimeSpans: ValidFullTimeSpan[] = [];

  for (const role of params.roles) {
    const roleLabel = `${role.title} (${role.org})`;
    const startParsed = parseYearMonth(role.start, asOfMonth, false);
    const endParsed = parseYearMonth(role.end, asOfMonth, true);

    if (startParsed && startParsed.monthIndex > asOfMonth) {
      flags.push({
        kind: 'future_date',
        detail: `${roleLabel} lists a future start date (${startParsed.label}).`.slice(
          0,
          200,
        ),
      });
      continue;
    }

    if (startParsed && endParsed) {
      if (endParsed.monthIndex < startParsed.monthIndex) {
        flags.push({
          kind: 'date_inversion',
          detail: `${roleLabel} ends (${endParsed.label}) before it starts (${startParsed.label}).`.slice(
            0,
            200,
          ),
        });
        continue;
      }

      if (role.fullTime) {
        fullTimeSpans.push({
          roleLabel,
          startMonth: startParsed.monthIndex,
          endMonth: endParsed.monthIndex,
          startStr: startParsed.label,
          endStr: endParsed.label,
        });
      }
    }
  }

  for (let i = 0; i < fullTimeSpans.length; i += 1) {
    for (let j = i + 1; j < fullTimeSpans.length; j += 1) {
      const a = fullTimeSpans[i]!;
      const b = fullTimeSpans[j]!;
      const overlapStart = Math.max(a.startMonth, b.startMonth);
      const overlapEnd = Math.min(a.endMonth, b.endMonth);
      const overlapMonths = overlapEnd - overlapStart;

      if (overlapMonths > 3) {
        flags.push({
          kind: 'timeline_overlap',
          detail: `Full-time roles ${a.roleLabel} and ${b.roleLabel} overlap by ${overlapMonths} months.`.slice(
            0,
            200,
          ),
        });
      }
    }
  }

  // 3. Quiet prompt-injection / instruction-like text flag
  if (params.directiveHits > 0) {
    flags.push({
      kind: 'instruction_like_text',
      detail: `Sanitizer detected ${params.directiveHits} instruction-like directive phrase${params.directiveHits === 1 ? '' : 's'} (treated strictly as untrusted data).`,
    });
  }

  return flags;
}
