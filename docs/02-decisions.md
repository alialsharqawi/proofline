# 02 — Locked Decisions: Proofline
*"Don't just shortlist talent. Build the case for the hire."* · Deadline **Sun Dec 20, 10:00 IST = 06:30 EET** · freeze 03:30 EET.

## Architecture
- **One Next.js 16 App Router app** (TS, Tailwind, shadcn/ui) on **Vercel**, Node runtime. No auth, DB, Redis, vector store or RAG.
- **The server holds no state.** Session state lives in the browser (Zustand + `localStorage`). The demo is static JSON holding **recorded real model outputs**, so it costs \$0 and works even if the API key fails.
- **LLM via `ai@7.1.15`:** `generateText({ instructions, prompt, output: Output.object({ schema }) })`. Both `generateObject` and `system` are deprecated in v7.
  - `LLM_FAST_MODEL`: per-resume scoring, blind entailment, Screen Kit.
  - `LLM_STRONG_MODEL`: Intake, Scorecard, Posting Studio, P1 tie-breaker.
  - **Provider locked: Google AI Studio** via `@ai-sdk/google@4.0.146` (`GOOGLE_GENERATIVE_AI_API_KEY`). Default `LLM_FAST_MODEL=gemini-3.5-flash-lite`, `LLM_STRONG_MODEL=gemini-3-flash-preview` (read from env vars—never hardcoded—so either tier can be swapped without code changes).
  - **T1 model benchmark note:** Initially tested `gemini-helium`, which took 27–44s per call (41.6s even at `thinkingLevel: minimal`), returned intermittent HTTP 503 high-demand errors, and hit a 20 requests/day Free Tier cap. Switched defaults to `gemini-3.5-flash-lite` (~680–765 ms, 0 reasoning tokens) and `gemini-3-flash-preview` (~845 ms minimal ping / ~1.68s default reasoning) after verifying `Output.object` cleanly on both. Minimal-thinking `providerOptions` stays scoped to health pings (or lightweight extraction where appropriate); preserve default reasoning on `LLM_STRONG_MODEL` for Intake, Scorecard, Posting, and Entailment.
- **The LLM gives per-criterion signals; code does every number.** Code computes Fit, Coverage, tiers, gates, Impact Map, Flip Conditions, calibration and diagnostics in pure TypeScript (`src/lib/engine/*`), all unit-tested.
- **The client runs the batch** (4 parallel `/api/score` calls with retry per file), not one long SSE request. The HM Brief is an lz-string URL hash of ≤ ~3.5k chars.

## Scope
| P0 (must ship) | P1 (cut line, in order) |
|---|---|
| Intake Reality-Check + Unicorn Alert + 3 framing Qs → locked anchored Scorecard + Impact nodes | 1. Live Eval re-run button (`/api/eval`, once per hour) |
| 0–3 anchored scoring, dealbreaker gates, quote verification, blind entailment (≤ 6 claims), evidence strength | 2. First-Friday preview (top 3, pre-cached) |
| Proof-of-Work (GitHub REST + `profile_only` summary + HEAD reachability, SSRF guard) + consistency checks | 3. Top-5 tie-breaker (only when ΔFit < 3) |
| Decision-Story UI (5 beats) + Proof Lens + Impact Map + Flip Conditions + Calibrate drawer (manual sliders + 3-pick Pairwise Calibration with bounded nudges & inconsistency notes) | 4. Risk flips for the top 5 |
| Screen Kit (Decision-Flipper Q1) + deterministic fixed-template `Not Selected` message | 5. Vision PDF fallback (only if the provider accepts raw PDF input) |
| Standalone Posting Studio + region platform picks + lint + Pool Diagnostics + Diagnose & Rewrite | |
| HM Brief, Agent Trace, pre-cached Eval readout (`Spearman ρ`, `Top-5 overlap`, `Bias Δ`), one-click full-state demo, 4 real parser fixtures, README | |

## Rejected ideas / Future Work
Work Sample Forge · standalone Candidate Experience Studio / bulk rejections · Ask-the-Pool chat · white-text / <2pt font-run parsing and the injection stunt · HTML scraping / headless browser · PDF-to-PNG · zip upload · kanban · real email/LinkedIn posting · voice interviews · fake ML · auth, multi-tenancy, Postgres, Redis.

## Honest trade-offs
1. **Entailment: blind second pass, limited in scope.** One fast call per in-scope candidate checks at most 6 claims. It sees only the requirement, the verified quote and ±300 chars of context, never the score, rationale or name. That closes the obvious rubber-stamping path a single combined call would leave open. **Same model family, so errors are correlated: this is a consistency check, not ground truth.** Claims that aren't checked stay `unchecked` (factor 0.8).
2. **Rate limits are best effort.** Per-IP counters and the daily budget live in memory per serverless instance, aren't shared across instances and reset on cold start. The real protections: hard caps (20 files, 4 MB, 30k chars, 3 links per resume), the \$0 demo, and a **spend cap in the provider console**.
3. **GitHub has hard limits.** Unauthenticated access allows 60 requests/hour, *shared across all users on Vercel's egress IP*, and one repo check costs 4 calls. Mitigations: optional `GITHUB_TOKEN`, demo snapshots, and `Claim Only — rate limited`. A profile URL gets `profile_only` and can never be Verified or Contradiction. Private or 404 repos get `Claim Only`, never Contradiction.
4. **Verification proves existence, not truth.** A verified quote means the text exists in the resume. `Verified in Artifact` means the repo structure checks out (original, README, tests, commits, language), not that the code is good.
5. **"PDF highlight" is a highlight over the extracted source text** plus a link to the original file. No pdf.js canvas layer.
6. **Eval with n = 6–8 is a smoke test, not a fairness audit**, and the UI says so.
7. **Anyone holding a brief link can read the candidate data in it** (the fragment never reaches the server). The demo uses only fictional personas.
8. **All code is original**, written fresh in this repo. The shadcn/ui primitives are CLI-generated and credited.
9. **Google AI Studio rate limits & data privacy.** Live calls authenticate with `GOOGLE_GENERATIVE_AI_API_KEY` from environment variables (never hardcoded or committed). Google AI Studio enforces per-minute and daily rate limits that can throttle burst batches, and depending on account tier, Google AI Studio may retain/use submitted content under its terms—so the UI displays an explicit notice advising judges and testers **not to upload real personal resumes** (use the built-in fictional demo or synthetic test fixtures instead).

## Dated Decisions (Dec 19, 2026)
- **T6 (`2 Posting`) elevated to mandatory P0 scope:** The official WhatsApp problem statement explicitly names *"Given a JD, creates a ready-to-publish job posting and recommends the best platforms to post it on"* as the Additional Feature. It must generate from the cleaned, locked rubric (no unresolved JD conflicts such as Austin office or `5+` yrs production LLM). This also resonates strongly because SuperKreatives is a marketing agency.
- **Stateless API routes + browser-side storage instead of traditional DB:** Intentional buildathon trade-off (even though Unstop's older template mentions a database) to keep candidate resumes off persistent servers and enable zero-setup live judge testing on `https://proofline-blush.vercel.app`. Current client state is persisted in `window.localStorage` (Zustand `persist` in `src/store/use-proofline-store.ts` and batch cache in `src/lib/client/batch-queue.ts`), with quota compaction and zero server session state. Production migration path: PostgreSQL (plus `pgvector` if needed) for persisted roles, rubrics, and audit trails.
- **AI-tool disclosure & `.agents/` separation:** Unstop explicitly permits AI coding tools and free tiers with clear disclosure. The owner owns architecture, specs, deterministic gates/security design, PR review, and live verification; Antigravity (Gemini / Claude models) accelerated implementation, tests, and docs under review. `.agents/` holds workflow helper skills/docs only and is separate from Proofline app code. All app code was built within the 24-hour window.
- **Non-deterministic LLM ranking note:** Live screening runs showed ranking variance between candidates (e.g., Devon vs. Nadia ordering differed across runs due to scorecard hash changes and/or `gemini-3.5-flash-lite` variance). Never hardcode fixed `#1` candidate claims in README, UI copy, or demo scripts.
