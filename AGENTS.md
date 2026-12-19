# AGENTS.md — Proofline Engineering Rules

## Planning Docs
Read these before changing architecture or scope:
- `docs/02-decisions.md` — Locked architecture, `P0`/`P1` scope, Google AI Studio privacy/rate-limit notes, and trade-offs.
- `docs/03-spec.md` — Pinned package versions, Zod schemas, deterministic engine formulas, API contracts, security guards, and fixture blueprint.
- `docs/04-tickets.md` — Vertical-slice tickets (`T1`–`T9`) and per-ticket Done gates.
- `docs/05-engineering-log.md` — Living engineering mindset, Mermaid SDLC diagram, append-only challenge/fix log, Ticket Audit Trail, and demo cheat sheet.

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
- Read `GOOGLE_GENERATIVE_AI_API_KEY`, `LLM_FAST_MODEL` (default `gemini-3.5-flash-lite`), and `LLM_STRONG_MODEL` (default `gemini-3-flash-preview`) from environment variables via `src/lib/env.ts` and `src/lib/llm/models.ts`. Never hardcode API keys or bypass env-configured model IDs.
- Keep `getMinimalThinkingProviderOptions()` scoped to health smoke pings (or lightweight extraction where explicitly appropriate). Preserve default model reasoning on `LLM_STRONG_MODEL` for `Intake`, `Scorecard`, `Posting`, and `Entailment`.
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

## Direct Verification Loop
- **Vercel CLI (`npx vercel` only — bare `vercel` is not installed):**
  - After pushing to `main`, verify deploy readiness and logs read-only:
    - `npx vercel ls -n 5` (list recent deployments)
    - `npx vercel inspect <deployment-url> --wait --timeout 3m` (wait for `Ready`; add `--logs` for build logs)
    - `npx vercel logs --environment production --since 15m` (check `npx vercel logs --help` before adding flags)
  - Never run `npx vercel env pull` into tracked files, and never print, read aloud, or commit `.env.local` or `VERCEL_OIDC_TOKEN` (`.vercel` and `.env*` except `.env.example` stay gitignored).
- **HTTP smoke checks:** Run targeted `curl` checks against local `next start` or prod (`https://proofline-blush.vercel.app`). Keep live LLM pings (`GET /api/health?ping=1`) to **1 shot per check** to conserve Google AI Studio free-tier RPD.
- **Browser UI checks (Ticket 2+):** Use isolated headless Playwright Chromium for UI, console-error, and Network-tab verification (never attach to or touch the user's Brave browser). Keep UI checks quota-safe: run local mocked headless Playwright Chromium (0 RPD) first, then run minimal targeted live checks only where needed.
- **GitHub CLI (`gh api` only for issues):** Use `gh api repos/:owner/:repo/issues/...` instead of `gh issue view` or `gh issue comment`, because this environment's older `gh` CLI fails on deprecated GraphQL `projectCards`.

## Branch, PR & Engineering Log Workflow (`T3`–`T9`)
- `T1` (`#1`) and `T2` (`#2`) were committed directly to `main` during initial bootstrap.
- Starting with `T3` through `T9`, every ticket MUST run on a short feature branch (`feat/t<N>-<slug>`), open a Pull Request against `main` with `Closes #<issue>`, and squash-merge into `main` so Vercel auto-deploys cleanly.
- Before closing or merging each ticket, append a concise 3–5 line entry to `docs/05-engineering-log.md` (`Challenge / Root Cause / Fix & Metric / Commit or PR`) and update its row in the **Ticket Audit Trail** table.

## Installed Workflow Skills & Precedence
- Workspace skills installed from `https://github.com/mattpocock/skills` (`6634aff`, MIT — see `.agents/skills/LICENSE-mattpocock-skills`) under Antigravity's workspace discovery path `.agents/skills/`:
  - `.agents/skills/implement/SKILL.md` (user-invoked: `disable-model-invocation: true`) — drives per-ticket implementation via `tdd` and closes out with `code-review`.
  - `.agents/skills/tdd/SKILL.md` (+ `tests.md`, `mocking.md`) — red-green-refactor discipline for pure deterministic seams (`src/lib/engine/*`, `src/lib/security/*`).
  - `.agents/skills/code-review/SKILL.md` — dual-axis Standards + Spec diff review before PR merge.
  - `.agents/skills/pr/SKILL.md` (+ `CREDITS.md`) — concise PR template (Summary visual, Before/After Evidence, Merge Danger).
- **Precedence:** `AGENTS.md` rules always override installed skills — including `Branch → PR → Squash Merge`, `Closes #<issue>`, `docs/05-engineering-log.md` updates, `npx vercel` read-only checks, zero-secrets hygiene, quota-safe Playwright, and locked `docs/03-spec.md` seams.
- **Discovery skills excluded:** `wayfinder`, `to-spec`, `to-tickets`, and `setup-matt-pocock-skills` are intentionally NOT installed and remain reserved for genuinely new or ambiguous features — never re-run planning discovery on already-locked `P0` tickets `T3`–`T9`.
- Planning/architecture sessions (Carbon/Opus) stay read-only; execution runs in a fresh session on a lighter model; never spawn subagents without explicit user approval.

## Ticket Done Gate
Before committing any ticket:
1. `npm run typecheck` (`tsc --noEmit`) passes.
2. Targeted `vitest` test files pass.
3. `npm run build` passes.
4. `git grep -i "api_key=" -- ':!*.example'` is empty.
