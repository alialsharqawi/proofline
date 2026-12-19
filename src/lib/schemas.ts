import { z } from 'zod';

export const IdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
export const RegionSchema = z.enum(['global_remote', 'india', 'mena_us']);
export type Region = z.infer<typeof RegionSchema>;

export const SenioritySchema = z.enum(['junior', 'mid', 'senior', 'staff_plus']);
export type Seniority = z.infer<typeof SenioritySchema>;

export const ApiErrorCodeSchema = z.enum([
  'bad_request',
  'payload_too_large',
  'rate_limited',
  'budget_exhausted',
  'llm_unconfigured',
  'schema_invalid',
  'upstream_timeout',
  'upstream_error',
  'ssrf_blocked',
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const TraceStageSchema = z.object({
  stage: z.enum([
    'parse',
    'score',
    'entail',
    'verify_links',
    'screen_kit',
    'posting',
    'intake',
    'scorecard',
  ]),
  model: z.string().nullable(),
  latencyMs: z.number(),
  inputTokens: z.number().nullable(),
  outputTokens: z.number().nullable(),
  estCostUsd: z.number().nullable(),
  cache: z.enum(['miss', 'hit', 'fixture']),
  promptVersion: z.string(),
  fallbackReason: z.string().optional(),
});
export type TraceStage = z.infer<typeof TraceStageSchema>;

// ---------- Intake (strong model -> normalizeIntake -> IntakeSchema) ----------
export const IntakeConflictSchema = z.object({
  jdSays: z.string().max(200),
  realitySays: z.string().max(200),
  severity: z.enum(['high', 'medium', 'low']),
  suggestedResolution: z.string().max(200),
});
export type IntakeConflict = z.infer<typeof IntakeConflictSchema>;

export const IntakeVagueClaimSchema = z.object({
  phrase: z.string().max(80),
  whyVague: z.string().max(160),
  sharperRewrite: z.string().max(160),
});
export type IntakeVagueClaim = z.infer<typeof IntakeVagueClaimSchema>;

export const IntakeUnicornAlertSchema = z.object({
  triggered: z.boolean(),
  reasons: z.array(z.string().max(160)).max(4),
  relaxSuggestion: z.string().max(200).nullable(),
});
export type IntakeUnicornAlert = z.infer<typeof IntakeUnicornAlertSchema>;

export const IntakeFramingQuestionSchema = z.object({
  id: IdSchema,
  question: z.string().max(160),
  whyItMatters: z.string().max(160),
  options: z.array(z.string().max(80)).min(2).max(4),
  recommendedOption: z.string().max(80),
});
export type IntakeFramingQuestion = z.infer<typeof IntakeFramingQuestionSchema>;

export const IntakeSchema = z.object({
  roleTitle: z.string().min(1).max(80),
  roleFamily: z.string().min(1).max(40),
  seniority: SenioritySchema,
  conflicts: z.array(IntakeConflictSchema).max(6),
  vagueClaims: z.array(IntakeVagueClaimSchema).max(6),
  unicornAlert: IntakeUnicornAlertSchema,
  framingQuestions: z.array(IntakeFramingQuestionSchema).length(3),
});
export type Intake = z.infer<typeof IntakeSchema>;

/**
 * Strict-mode friendly LLM-facing schema for Intake (plain objects, all keys required,
 * `.nullable()` instead of `.optional()`, no `.refine`). Post-call `normalizeIntake()`
 * enforces exact string/array bounds and invariants before `IntakeSchema.parse()`.
 */
export const IntakeLLMOutputSchema = z.object({
  roleTitle: z.string(),
  roleFamily: z.string(),
  seniority: SenioritySchema,
  conflicts: z.array(
    z.object({
      jdSays: z.string(),
      realitySays: z.string(),
      severity: z.enum(['high', 'medium', 'low']),
      suggestedResolution: z.string(),
    }),
  ),
  vagueClaims: z.array(
    z.object({
      phrase: z.string(),
      whyVague: z.string(),
      sharperRewrite: z.string(),
    }),
  ),
  unicornAlert: z.object({
    triggered: z.boolean(),
    reasons: z.array(z.string()),
    relaxSuggestion: z.string().nullable(),
  }),
  framingQuestions: z.array(
    z.object({
      id: z.string(),
      question: z.string(),
      whyItMatters: z.string(),
      options: z.array(z.string()),
      recommendedOption: z.string(),
    }),
  ),
});
export type IntakeLLMOutput = z.infer<typeof IntakeLLMOutputSchema>;

// ---------- Scorecard (strong model -> normalizeScorecard -> ScorecardSchema) ----------
export const AnchorsSchema = z.object({
  a0: z.string().max(160),
  a1: z.string().max(160),
  a2: z.string().max(160),
  a3: z.string().max(160),
});
export type Anchors = z.infer<typeof AnchorsSchema>;

export const CriterionSourceSchema = z.enum(['jd', 'hm_notes', 'framing_answer']);
export type CriterionSource = z.infer<typeof CriterionSourceSchema>;

export const CriterionSchema = z.object({
  id: z.string().regex(/^C[1-8]$/),
  name: z.string().min(1).max(60),
  description: z.string().max(240),
  priority: z.enum(['must', 'nice']),
  dealbreaker: z.boolean(),
  gateMin: z.number().int().min(1).max(3),
  weight: z.number().int().min(0).max(60),
  anchors: AnchorsSchema,
  source: CriterionSourceSchema,
});
export type Criterion = z.infer<typeof CriterionSchema>;

export const ImpactNodeSchema = z.object({
  id: z.string().regex(/^N[1-5]$/),
  label: z.string().min(1).max(40),
  workflow: z.string().max(140),
  criterionIds: z.array(z.string().regex(/^C[1-8]$/)).min(1).max(3),
});
export type ImpactNode = z.infer<typeof ImpactNodeSchema>;

export const ScorecardSchema = z
  .object({
    version: z.literal(1),
    roleTitle: z.string().min(1).max(80),
    roleFamily: z.string().min(1).max(40),
    seniority: SenioritySchema,
    summary: z.string().max(300),
    criteria: z.array(CriterionSchema).min(4).max(8),
    topPriorities: z.array(z.string().regex(/^C[1-8]$/)).length(3),
    impactNodes: z.array(ImpactNodeSchema).min(4).max(5),
    lockedAt: z.string().datetime().nullable(),
    hash: z.string().min(1),
  })
  .superRefine((s, ctx) => {
    const sum = s.criteria.reduce((a, c) => a + c.weight, 0);
    if (sum !== 100) {
      ctx.addIssue({ code: 'custom', message: 'weights must sum to 100' });
    }
    for (const c of s.criteria) {
      if (c.dealbreaker && c.priority !== 'must') {
        ctx.addIssue({ code: 'custom', message: `${c.id}: dealbreaker ⇒ must` });
      }
      if (c.weight === 0 && !c.dealbreaker) {
        ctx.addIssue({
          code: 'custom',
          message: `${c.id}: weight 0 only for pure gates`,
        });
      }
    }
    if (s.criteria.filter((c) => c.dealbreaker).length > 3) {
      ctx.addIssue({ code: 'custom', message: '≤3 dealbreakers' });
    }
    const ids = new Set(s.criteria.map((c) => c.id));
    for (const n of s.impactNodes) {
      for (const id of n.criterionIds) {
        if (!ids.has(id)) {
          ctx.addIssue({ code: 'custom', message: `${n.id}→${id} missing` });
        }
      }
    }
  });
export type Scorecard = z.infer<typeof ScorecardSchema>;

/**
 * Strict-mode friendly LLM-facing schema for Scorecard.
 * `normalizeScorecard()` re-ids C1..Cn, enforces dealbreaker/weight/node invariants,
 * derives `topPriorities`, and computes the canonical SHA-256 `hash`.
 */
export const ScorecardLLMOutputSchema = z.object({
  roleTitle: z.string(),
  roleFamily: z.string(),
  seniority: SenioritySchema,
  summary: z.string(),
  criteria: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      description: z.string(),
      priority: z.enum(['must', 'nice']),
      dealbreaker: z.boolean(),
      gateMin: z.number(),
      weight: z.number(),
      anchors: z.object({
        a0: z.string(),
        a1: z.string(),
        a2: z.string(),
        a3: z.string(),
      }),
      source: CriterionSourceSchema,
    }),
  ),
  impactNodes: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      workflow: z.string(),
      criterionIds: z.array(z.string()),
    }),
  ),
});
export type ScorecardLLMOutput = z.infer<typeof ScorecardLLMOutputSchema>;

// ---------- API Request Schemas (T2) ----------
export const IntakeRequestSchema = z.object({
  jd: z
    .string()
    .trim()
    .min(50, 'Job description must be at least 50 characters.')
    .max(12_000, 'Job description must be 12,000 characters or fewer.'),
  hmNotes: z
    .string()
    .max(6_000, 'Hiring manager notes must be 6,000 characters or fewer.')
    .nullable()
    .optional()
    .transform((val) => {
      if (typeof val !== 'string') return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    }),
});
export type IntakeRequest = z.infer<typeof IntakeRequestSchema>;

export const FramingAnswerSchema = z.object({
  id: IdSchema,
  answer: z.string().trim().min(1).max(200),
});
export type FramingAnswer = z.infer<typeof FramingAnswerSchema>;

export const ScorecardRequestSchema = z.object({
  jd: z
    .string()
    .trim()
    .min(50, 'Job description must be at least 50 characters.')
    .max(12_000, 'Job description must be 12,000 characters or fewer.'),
  hmNotes: z
    .string()
    .max(6_000, 'Hiring manager notes must be 6,000 characters or fewer.')
    .nullable()
    .optional()
    .transform((val) => {
      if (typeof val !== 'string') return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    }),
  intake: IntakeSchema,
  answers: z.array(FramingAnswerSchema).max(6),
});
export type ScorecardRequest = z.infer<typeof ScorecardRequestSchema>;

// ---------- Parse (no LLM) ----------
export const ParseQualityFlagSchema = z.enum([
  'low_density',
  'garbled_chars',
  'char_split',
  'column_interleave',
  'font_encoding',
  'too_short',
]);
export type ParseQualityFlag = z.infer<typeof ParseQualityFlagSchema>;

export const ParseResultSchema = z.object({
  text: z.string().max(30_000),
  truncated: z.boolean(),
  pages: z.number().int().nullable(),
  kind: z.enum(['pdf', 'docx', 'paste']),
  quality: z.object({
    level: z.enum(['ok', 'warn', 'fail']),
    flags: z.array(ParseQualityFlagSchema),
  }),
  sanitizer: z.object({
    removedChars: z.number().int(),
    directiveHits: z.number().int(),
  }),
  dedupe: z.object({
    emailKey: z.string().nullable(),
    phoneKey: z.string().nullable(),
    textHash: z.string(),
  }),
});
export type ParseResult = z.infer<typeof ParseResultSchema>;

export const PasteParseRequestSchema = z.object({
  pasteText: z.string().min(1, 'Paste text cannot be empty.').max(200_000),
});

export const HealthDataSchema = z.object({
  provider: z.literal('google'),
  fastModel: z.string(),
  strongModel: z.string(),
  keyConfigured: z.boolean(),
  ping: z
    .object({
      fast: z.boolean(),
      strong: z.boolean(),
      fastMs: z.number().int().nonnegative().optional(),
      strongMs: z.number().int().nonnegative().optional(),
    })
    .optional(),
});
export type HealthData = z.infer<typeof HealthDataSchema>;
