import { z } from 'zod';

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
});
export type TraceStage = z.infer<typeof TraceStageSchema>;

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
