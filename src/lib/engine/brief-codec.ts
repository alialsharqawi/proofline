import LZString from 'lz-string';
import { BriefPayloadSchema, type BriefPayload } from '../schemas.ts';

export const BRIEF_MAX_HASH_CHARS = 3_500;
export const BRIEF_MAX_ENCODED_INPUT_CHARS = 12_000;

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PHONE_RE = /(?:\+?\d[\d\s().-]{7,}\d)/g;
const SECRET_TOKEN_RE = /\b(?:AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{16,}|gh[pousr]_[0-9A-Za-z]{20,})\b/g;

function clip(value: string, maxLen: number): string {
  const cleaned = value.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

export function redactPiiAndSecrets(text: string): string {
  return text
    .replace(EMAIL_RE, '[redacted-email]')
    .replace(PHONE_RE, (match) => {
      const digits = match.replace(/\D/g, '');
      return digits.length >= 10 && digits.length <= 15
        ? '[redacted-phone]'
        : match;
    })
    .replace(SECRET_TOKEN_RE, '[redacted-key]');
}

function sanitizeBrief(raw: BriefPayload): BriefPayload {
  const cleanText = (s: string, max: number) =>
    clip(redactPiiAndSecrets(s), max);

  const base: BriefPayload = {
    v: 1,
    role: {
      title: cleanText(raw.role.title, 80) || 'Hiring Role',
      priorities: raw.role.priorities.slice(0, 3).map((p) => ({
        name: cleanText(p.name, 40),
        weight: Math.min(100, Math.max(0, Math.round(p.weight))),
      })),
    },
    top: raw.top.slice(0, 5).map((cand) => ({
      rank: Math.max(1, Math.round(cand.rank)),
      name: cleanText(cand.name, 60) || `Candidate #${cand.rank}`,
      tier: cleanText(cand.tier, 30),
      fit: Math.min(100, Math.max(0, Math.round(cand.fit))),
      coverage: Math.min(100, Math.max(0, Math.round(cand.coverage))),
      evidence: cand.evidence.slice(0, 2).map((ev) => ({
        c: cleanText(ev.c, 40),
        q: cleanText(ev.q, 140),
        s: cleanText(ev.s, 40),
      })),
      flip: cand.flip ? cleanText(cand.flip, 120) : null,
      q1: cand.q1 ? cleanText(cand.q1, 160) : null,
    })),
    compare: raw.compare
      ? {
          a: cleanText(raw.compare.a, 60),
          b: cleanText(raw.compare.b, 60),
          lines: raw.compare.lines.slice(0, 3).map((l) => cleanText(l, 140)),
        }
      : null,
    generatedAt: clip(raw.generatedAt, 40),
  };

  if (raw.watchlist && raw.watchlist.length > 0) {
    base.watchlist = raw.watchlist.slice(0, 3).map((w) => ({
      rank: Math.max(1, Math.round(w.rank)),
      name: cleanText(w.name, 60) || `Candidate #${w.rank}`,
      tier: cleanText(w.tier, 30),
      fit: Math.min(100, Math.max(0, Math.round(w.fit))),
      flip: cleanText(w.flip, 120),
      q1: w.q1 ? cleanText(w.q1, 160) : null,
    }));
  }

  return base;
}

export type TopTwoCompareInput = {
  nameA: string;
  nameB: string;
  fitA: number;
  fitB: number;
  coverageA: number;
  coverageB: number;
  criteria: ReadonlyArray<{
    id: string;
    name: string;
    weight: number;
    effectiveScoreA: number;
    effectiveScoreB: number;
  }>;
};

/**
 * Deterministic `#1 vs #2` comparison builder (0 LLM calls).
 */
export function buildTopTwoCompare(
  input: TopTwoCompareInput,
): NonNullable<BriefPayload['compare']> {
  const a = clip(redactPiiAndSecrets(input.nameA), 60);
  const b = clip(redactPiiAndSecrets(input.nameB), 60);

  const differing = input.criteria
    .filter((c) => c.weight > 0 && c.effectiveScoreA !== c.effectiveScoreB)
    .map((c) => ({
      ...c,
      impact: c.weight * Math.abs(c.effectiveScoreA - c.effectiveScoreB),
    }))
    .sort((x, y) => y.impact - x.impact || x.id.localeCompare(y.id));

  const lines: string[] = [];
  for (const d of differing.slice(0, 2)) {
    const leader = d.effectiveScoreA > d.effectiveScoreB ? a : b;
    const high = Math.max(d.effectiveScoreA, d.effectiveScoreB);
    const low = Math.min(d.effectiveScoreA, d.effectiveScoreB);
    const shortName = clip(d.name, 48);
    lines.push(
      clip(
        `${shortName} (w=${d.weight}): ${leader} leads (s' ${high} vs ${low}).`,
        140,
      ),
    );
  }

  const fitA = Math.round(input.fitA);
  const fitB = Math.round(input.fitB);
  const covA = Math.round(input.coverageA);
  const covB = Math.round(input.coverageB);
  const fitDiff = fitA - fitB;
  const covDiff = covA - covB;

  if (fitDiff === 0 && covDiff === 0) {
    lines.push(
      clip(
        `Tied on Fit (${fitA}) and Coverage (${covA}); use Q1 and work samples to separate.`,
        140,
      ),
    );
  } else if (fitDiff === 0) {
    const leader = covDiff > 0 ? a : b;
    lines.push(
      clip(
        `Fit tied at ${fitA}; ${leader} leads Coverage (${Math.max(covA, covB)} vs ${Math.min(covA, covB)}).`,
        140,
      ),
    );
  } else {
    const leader = fitDiff > 0 ? a : b;
    lines.push(
      clip(
        `${leader} leads Fit ${Math.max(fitA, fitB)} vs ${Math.min(fitA, fitB)} (Coverage ${covA} vs ${covB}).`,
        140,
      ),
    );
  }

  return {
    a,
    b,
    lines: lines.slice(0, 3),
  };
}

export type EncodedBriefResult = {
  hash: string;
  encoded: string;
  charLength: number;
  trimLevel: number;
  withinLimit: boolean;
  payload: BriefPayload;
};

function compressBrief(payload: BriefPayload): string {
  const json = JSON.stringify(payload);
  return LZString.compressToEncodedURIComponent(json);
}

function buildTrimmedVariants(clean: BriefPayload): BriefPayload[] {
  const v0 = clean;

  // Level 1: 1 quote/candidate first — preserves Head-to-Head compare AND watchlist Q1s!
  const v1: BriefPayload = {
    ...clean,
    top: clean.top.map((c) => ({
      ...c,
      evidence: c.evidence.slice(0, 1),
    })),
  };

  // Level 2: tighten quote/compare/q1/flip lengths while still keeping watchlist Q1s
  const v2: BriefPayload = {
    ...clean,
    top: clean.top.map((c) => ({
      ...c,
      evidence: c.evidence.slice(0, 1).map((e) => ({
        c: clip(e.c, 28),
        q: clip(e.q, 96),
        s: clip(e.s, 28),
      })),
      flip: c.flip ? clip(c.flip, 90) : null,
      q1: c.q1 ? clip(c.q1, 115) : null,
    })),
    compare: clean.compare
      ? {
          a: clip(clean.compare.a, 44),
          b: clip(clean.compare.b, 44),
          lines: clean.compare.lines.slice(0, 2).map((l) => clip(l, 105)),
        }
      : null,
    ...(clean.watchlist
      ? {
          watchlist: clean.watchlist.slice(0, 3).map((w) => ({
            ...w,
            name: clip(w.name, 44),
            flip: clip(w.flip, 95),
            q1: w.q1 ? clip(w.q1, 115) : null,
          })),
        }
      : {}),
  };

  // Level 3: trim watchlist to 2 items and drop watchlist q1
  const v3: BriefPayload = {
    ...v2,
    ...(clean.watchlist
      ? {
          watchlist: clean.watchlist.slice(0, 2).map((w) => ({
            ...w,
            name: clip(w.name, 40),
            flip: clip(w.flip, 85),
            q1: null,
          })),
        }
      : {}),
  };

  // Level 4: drop watchlist & compare
  const v4: BriefPayload = {
    v: 1,
    role: {
      title: clip(clean.role.title, 64),
      priorities: clean.role.priorities.slice(0, 3).map((p) => ({
        name: clip(p.name, 32),
        weight: p.weight,
      })),
    },
    top: clean.top.map((c) => ({
      ...c,
      evidence: c.evidence.slice(0, 1).map((e) => ({
        c: clip(e.c, 24),
        q: clip(e.q, 72),
        s: clip(e.s, 20),
      })),
      flip: c.flip ? clip(c.flip, 80) : null,
      q1: c.q1 ? clip(c.q1, 90) : null,
    })),
    compare: null,
    generatedAt: clean.generatedAt,
  };

  // Level 5: drop quotes to []
  const v5: BriefPayload = {
    v: 1,
    role: {
      title: clip(clean.role.title, 56),
      priorities: clean.role.priorities.slice(0, 3).map((p) => ({
        name: clip(p.name, 26),
        weight: p.weight,
      })),
    },
    top: clean.top.map((c) => ({
      ...c,
      name: clip(c.name, 40),
      evidence: [],
      flip: c.flip ? clip(c.flip, 64) : null,
      q1: c.q1 ? clip(c.q1, 72) : null,
    })),
    compare: null,
    generatedAt: clean.generatedAt,
  };

  // Level 6: ultra-compact fallback for high-entropy worst-case payloads
  const v6: BriefPayload = {
    v: 1,
    role: {
      title: clip(clean.role.title, 48),
      priorities: clean.role.priorities.slice(0, 3).map((p) => ({
        name: clip(p.name, 20),
        weight: p.weight,
      })),
    },
    top: clean.top.map((c) => ({
      rank: c.rank,
      name: clip(c.name, 32),
      tier: clip(c.tier, 20),
      fit: c.fit,
      coverage: c.coverage,
      evidence: [],
      flip: null,
      q1: null,
    })),
    compare: null,
    generatedAt: clean.generatedAt,
  };

  return [v0, v1, v2, v3, v4, v5, v6];
}

/**
 * Compresses a `BriefPayload` into a `#d=<lz-string>` URL fragment guaranteed
 * to apply progressive trimming so `hash.length <= 3,500` chars whenever possible.
 */
export function encodeBriefHash(raw: BriefPayload): EncodedBriefResult {
  const clean = sanitizeBrief(raw);
  const variants = buildTrimmedVariants(clean);

  for (let level = 0; level < variants.length; level += 1) {
    const candidate = variants[level]!;
    const encoded = compressBrief(candidate);
    const hash = `#d=${encoded}`;
    if (hash.length <= BRIEF_MAX_HASH_CHARS) {
      return {
        hash,
        encoded,
        charLength: hash.length,
        trimLevel: level,
        withinLimit: true,
        payload: candidate,
      };
    }
  }

  const last = variants[variants.length - 1]!;
  const encoded = compressBrief(last);
  const hash = `#d=${encoded}`;
  return {
    hash,
    encoded,
    charLength: hash.length,
    trimLevel: variants.length - 1,
    withinLimit: hash.length <= BRIEF_MAX_HASH_CHARS,
    payload: last,
  };
}

export type DecodedBriefResult =
  | { ok: true; payload: BriefPayload }
  | {
      ok: false;
      reason:
        | 'empty'
        | 'missing_param'
        | 'too_large'
        | 'decompress_failed'
        | 'invalid_json'
        | 'invalid_schema';
    };

/**
 * Safely decodes a `#d=<lz-string>` fragment with pre-decompression size cap,
 * try/catch JSON parse, and strict Zod schema validation.
 */
export function decodeBriefHash(rawHash: string): DecodedBriefResult {
  if (typeof rawHash !== 'string' || rawHash.trim().length === 0) {
    return { ok: false, reason: 'empty' };
  }

  const withoutHash = rawHash.startsWith('#') ? rawHash.slice(1) : rawHash;
  const params = new URLSearchParams(withoutHash);
  const encoded = params.get('d');
  if (!encoded || encoded.length === 0) {
    return { ok: false, reason: 'missing_param' };
  }

  if (encoded.length > BRIEF_MAX_ENCODED_INPUT_CHARS) {
    return { ok: false, reason: 'too_large' };
  }

  let jsonStr: string | null = null;
  try {
    jsonStr = LZString.decompressFromEncodedURIComponent(encoded);
  } catch {
    return { ok: false, reason: 'decompress_failed' };
  }

  if (!jsonStr || jsonStr.length === 0) {
    return { ok: false, reason: 'decompress_failed' };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(jsonStr);
  } catch {
    return { ok: false, reason: 'invalid_json' };
  }

  const validated = BriefPayloadSchema.safeParse(parsedJson);
  if (!validated.success) {
    return { ok: false, reason: 'invalid_schema' };
  }

  return { ok: true, payload: validated.data };
}

const TIER_DISPLAY: Record<string, string> = {
  strong_yes: 'Strong Yes',
  worth_a_call: 'Worth a Call',
  needs_human_check: 'Needs Human Check',
  not_a_fit: 'Not a Fit',
};

export function formatBriefTierLabel(tier: string): string {
  return TIER_DISPLAY[tier] ?? tier;
}

export function renderBriefMarkdown(payload: BriefPayload): string {
  const lines: string[] = [
    `# Hiring Brief — ${payload.role.title}`,
    '',
    `Generated: ${payload.generatedAt}`,
  ];

  if (payload.role.priorities.length > 0) {
    lines.push(
      `Top Priorities: ${payload.role.priorities.map((p) => `${p.name} (${p.weight})`).join(' · ')}`,
    );
  }

  lines.push('', `## Top ${payload.top.length} Candidates`, '');
  for (const cand of payload.top) {
    lines.push(
      `### #${cand.rank} ${cand.name} — ${formatBriefTierLabel(cand.tier)} (Fit ${cand.fit} | Coverage ${cand.coverage})`,
    );
    for (const ev of cand.evidence) {
      lines.push(`- **${ev.c}** (${ev.s}): "${ev.q}"`);
    }
    if (cand.flip) {
      lines.push(`- **Flip Condition:** ${cand.flip}`);
    }
    if (cand.q1) {
      lines.push(`- **Q1:** ${cand.q1}`);
    }
    lines.push('');
  }

  if (payload.compare) {
    lines.push(
      `## Head-to-Head: ${payload.compare.a} vs ${payload.compare.b}`,
      '',
    );
    for (const line of payload.compare.lines) {
      lines.push(`- ${line}`);
    }
    lines.push('');
  }

  if (payload.watchlist && payload.watchlist.length > 0) {
    lines.push('## Borderline Watchlist (Flip Into Top 5)', '');
    for (const w of payload.watchlist) {
      lines.push(
        `- **#${w.rank} ${w.name}** (${formatBriefTierLabel(w.tier)}, Fit ${w.fit}): ${w.flip}`,
      );
      if (w.q1) {
        lines.push(`  - **Decision-Flipper Q1:** ${w.q1}`);
      }
    }
    lines.push('');
  }

  lines.push(
    '---',
    '*Proofline deterministic hiring brief — LLMs extract signals; TypeScript computes scores, gates, and ranks.*',
  );

  return lines.join('\n');
}
