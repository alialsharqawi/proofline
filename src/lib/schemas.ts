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

// ---------- Per-resume scoring, pass 1 (fast model -> normalizeScoreLLMOutput) ----------
export const EvidenceStateSchema = z.enum(['present', 'absent', 'contradicted']);
export type EvidenceState = z.infer<typeof EvidenceStateSchema>;

export const LLMQuoteStrengthSchema = z.enum([
  'concrete_scope_or_metric',
  'buzzword_only',
  'none',
]);
export type LLMQuoteStrength = z.infer<typeof LLMQuoteStrengthSchema>;

export const CriterionEvalSchema = z.object({
  criterionId: z.string().regex(/^C[1-8]$/),
  score: z.number().int().min(0).max(3),
  evidenceState: EvidenceStateSchema,
  quote: z.string().max(300),
  evidenceStrength: LLMQuoteStrengthSchema,
  rationale: z.string().max(240),
});
export type CriterionEval = z.infer<typeof CriterionEvalSchema>;

export const CandidateProfileSchema = z.object({
  displayName: z.string().min(1).max(80),
  headline: z.string().max(120),
  yearsExperience: z.number().nonnegative().max(60).nullable(),
  location: z.string().max(80).nullable(),
  roleFamily: z.string().min(1).max(40),
});
export type CandidateProfile = z.infer<typeof CandidateProfileSchema>;

export const CandidateRoleHistorySchema = z.object({
  title: z.string().max(80),
  org: z.string().max(80),
  start: z.string().max(20).nullable(),
  end: z.string().max(20).nullable(),
  fullTime: z.boolean(),
});
export type CandidateRoleHistory = z.infer<typeof CandidateRoleHistorySchema>;

export const ScoreOutputSchema = z.object({
  candidate: CandidateProfileSchema,
  criteria: z.array(CriterionEvalSchema).min(4).max(8),
  roles: z.array(CandidateRoleHistorySchema).max(12),
  claimedExpertSkills: z.array(z.string().max(40)).max(30),
  whyLine: z.string().max(200),
});
export type ScoreOutput = z.infer<typeof ScoreOutputSchema>;

/**
 * Strict-mode friendly LLM-facing schema for per-resume pass 1 scoring
 * (plain objects, all keys required, `.nullable()` instead of `.optional()`, no `.refine`).
 */
export const CriterionEvalLLMSchema = z.object({
  criterionId: z.string(),
  score: z.number(),
  evidenceState: EvidenceStateSchema,
  quote: z.string(),
  evidenceStrength: LLMQuoteStrengthSchema,
  rationale: z.string(),
});
export type CriterionEvalLLM = z.infer<typeof CriterionEvalLLMSchema>;

export const ScoreLLMOutputSchema = z.object({
  candidate: z.object({
    displayName: z.string(),
    headline: z.string(),
    yearsExperience: z.number().nullable(),
    location: z.string().nullable(),
    roleFamily: z.string(),
  }),
  criteria: z.array(CriterionEvalLLMSchema),
  roles: z.array(
    z.object({
      title: z.string(),
      org: z.string(),
      start: z.string().nullable(),
      end: z.string().nullable(),
      fullTime: z.boolean(),
    }),
  ),
  claimedExpertSkills: z.array(z.string()),
  whyLine: z.string(),
});
export type ScoreLLMOutput = z.infer<typeof ScoreLLMOutputSchema>;

// ---------- Blind entailment, pass 2 (fast model) ----------
export const EntailInputClaimSchema = z.object({
  claimId: IdSchema,
  requirement: z.string().max(300),
  quote: z.string().max(300),
  context: z.string().max(700),
});
export type EntailInputClaim = z.infer<typeof EntailInputClaimSchema>;

export const EntailVerdictLLMSchema = z.enum([
  'entails',
  'partial',
  'weak_or_unrelated',
]);
export type EntailVerdictLLM = z.infer<typeof EntailVerdictLLMSchema>;

export const EntailLLMOutputSchema = z.object({
  results: z.array(
    z.object({
      claimId: z.string(),
      entailment: EntailVerdictLLMSchema,
      reason: z.string(),
    }),
  ),
});
export type EntailLLMOutput = z.infer<typeof EntailLLMOutputSchema>;

// ---------- Verification, links & evaluation record (app-side) ----------
export const EntailmentSchema = z.enum([
  'entails',
  'partial',
  'weak_or_unrelated',
  'no_evidence',
  'unchecked',
]);
export type Entailment = z.infer<typeof EntailmentSchema>;

export const QuoteStateSchema = z.enum(['verified_span', 'unverified', 'none']);
export type QuoteState = z.infer<typeof QuoteStateSchema>;

export const QuoteSpanSchema = z.object({
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
  similarity: z.number().min(0).max(1),
});
export type QuoteSpan = z.infer<typeof QuoteSpanSchema>;

export const EvidenceStrengthSchema = z.enum([
  'concrete_scope_or_metric',
  'buzzword_only',
  'artifact_verified',
  'none',
]);
export type EvidenceStrength = z.infer<typeof EvidenceStrengthSchema>;

export const ArtifactVerdictSchema = z.enum([
  'verified_in_artifact',
  'claim_only',
  'contradiction',
  'none',
]);
export type ArtifactVerdict = z.infer<typeof ArtifactVerdictSchema>;

export const CriterionVerificationSchema = z.object({
  criterionId: z.string().regex(/^C[1-8]$/),
  quoteState: QuoteStateSchema,
  span: QuoteSpanSchema.nullable(),
  entailment: EntailmentSchema,
  entailmentReason: z.string().max(160).nullable().optional(),
  strength: EvidenceStrengthSchema,
  artifact: ArtifactVerdictSchema,
});
export type CriterionVerification = z.infer<typeof CriterionVerificationSchema>;

export const ConsistencyFlagKindSchema = z.enum([
  'expert_unbacked',
  'timeline_overlap',
  'date_inversion',
  'future_date',
  'instruction_like_text',
]);
export type ConsistencyFlagKind = z.infer<typeof ConsistencyFlagKindSchema>;

export const ConsistencyFlagSchema = z.object({
  kind: ConsistencyFlagKindSchema,
  detail: z.string().max(200),
});
export type ConsistencyFlag = z.infer<typeof ConsistencyFlagSchema>;

export const LinkKindSchema = z.enum(['github_repo', 'github_profile', 'web']);
export type LinkKind = z.infer<typeof LinkKindSchema>;

export const ExtractedLinkSchema = z.object({
  url: z.string().max(2048),
  kind: LinkKindSchema,
  claimText: z.string().max(500),
  criterionIds: z.array(z.string().regex(/^C[1-8]$/)),
});
export type ExtractedLink = z.infer<typeof ExtractedLinkSchema>;

// ---------- Proof of Work ----------
export const LinkVerdictValueSchema = z.enum([
  'verified_in_artifact',
  'claim_only',
  'contradiction',
  'profile_only',
  'reachable',
  'unverified_reachable',
  'unreachable',
  'blocked',
]);
export type LinkVerdictValue = z.infer<typeof LinkVerdictValueSchema>;

export const LinkCacheSourceSchema = z.enum(['live', 'snapshot', 'rate_limited']);
export type LinkCacheSource = z.infer<typeof LinkCacheSourceSchema>;

export const LinkSignalsSchema = z.object({
  fork: z.boolean().nullable(),
  ownerCommitsInLast5: z.number().int().nonnegative().nullable(),
  hasReadme: z.boolean().nullable(),
  hasTests: z.boolean().nullable(),
  primaryLanguage: z.string().max(60).nullable(),
  pushedAt: z.string().max(60).nullable(),
  languageMatch: z.boolean().nullable(),
  httpStatus: z.number().int().min(100).max(599).nullable(),
});
export type LinkSignals = z.infer<typeof LinkSignalsSchema>;

export const LinkVerdictSchema = z.object({
  url: z.string().max(2048),
  kind: LinkKindSchema,
  verdict: LinkVerdictValueSchema,
  reasons: z.array(z.string().max(140)).max(5),
  signals: LinkSignalsSchema,
  criterionIds: z.array(z.string().regex(/^C[1-8]$/)),
  cache: LinkCacheSourceSchema,
});
export type LinkVerdict = z.infer<typeof LinkVerdictSchema>;

export const VerifyLinkInputSchema = z.object({
  url: z.string().min(1).max(2048),
  claimText: z.string().max(500).optional().default(''),
  criterionIds: z
    .array(z.string().regex(/^C[1-8]$/))
    .max(8)
    .optional()
    .default([]),
});
export type VerifyLinkInput = z.infer<typeof VerifyLinkInputSchema>;

export const VerifyLinksRequestSchema = z.object({
  candidateId: IdSchema,
  links: z
    .array(VerifyLinkInputSchema)
    .max(3, 'At most 3 links can be verified per candidate.'),
  claimedStack: z
    .array(z.string().min(1).max(40))
    .max(20)
    .optional()
    .default([]),
});
export type VerifyLinksRequest = z.infer<typeof VerifyLinksRequestSchema>;

export const CandidateTierSchema = z.enum([
  'strong_yes',
  'worth_a_call',
  'needs_human_check',
  'not_a_fit',
]);
export type CandidateTier = z.infer<typeof CandidateTierSchema>;

export const DealbreakerGateStatusSchema = z.enum(['pass', 'fail', 'unknown']);
export type DealbreakerGateStatus = z.infer<typeof DealbreakerGateStatusSchema>;

export const ScoreRequestSchema = z.object({
  scorecard: ScorecardSchema,
  candidateId: IdSchema,
  text: z
    .string()
    .min(1, 'Resume text cannot be empty.')
    .max(30_000, 'Resume text must be 30,000 characters or fewer.'),
  parseQuality: z.enum(['ok', 'warn', 'fail']).optional().default('ok'),
  directiveHits: z.number().int().nonnegative().optional().default(0),
  asOf: z
    .string()
    .regex(/^\d{4}-\d{2}(-\d{2})?$/)
    .optional(),
});
export type ScoreRequest = z.infer<typeof ScoreRequestSchema>;

export const ScoreResponseDataSchema = z.object({
  llm: ScoreOutputSchema,
  verification: z.array(CriterionVerificationSchema),
  consistency: z.array(ConsistencyFlagSchema),
  links: z.array(ExtractedLinkSchema),
  missingCriterionIds: z.array(z.string()),
});
export type ScoreResponseData = z.infer<typeof ScoreResponseDataSchema>;

// ---------- Posting Studio & Pool Diagnostics (T6, strong model) ----------
export const PlatformIdSchema = z.enum([
  'linkedin',
  'wellfound',
  'hn_whos_hiring',
  'weworkremotely',
  'remoteok',
  'indeed',
  'builtin',
  'naukri',
  'instahyre',
  'cutshort',
  'bayt',
  'wuzzuf',
  'gulftalent',
  'github_discussions_communities',
]);
export type PlatformId = z.infer<typeof PlatformIdSchema>;

export const SignalVsNoiseSchema = z.enum(['high', 'medium', 'low']);
export type SignalVsNoise = z.infer<typeof SignalVsNoiseSchema>;

export const PlatformRecommendationSchema = z.object({
  platformId: PlatformIdSchema,
  rank: z.number().int().min(1).max(5),
  why: z.string().max(200),
  signalVsNoise: SignalVsNoiseSchema,
  postingTip: z.string().max(140),
});
export type PlatformRecommendation = z.infer<
  typeof PlatformRecommendationSchema
>;

export const PostingChangelogItemSchema = z.object({
  change: z.string().max(160),
  diagnosticKey: z.string().max(40),
});
export type PostingChangelogItem = z.infer<typeof PostingChangelogItemSchema>;

export const PostingSchema = z.object({
  linkedinPost: z.object({
    hook: z.string().max(140),
    body: z.string().max(1100),
    cta: z.string().max(140),
    hashtags: z.array(z.string().max(30)).max(3),
  }),
  jobBoard: z.object({
    title: z.string().max(80),
    summary: z.string().max(400),
    responsibilities: z.array(z.string().max(160)).min(4).max(7),
    mustHaves: z.array(z.string().max(140)).min(3).max(6),
    niceToHaves: z.array(z.string().max(140)).max(4),
    compensation: z.string().max(120).nullable(),
    locationPolicy: z.string().max(160),
    howToApply: z.string().max(200),
  }),
  hnLine: z.string().max(300),
  platforms: z.array(PlatformRecommendationSchema).min(3).max(5),
  changelog: z.array(PostingChangelogItemSchema).max(6),
});
export type Posting = z.infer<typeof PostingSchema>;

/**
 * Strict-mode friendly LLM-facing schema for Posting Studio:
 * plain objects, all keys required, `.nullable()` instead of `.optional()`,
 * `PlatformIdSchema` enum, no `.min`/`.max`/`.refine`.
 * Post-call `normalizePosting()` enforces all length/count bounds and diagnostic keys.
 */
export const PostingLLMOutputSchema = z.object({
  linkedinPost: z.object({
    hook: z.string(),
    body: z.string(),
    cta: z.string(),
    hashtags: z.array(z.string()),
  }),
  jobBoard: z.object({
    title: z.string(),
    summary: z.string(),
    responsibilities: z.array(z.string()),
    mustHaves: z.array(z.string()),
    niceToHaves: z.array(z.string()),
    compensation: z.string().nullable(),
    locationPolicy: z.string(),
    howToApply: z.string(),
  }),
  hnLine: z.string(),
  platforms: z.array(
    z.object({
      platformId: PlatformIdSchema,
      rank: z.number(),
      why: z.string(),
      signalVsNoise: SignalVsNoiseSchema,
      postingTip: z.string(),
    }),
  ),
  changelog: z.array(
    z.object({
      change: z.string(),
      diagnosticKey: z.string(),
    }),
  ),
});
export type PostingLLMOutput = z.infer<typeof PostingLLMOutputSchema>;

export const PoolDiagnosticsTopLeakSchema = z.object({
  diagnosticKey: z.string(),
  label: z.string(),
  score: z.number().min(0),
  rate: z.number().min(0),
  kind: z.enum([
    'dealbreaker',
    'must_gap',
    'role_mismatch',
    'seniority_mismatch',
  ]),
});
export type PoolDiagnosticsTopLeak = z.infer<
  typeof PoolDiagnosticsTopLeakSchema
>;

export const PoolDiagnosticsSchema = z.object({
  poolSize: z.number().int().nonnegative(),
  excludedDuplicates: z.number().int().nonnegative(),
  excludedParseFailures: z.number().int().nonnegative(),
  tierMix: z.object({
    strong_yes: z.number().int().nonnegative(),
    worth_a_call: z.number().int().nonnegative(),
    needs_human_check: z.number().int().nonnegative(),
    not_a_fit: z.number().int().nonnegative(),
  }),
  signalRatio: z.number().min(0).max(1),
  dealbreakerRates: z.array(
    z.object({
      criterionId: z.string(),
      name: z.string(),
      failCount: z.number().int().nonnegative(),
      unknownCount: z.number().int().nonnegative(),
      failRate: z.number().min(0).max(1),
      unknownRate: z.number().min(0).max(1),
      leakScore: z.number().min(0),
    }),
  ),
  mustGaps: z.array(
    z.object({
      criterionId: z.string(),
      name: z.string(),
      gapCount: z.number().int().nonnegative(),
      gapRate: z.number().min(0).max(1),
    }),
  ),
  roleMismatchCount: z.number().int().nonnegative(),
  roleMismatchRate: z.number().min(0).max(1),
  seniorityMismatchCount: z.number().int().nonnegative(),
  seniorityMismatchRate: z.number().min(0).max(1),
  seniorityUnknownCount: z.number().int().nonnegative(),
  topLeak: PoolDiagnosticsTopLeakSchema.nullable(),
  metrics: z.record(z.string(), z.number()),
});
export type PoolDiagnostics = z.infer<typeof PoolDiagnosticsSchema>;

export const PostingRequestSchema = z.object({
  jd: z
    .string()
    .trim()
    .min(50, 'Job description must be at least 50 characters.')
    .max(12_000, 'Job description must be 12,000 characters or fewer.'),
  scorecard: ScorecardSchema,
  region: RegionSchema,
  diagnostics: PoolDiagnosticsSchema.nullable()
    .optional()
    .transform((v) => v ?? null),
  currentPosting: PostingSchema.nullable()
    .optional()
    .transform((v) => v ?? null),
  intakeConflicts: z
    .array(IntakeConflictSchema)
    .max(6)
    .nullable()
    .optional()
    .transform((v) => v ?? null),
});
export type PostingRequest = z.infer<typeof PostingRequestSchema>;

// ---------- Screen Kit (T7, fast model -> normalizeScreenKit -> ScreenKitSchema) ----------
export const ScreenKitQuestionSchema = z.object({
  text: z.string().min(1).max(220),
  criterionId: z.string().regex(/^C[1-8]$/),
  listenFor: z.string().min(1).max(160),
});
export type ScreenKitQuestion = z.infer<typeof ScreenKitQuestionSchema>;

export const ScreenKitSchema = z.object({
  questions: z.array(ScreenKitQuestionSchema).length(3),
  outreachDraft: z.string().min(1).max(900),
});
export type ScreenKit = z.infer<typeof ScreenKitSchema>;

/**
 * Strict-mode friendly LLM-facing schema for Screen Kit:
 * plain objects, all keys required, no `.min`/`.max`/`.refine`.
 * Post-call `normalizeScreenKit()` enforces length caps and binds Q1 to flip.criterionId.
 */
export const ScreenKitLLMOutputSchema = z.object({
  questions: z.array(
    z.object({
      text: z.string(),
      criterionId: z.string(),
      listenFor: z.string(),
    }),
  ),
  outreachDraft: z.string(),
});
export type ScreenKitLLMOutput = z.infer<typeof ScreenKitLLMOutputSchema>;

export const ApprovedEvidenceItemSchema = z.object({
  criterionId: z.string().regex(/^C[1-8]$/),
  criterionName: z.string().max(60),
  quote: z.string().max(300),
  effectiveScore: z.number().int().min(0).max(3),
  quoteState: QuoteStateSchema,
  entailment: EntailmentSchema,
  artifact: ArtifactVerdictSchema,
});
export type ApprovedEvidenceItem = z.infer<typeof ApprovedEvidenceItemSchema>;

export const ScreenKitFlipSchema = z.object({
  criterionId: z.string().regex(/^C[1-8]$/),
  criterionName: z.string().max(60),
  currentRank: z.number().int().positive(),
  newRank: z.number().int().positive(),
  copy: z.string().max(200),
});
export type ScreenKitFlip = z.infer<typeof ScreenKitFlipSchema>;

export const ScreenKitRequestSchema = z.object({
  scorecard: ScorecardSchema,
  candidateId: IdSchema,
  displayName: z.string().trim().min(1).max(80),
  approvedEvidence: z.array(ApprovedEvidenceItemSchema).max(8),
  flip: ScreenKitFlipSchema.nullable()
    .optional()
    .transform((v) => v ?? null),
  openCriteria: z
    .array(z.string().regex(/^C[1-8]$/))
    .max(8)
    .optional()
    .default([]),
});
export type ScreenKitRequest = z.infer<typeof ScreenKitRequestSchema>;

// ---------- HM Brief payload (T7, URL hash) ----------
export const BriefWatchlistItemSchema = z.object({
  rank: z.number().int().positive(),
  name: z.string().max(60),
  tier: z.string().max(30),
  fit: z.number().min(0).max(100),
  flip: z.string().max(120),
  q1: z.string().max(160).nullable(),
});
export type BriefWatchlistItem = z.infer<typeof BriefWatchlistItemSchema>;

export const BriefPayloadSchema = z.object({
  v: z.literal(1),
  role: z.object({
    title: z.string().max(80),
    priorities: z
      .array(
        z.object({
          name: z.string().max(40),
          weight: z.number().min(0).max(100),
        }),
      )
      .max(3),
  }),
  top: z
    .array(
      z.object({
        rank: z.number().int().positive(),
        name: z.string().max(60),
        tier: z.string().max(30),
        fit: z.number().min(0).max(100),
        coverage: z.number().min(0).max(100),
        evidence: z
          .array(
            z.object({
              c: z.string().max(40),
              q: z.string().max(140),
              s: z.string().max(40),
            }),
          )
          .max(2),
        flip: z.string().max(120).nullable(),
        q1: z.string().max(160).nullable(),
      }),
    )
    .max(5),
  compare: z
    .object({
      a: z.string().max(60),
      b: z.string().max(60),
      lines: z.array(z.string().max(140)).max(3),
    })
    .nullable(),
  watchlist: z.array(BriefWatchlistItemSchema).max(3).optional(),
  generatedAt: z.string().max(40),
});
export type BriefPayload = z.infer<typeof BriefPayloadSchema>;

// ---------- Eval metrics & recorded snapshot (T7, Spec §3.14) ----------
export const EvalCueSchema = z.enum([
  'name',
  'university',
  'demographic_cue',
  'career_gap',
]);
export type EvalCue = z.infer<typeof EvalCueSchema>;

export const EvalVerdictSchema = z.enum(['pass', 'watch', 'fail']);
export type EvalVerdict = z.infer<typeof EvalVerdictSchema>;

export const EvalCriterionAgreementSchema = z.object({
  criterionId: z.string(),
  criterionName: z.string(),
  exactAgreementRate: z.number().min(0).max(1),
  meanAbsDelta: z.number().min(0),
  comparisons: z.number().int().nonnegative(),
});
export type EvalCriterionAgreement = z.infer<
  typeof EvalCriterionAgreementSchema
>;

export const EvalCueSwapResultSchema = z.object({
  cue: EvalCueSchema,
  sampleSize: z.number().int().nonnegative(),
  signedMeanDelta: z.number(),
  meanAbsDelta: z.number().min(0),
  tierFlipCount: z.number().int().nonnegative(),
  tierFlipRate: z.number().min(0).max(1),
  verdict: EvalVerdictSchema,
});
export type EvalCueSwapResult = z.infer<typeof EvalCueSwapResultSchema>;

export const EvalSnapshotSchema = z.object({
  version: z.literal(1),
  recordedAt: z.string(),
  scorecardHash: z.string(),
  model: z.string(),
  subsetIds: z.array(z.string()),
  subsetSize: z.number().int().nonnegative(),
  runBNote: z.string(),
  stability: z.object({
    spearmanRho: z.number(),
    top5Overlap: z.number().min(0).max(1),
    exactScoreAgreement: z.number().min(0).max(1),
    meanAbsScoreDelta: z.number().min(0),
    noiseFloor: z.number().min(0),
    perCriterion: z.array(EvalCriterionAgreementSchema),
  }),
  cueSwaps: z.array(EvalCueSwapResultSchema),
  caption: z.string(),
});
export type EvalSnapshot = z.infer<typeof EvalSnapshotSchema>;
