# 05 — Proofline Engineering Log & Spec-Driven Lifecycle

Decisions: [02-decisions.md](./02-decisions.md) · Spec: [03-spec.md](./03-spec.md) · Tickets: [04-tickets.md](./04-tickets.md) · Agent Contract: [AGENTS.md](../AGENTS.md)

**Repository:** https://github.com/alialsharqawi/proofline · **Live App:** https://proofline-blush.vercel.app

---

## 1. Engineering Mindset & Spec-Driven Lifecycle

Proofline is built with modern AI-first software engineering discipline rather than ad-hoc vibe coding. Every product claim, scoring formula, and deployment check is backed by explicit documentation, deterministic unit-tested TypeScript, and an auditable delivery trail.

- **Full documented SDLC end to end:** Product framing and locked architecture (`02-decisions.md`) → pinned packages, Zod schemas, deterministic formulas, and security guards (`03-spec.md` + `AGENTS.md`) → vertical-slice tickets (`04-tickets.md`) → GitHub Issues (`#1`–`#9`) → isolated feature branches, Pull Requests (`Closes #<issue>`), and squash merges → automated Vercel production deploys and read-only telemetry → systematic evaluations (`T7` pre-cached / `T8` live re-run) → prioritized `P1` enhancements.
  - *Bootstrap vs. delivery cadence:* `T1` (`#1`) and `T2` (`#2`) were committed directly to `main` during initial repo/deploy bootstrap; starting with `T3` (`#3`) through `T9` (`#9`), every ticket follows a strict `feat/t<N>-<slug>` Branch → PR (`Closes #<issue>`) → Squash Merge workflow.
- **Conscious workflow-skills adoption:** Adopting the structured `wayfinder → to-spec → to-tickets → implement` discipline (inspired by Matt Pocock's workflow skills model) keeps agent execution scoped, verifiable, and repeatable per ticket. On an already-locked 24-hour sprint spec, we deliberately avoid redundant re-discovery on settled `P0` tickets and reserve full discovery passes for genuinely new or ambiguous features.
- **Core engineering discipline:**
  - *Decisions before code:* Architecture, provider choice, cut lines, and honest trade-offs are locked before scaffolding.
  - *Deterministic math outside the LLM:* LLMs emit strict structured per-criterion signals only; pure TypeScript under `src/lib/engine/*` computes weight normalization, canonical SHA-256 lock hashes, Fit/Coverage/Upside, dealbreaker gates, tiers, Impact Maps, Flip Conditions, Pairwise Calibration, Pool Diagnostics, and Eval metrics.
  - *Strict agent contract:* `AGENTS.md` enforces the `ai@7.1.15` `generateText` + `Output.object` contract, strict-mode-friendly LLM schemas, untrusted XML prompt isolation, zero-secrets hygiene, and per-ticket Done gates.
  - *Zero-trust verification loop:* Every slice is verified locally (`tsc --noEmit`, `vitest`, `next build`, mocked isolated headless Playwright Chromium with 0 RPD spend) and on live Vercel production (`npx vercel ls`/`inspect`/`logs`, targeted `curl`, minimal end-to-end Playwright).
  - *Honest fallbacks & transparent traces:* Transient upstream failures on `models.strong` trigger a single-step fallback to `models.fast` that explicitly records actual `modelUsed` and `fallbackReason` in the trace—never hidden or faked.
- **Living append-only build record:** This file serves as the canonical running log of engineering challenges, root causes, measured fixes, ticket metrics, and pipeline links for both code review and the final demo presentation.

```mermaid
flowchart LR
  A["Product Idea & Decisions (02-decisions.md)"] --> B["Spec & Agent Contract (03-spec.md + AGENTS.md)"]
  B --> C["Tickets (04-tickets.md)"]
  C --> D["GitHub Issues (#1-#9)"]
  D --> E["Branch / PR / Squash Merge (T3-T9)"]
  E --> F["Vercel Live Deploy & Telemetry"]
  F --> G["Evals & Benchmarks (T8)"]
  G --> H["P1 Roadmap & Enhancements"]
```

---

## 2. Challenges, Root Causes & Measured Fixes (Append-Only Log)

### T1 · `gemini-helium` latency, HTTP 503 spikes & 20 RPD free-tier cap
- **Challenge:** Early T1 smoke pings on `gemini-helium` took `26.8s–43.5s` per call (`41.6s` even with `thinkingLevel: minimal`), triggered intermittent HTTP 503 high-demand errors, and hit a 20 requests/day free-tier ceiling.
- **Root Cause:** Heavy default reasoning latency combined with tight free-tier RPD/capacity limits on the preview model made it unsuitable for multi-resume screening within Vercel's `maxDuration = 60` cap.
- **Fix & Metric:** Benchmarked sibling Google AI Studio models locally—`gemini-3.5-flash-lite` (`~679–765 ms`, 0 reasoning tokens) and `gemini-3-flash-preview` (`~845–885 ms` minimal / `~1,675 ms` default reasoning)—switched env defaults in `src/lib/env.ts` and `docs/02-decisions.md`, and verified live `Output.object` support.
- **Commit:** `c33c1d3`

### T1 · Hidden `maxRetries: 1` masked HTTP 503/429 as generic `upstream_timeout`
- **Challenge:** Early `/api/health?ping=1` failures returned opaque `upstream_timeout` errors instead of identifying the real upstream HTTP status.
- **Root Cause:** An SDK `maxRetries: 1` retry loop running inside a `25s` `AbortSignal.timeout` aborted mid-retry, swallowing HTTP 503/429 details; pinging identical `fast === strong` model IDs also doubled RPM/concurrency pressure.
- **Fix & Metric:** Raised route `maxDuration = 60` and `PING_TIMEOUT_MS = 52_000`, set `maxRetries: 0` on health smoke pings so HTTP `503`/`429`/`404` fail fast with exact status + elapsed milliseconds, deduplicated pings when `fast === strong`, and kept all telemetry strictly secret-free.
- **Commit:** `54b5d8e`

### T1 · Vercel env var drift, `NEXT_PUBLIC_` type constraint & snap Node `EACCES`
- **Challenge:** Switching model defaults in code did not take effect on prod initially, setting `NEXT_PUBLIC_APP_URL` failed under Vercel's Secret variable type, and global `npm i -g vercel` failed with `EACCES`.
- **Root Cause:** Existing dashboard env vars overrode code defaults until updated and redeployed; Vercel requires `NEXT_PUBLIC_*` vars to be plain `Config` values rather than `Secret`; snap-packaged Node restricts global prefix writes.
- **Fix & Metric:** Updated Vercel env vars, recreated `NEXT_PUBLIC_APP_URL` as `Config`, redeployed, and standardized the verification loop on `npx vercel` (`69.5.1`, read-only `ls`/`inspect`/`logs`) in `AGENTS.md`.
- **Commit:** `c33c1d3`

### T1 → T2 · Transient `http_503_high_demand` on `gemini-3-flash-preview` during T1 ping
- **Challenge:** In T1 prod verification, `fast` (`gemini-3.5-flash-lite`) passed `Output.object` in `~0.56s`, while `strong` (`gemini-3-flash-preview`) hit a transient upstream `http_503_high_demand` after `~19.8s`.
- **Root Cause:** Preview-tier capacity spikes on Google AI Studio can fail a `strong` request even after SDK retry, which would otherwise break Intake or Scorecard generation mid-demo.
- **Fix & Metric:** Built `generateStructuredObject()` (`src/lib/llm/structured.ts`) preserving default reasoning on `models.strong`, retrying once on `NoObjectGeneratedError`, unwrapping `RetryError` to detect `503`/`429`/timeout, and executing a transparent single-step fallback `models.strong → models.fast` that records actual `modelUsed` and `fallbackReason` in the trace (verified by 5 unit tests in `structured.test.ts`).
- **Commit:** `fe148b9`

### T2 · Live strong-tier latency & quota-safe Playwright verification
- **Challenge:** Full structured Intake (`role_intake_reality_check`) and Scorecard (`anchored_hiring_scorecard`) generation on `gemini-3-flash-preview` with default reasoning takes double-digit seconds, and repeated automated UI runs would burn Google AI Studio free-tier RPD.
- **Root Cause:** Rich structured reasoning outputs (`~2.9k–4.3k` output tokens) naturally take ~12–18s per call, while UI regression runs do not need live model calls for every assertion.
- **Fix & Metric:** Split Playwright verification into two tiers: (1) local mocked headless Playwright Chromium (`0` live LLM calls, verifying landing, fixture load, fallback badge display, collapsed anchors, weight normalization on lock, stepper unlocks, `localStorage` persistence, and real `/api/parse`), plus (2) one single end-to-end live prod check (`2` LLM calls total: `POST /api/intake` `12,229 ms` [1288 in / 2903 out tokens], `POST /api/scorecard` `17,238 ms` [1846 in / 4303 out tokens], both succeeded on `gemini-3-flash-preview` with no fallback, lock hash `a391cbf760e73d91…`, `0` console/page/request errors). Added per-instance LRU caching (`src/lib/llm/cache.ts`) and clear loading feedback to protect RPD and UX.
- **Commit:** `fe148b9` (deploy `dpl_6r9CKGcMWDcBr2jjY2YA6iGMA9dX`)

### Pre-`T3` · Workflow skills install & Code-First Design System (`v1.0`)
- **Challenge:** Needed repeatable per-ticket engineering discipline and a cohesive editorial B2B visual language before building `T3`–`T7`, without re-running discovery planning on locked `P0` scope or altering API/engine code.
- **Root Cause:** Bootstrap `T1`–`T2` views used default shadcn neutrals and inline Tailwind palette classes (`amber`/`rose`/`emerald`) with no shared semantic token layer, no live `/design` sign-off surface, and no installed implementation/review skills.
- **Fix & Metric:** Inspected `mattpocock/skills` (`6634aff`, MIT) outside the repo and installed only `implement`, `tdd`, `code-review`, and `pr` into `.agents/skills/` (documented precedence in `AGENTS.md`; Figma/Canva MCP: not configured locally). Defined the warm stone (`#F7F6F3`) + deep spruce (`#134E4A`) + 6 WCAG AA semantic pairs (`4.88:1`–`17.80:1`) and `IBM Plex Sans`/`IBM Plex Mono` pairing in `docs/06-design-system.md`, `globals.css`, `layout.tsx`, and `/design` (linked subtly from `/debug` only). Mocked headless Playwright (`0` LLM calls) caught and fixed mobile `C2`/`C4` criterion-row crushing at `390×844`, a React key transition flash on `Lock Scorecard` → `Unlock to Edit`, `Role Success Summary` clipping, and literal backticks on `/design`; final run passed with `0` console/page/request errors and `0px` overflow across all 7 desktop/mobile checks.
- **Branch / PR:** `chore/skills-and-design-system` (PR [#10](https://github.com/alialsharqawi/proofline/pull/10), squash-merged in `c4f2b95`)

### `T3` · Shared route-deadline budgets, two-pass blind entailment & 2-worker `Retry-After` queue
- **Challenge:** Running two sequential structured LLM calls (`score` Pass 1 + blind `entail` Pass 2) inside `/api/score` risked exceeding Vercel's `maxDuration = 60` ceiling on retries, while firing 4 unthrottled parallel workers risked HTTP 429 bursts on Google AI Studio's free-tier RPM limits.
- **Root Cause:** `generateStructuredObject()` previously gave each retry a fresh per-attempt timeout (`maxRetries: 1` on primary `strong`), and `use-proofline-store.ts` evaluated `persistWarning` synchronously before Zustand's `persist` storage write ran.
- **Fix & Metric:** Enforced a shared `52s` wall-clock `deadlineAtMs` across multi-pass routes (`maxRetries: 0` on primary `strong`, HTTP 429 `Retry-After` header extraction), built the pure deterministic engine (`quote.ts`, `score.ts`, `consistency.ts`, `links.ts`), capped the client batch queue at **2 parallel workers** with `Retry-After` backoff + client/server cache-key parity + client dedup + inline paste recovery + raw-text `localStorage` compaction, and authored **12 high-signal synthetic personas** (`N = 10` active scored + 1 duplicate + 1 failed scan). Dual-axis Standards + Spec review caught and fixed a JS `%\b` percentage-metric boundary bug in `hasMetric()`, `>120`-char anchor step parity in `verifyQuote()`, and offline `liveDisabled` paste transitions. Verified across `16/16` Vitest suites (`70/70` tests) and mocked headless Playwright (`0` console/page errors, `0px` desktop/mobile overflow). Also locked the `T8` (`#8`) cut-line call early: skip `First-Friday` filler and live multi-dozen-call `POST /api/eval` on Vercel in favor of reproducible offline `scripts/run-eval.ts` powering the `$0` Eval tab in `T7`.
- **Branch / PR:** `feat/t3-scoring-engine` (`Closes #3`)

---

## 3. Ticket Audit Trail (`T1`–`T9`)

| Ticket | Issue # | Branch / PR | Commit | Key Verification / Metric |
|---|---|---|---|---|
| `T1` Scaffold, live deploy & risk proof | [#1](https://github.com/alialsharqawi/proofline/issues/1) (Closed) | `main` (bootstrap) | `d962124`, `dad5692`, `54b5d8e`, `c33c1d3` | `GET /api/health` green on Vercel (`keyConfigured: true`); 4/4 parser fixtures passed (`unpdf`, `mammoth`, scanned paste fallback, dedup); `fast` ping `~0.56s`. |
| `T2` Intake Reality-Check → locked Scorecard | [#2](https://github.com/alialsharqawi/proofline/issues/2) (Closed) | `main` (bootstrap) | `fe148b9` | `8/8` test files (`40/40` tests); prod `dpl_6r9CKGcMWDcBr2jjY2YA6iGMA9dX` (`Ready`); live `intake` `12,229 ms` (Unicorn Alert + 4 conflicts) & `scorecard` `17,238 ms` (7 criteria, sum 100); hash `a391cbf760e73d91…`; `0` console/request errors. |
| `T3` Scoring engine + batch queue + ranked list | [#3](https://github.com/alialsharqawi/proofline/issues/3) | `feat/t3-scoring-engine` | Pending squash merge | `16/16` test files (`70/70` tests); 2-pass `/api/score` + blind entailment + `verifyQuote` (`0.90` Levenshtein); 12 synthetic personas; Playwright batch (`01–04` + `429` retry + scanned paste recovery, `0` errors, `0px` overflow). |
| `T4` Proof-of-Work engine (links + SSRF) | [#4](https://github.com/alialsharqawi/proofline/issues/4) | Pending | Pending | Pending |
| `T5` Decision-Story Review + Impact Map + Flip + Calibration + demo | [#5](https://github.com/alialsharqawi/proofline/issues/5) | Pending | Pending | Pending |
| `T6` Posting Studio + Pool Diagnostics | [#6](https://github.com/alialsharqawi/proofline/issues/6) | Pending | Pending | Pending |
| `T7` Screen Kit + HM Brief + Trace + pre-cached Eval | [#7](https://github.com/alialsharqawi/proofline/issues/7) | Pending | Pending | Pending |
| `T8` Cut-line bundle (Live Eval re-run, First-Friday) | [#8](https://github.com/alialsharqawi/proofline/issues/8) | Deferred (`P1` cut line) | N/A | Deliberately deferred to protect Google AI Studio free-tier RPM/RPD & Vercel 60s reliability; Eval readout ships in `T7` via reproducible offline `scripts/run-eval.ts` (`$0` prod tab). |
| `T9` Release: README, polish, demo video | [#9](https://github.com/alialsharqawi/proofline/issues/9) | Pending | Pending | Pending |

---

## 4. Demo Video Cheat Sheet (1–2 min recording)

**Verified URLs to open before recording:**
- Live app: https://proofline-blush.vercel.app
- GitHub repo: https://github.com/alialsharqawi/proofline
- GitHub Issues board: https://github.com/alialsharqawi/proofline/issues
- Engineering Log (this file): https://github.com/alialsharqawi/proofline/blob/main/docs/05-engineering-log.md

### Segment 1 — Product Demo (~75s)
1. **The hook (Landing → Role / Demo):** Open `https://proofline-blush.vercel.app`. Show the 3-line thesis: three resumes all claim *"Built AI automations"*—where's the proof?
2. **Reality-Check → Locked Scorecard (`T2`):** Show the Lanternfield Growth JD vs. HM notes surfacing the **Unicorn Alert**, concrete conflicts, and 3 framing questions → **Locked Scorecard** with canonical SHA-256 hash unlocking `Posting` and `Screen`.
3. **Proof Lens → Decision Story → Flip → Posting & Brief (`T3`–`T7`):** Click through the 3 *"Built AI automations"* candidates (verified artifact ✓ vs. claim-only vs. empty-fork contradiction ✗), highlight the 5-beat Decision Story + Impact Map + Flip Condition, flash Posting Studio + Pool Diagnostics rewrite, and open the shareable `/brief#d=` link.

### Segment 2 — Engineering Lifecycle Flash (~20s)
Quickly flash 3 tabs on screen to demonstrate AI-first software engineering rigor:
1. **Spec & Contract tab:** `docs/02-decisions.md` + `docs/03-spec.md` + `AGENTS.md` (locked math outside the LLM, strict `Output.object` contract, zero-secrets & SSRF guards).
2. **GitHub Issues & PRs tab:** `https://github.com/alialsharqawi/proofline/issues` + merged `T3`–`T9` PRs showing vertical-slice issues → branches → squash merges (`Closes #<issue>`) triggering Vercel production deploys.
3. **Engineering Log tab:** `docs/05-engineering-log.md` — show the **Mermaid lifecycle flowchart**, the **Challenges & Measured Fixes** log (e.g., `gemini-helium` → `flash-lite` / `3-flash-preview`, `strong → fast` transparent fallback), and the **Ticket Audit Trail** table.

### Segment 3 — Evaluation & `P1` Next Steps (~15s)
- Show the **Eval tab** (`T7` pre-cached Spearman `ρ`, Top-5 overlap, and cue-swap Bias `Δ` vs. noise floor with the honest smoke-test caption; live re-run metrics `Pending T8`).
- Close on the transparent **`P1` roadmap** (`#8`: live Eval re-run endpoint, First-Friday mission preview, and deferred Future Work in `docs/02-decisions.md`).
