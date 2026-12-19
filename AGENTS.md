# AGENTS.md — Proofline Engineering Rules

## Planning Docs
Read these before changing architecture or scope:
- `docs/02-decisions.md` — Locked architecture, `P0`/`P1` scope, Google AI Studio privacy/rate-limit notes, and trade-offs.
- `docs/03-spec.md` — Pinned package versions, Zod schemas, deterministic engine formulas, API contracts, security guards, and fixture blueprint.
- `docs/04-tickets.md` — Vertical-slice tickets (`T1`–`T9`) and per-ticket Done gates.

## LLM SDK Contract (`ai@7.1.15` + `@ai-sdk/google@4.0.146`)
- **Required structured-output pattern (only allowed LLM call pattern):**
  ```ts
  import { generateText, Output } from 'ai';

  const { output, usage } = await generateText({
    model: models.fast, // or models.strong
    instructions: SYSTEM_PROMPT,
    prompt: userPrompt,
    output: Output.object({ schema, name: 'snake_case_name' }),
    temperature: 0,
    maxRetries: 1,
    abortSignal: AbortSignal.timeout(45_000),
  });
  ```
- **Never** use deprecated `generateObject` or the deprecated `system` parameter.
- Read `GOOGLE_GENERATIVE_AI_API_KEY`, `LLM_FAST_MODEL`, and `LLM_STRONG_MODEL` from environment variables via `src/lib/env.ts` and `src/lib/llm/models.ts`. Never hardcode API keys or bypass env-configured model IDs.
- Keep LLM-facing Zod schemas strict-mode friendly: plain objects, all keys required, `.nullable()` instead of `.optional()`, and no `.refine` (enforce invariants post-call with `normalize*()`).
- Always sanitize and wrap untrusted candidate documents in `<untrusted_candidate_document id="...">...</untrusted_candidate_document>` via `src/lib/security/sanitize.ts`.

## Architecture & Determinism
- Next.js 16 App Router (`src/`), TypeScript, Tailwind CSS, `shadcn/ui`, deployed on Vercel with `export const runtime = 'nodejs'` on API routes. No database, auth, Redis, or server session state.
- The LLM produces per-criterion signals only. All scoring math (Fit, Coverage, Upside, tiers, dealbreaker gates, Impact Map, Flip Conditions, Pairwise Calibration, Pool Diagnostics, Eval metrics) lives in pure, unit-tested TypeScript under `src/lib/engine/*`.
- Keep all security guards (`sanitize`, `ssrf`, `rate-limit`) under `src/lib/security/*` with unit tests.

## No-Secrets & Original-Code Rules
- **No secrets in repo or logs:** Never hardcode, commit, print, or return API keys or tokens. `.env*` files are gitignored except `.env.example`. Before committing, verify `git grep -i "api_key=" -- ':!*.example'` returns nothing.
- **No real personal resumes:** All fixtures and demos use fictional personas only. Keep the Google AI Studio privacy notice visible on upload surfaces advising users not to upload real personal resumes.
- **Original code only:** Write all application code fresh in this repository. Only CLI-generated `shadcn/ui` primitives (`src/components/ui/*`) are permitted as generated boilerplate and must be credited in the README.

## Ticket Done Gate
Before committing any ticket:
1. `npm run typecheck` (`tsc --noEmit`) passes.
2. Targeted `vitest` test files pass.
3. `npm run build` passes.
4. `git grep -i "api_key=" -- ':!*.example'` is empty.
