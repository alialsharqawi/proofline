# Proofline

> **"Don't just shortlist talent. Build the case for the hire."**

**Live Demo:** [https://proofline-blush.vercel.app](https://proofline-blush.vercel.app) · **Repo:** [alialsharqawi/proofline](https://github.com/alialsharqawi/proofline) · **Engineering Log:** [docs/05-engineering-log.md](docs/05-engineering-log.md)

Most resume screeners take a PDF and return a magic `Match 84%` with a two-line summary. **Proofline** flips that model with one strict rule: **the LLM only extracts structured evidence; deterministic TypeScript computes weights, dealbreaker gates, tiers, flips, calibration, diagnostics, and eval metrics.**

---

## 30-Second Judge Quick-Start (Zero API Keys Needed)

1. Open [https://proofline-blush.vercel.app](https://proofline-blush.vercel.app).
2. Click **`Run sample demo`** — loads the pre-recorded 12-candidate fictional **Lanternfield Growth** (`AI-First Full-Stack Engineer`) run straight into **`Review`** at **`$0`** (`0` live LLM calls).
3. Inspect the **`Proof Lens`** — three candidates all claim *"Built AI automations"*, yet resolve to `verified_in_artifact`, `claim_only`, and `contradiction`.
4. Open **`Pool Diagnostics`** and **`Eval`** (or **`Calibrate`** / **`Agent Trace`** / **`Screen Kit`**) to see deterministic math, live weight sliders + pairwise calibration, and the honest offline eval readout.
5. Switch to **`2 Posting`** to inspect the cleaned job posting (free of resolved JD conflicts), regional platform picks, deterministic lint, and diagnostic-driven **`Diagnose & Rewrite`** changelog.
6. Switch to **`5 Brief`** (and open its shareable `/brief#d=` link) to view the stateless hiring-manager brief with Copy Markdown and Print PDF.

> Note on live runs: LLM scoring has natural variance across runs (for example, `Devon` vs. `Nadia` ordering can differ across live runs or scorecard hashes), so Proofline never promises a fixed `#1` candidate order outside the pinned fixture.

---

## Demo Video

**TBD — YouTube Unlisted link coming before submission** *(1–5 min walkthrough covering the 3 identical claims, Proof Lens, Decision Story, Flip Conditions, Posting Studio + Rewrite, Brief, Engineering Lifecycle, and Eval readout).*

---

## App Screens

Captured directly from the pre-recorded `$0` **Lanternfield Growth** demo (`1440×900`, `2x` DPR, zero live LLM calls):

| Landing | Review & Proof Lens |
|---|---|
| ![Landing screen](docs/assets/screens/01-landing.png) | ![Review and Proof Lens screen](docs/assets/screens/05-review.png) |

### 1 Role — Intake Reality-Check & Locked Scorecard
![Role Intake and Locked Scorecard](docs/assets/screens/02-role.png)

### 2 Posting — Studio, Platform Picks, Lint & Rewrite Changelog
![Posting Studio with Diagnose and Rewrite changelog](docs/assets/screens/03-posting.png)

### 3 Screen — `$0` Guards, Paste Recovery & Ranked Shortlist
![Batch Screen and Ranked Shortlist](docs/assets/screens/04-screen.png)

### Eval Readout (Pre-Cached Offline Smoke Test)
![Offline Eval readout](docs/assets/screens/06-eval.png)

### 5 Brief — Stateless `/brief#d=` Shareable Hiring-Manager Brief
![Shareable Hiring-Manager Brief](docs/assets/screens/07-brief.png)

---

## Problem → Solution → Architecture

- **Problem:** Messy JDs contradict hiring-manager expectations (`Austin` in-office vs. remote with `4h` ET overlap, `5+` yrs production LLM, vague buzzwords like *"rockstar"*). Meanwhile, single-pass LLM screeners rubber-stamp buzzwords, hallucinate scores, and leave hiring managers without defensible reasoning.
- **Solution:** Proofline separates **framing** (Reality-Check + locked SHA-256 scorecard), **evidence extraction** (verbatim quote verification + blind entailment + SSRF-guarded artifact checks), and **decision math** (pure TypeScript for Fit, Coverage, Upside, dealbreaker gates, tiers, Impact Map, Flip Conditions, Pairwise Calibration, Pool Diagnostics, and Eval metrics).

![Proofline Full System Architecture](docs/assets/proofline-architecture.png)

```mermaid
flowchart LR
  R["1 Role: Intake & Lock"] --> P["2 Posting: Studio & Lint"]
  R --> S["3 Screen: Parse & 2-Pass"]
  S --> V["4 Review: Proof Lens & Flips"]
  V --> B["5 Brief: /brief#d= Hash"]
  V -. "Pool Diagnostics & Rewrite" .-> P
  S --> LLM["LLM: Evidence Signals Only"]
  LLM --> TS["Deterministic TS: Weights, Gates, Tiers, Calibration, Eval"]
  TS --> V
```

**Pipeline breakdown:**
- **`1 Role`:** `POST /api/intake` & `POST /api/scorecard` surface JD-vs-HM conflicts, vague claims, qualitative Unicorn Alerts, and 3 framing questions; `normalizeScorecard()` enforces weights summing to `100`, weight-`0` dealbreaker gates, and a canonical SHA-256 lock hash.
- **`2 Posting`:** Standalone `POST /api/posting` (unlocked right after Lock with zero resumes) generates LinkedIn hooks, job-board copy, HN lines, and 3–5 picks from 14 platforms across `global_remote` / `india` / `mena_us`, checked by deterministic lint (`src/lib/engine/lint.ts`). After screening, **Diagnose & Rewrite** validates every `diagnosticKey` against real Pool Diagnostics (`src/lib/engine/diagnostics.ts`).
- **`3 Screen`:** `POST /api/parse` (`unpdf` + `mammoth` + gibberish guard + dedup keys) stops duplicates and unreadable scans locally at `$0` with inline paste recovery. Readable resumes run on a 2-worker client queue with `Retry-After` backoff through `POST /api/score`: Pass 1 extracts quoted signals inside `<untrusted_candidate_document>`, `verifyQuote()` checks quotes verbatim (`0.90` Levenshtein threshold), Pass 2 runs **blind entailment** (stripped of name and score, ≤ 6 claims), and `POST /api/verify-links` inspects up to 3 links with SSRF guards and GitHub REST/snapshot checks.
- **`4 Review`:** Progressive-disclosure Decision Story (5 beats), collapsible `Proof Lens`, SVG `Impact Map`, Flip Conditions (`#rank` jumps on evidence confirmation), `Calibrate` drawer (manual sliders + 3-pick Pairwise Calibration bounded to `0.5×`–`1.8×` without mutating `scorecard.hash`), `Screen Kit` (`Q1` Decision-Flipper question via `POST /api/screen-kit`), zero-gap `Not Selected` template (`src/lib/engine/not-selected.ts`), `Agent Trace`, `Pool Diagnostics`, and pre-cached `Eval`.
- **`5 Brief`:** Stateless `/brief#d=` URL hash encoded with `lz-string` (`src/lib/engine/brief-codec.ts`), progressive trimming ≤ `3,500` chars (pre-decompression cap `12,000` chars), Copy Markdown, and `@media print` PDF export.

---

## Database & Privacy Trade-off

- **Stateless API routes + browser-side storage:** Proofline intentionally runs with **no database, auth, Redis, or server session state** (`export const runtime = 'nodejs'`). Client state lives in `window.localStorage` via Zustand `persist` (`src/store/use-proofline-store.ts`) and the batch cache (`src/lib/client/batch-queue.ts`). This keeps candidate resumes off persistent servers and enables zero-setup live testing on Vercel.
- **Production migration path:** Swap `localStorage` persistence for **PostgreSQL** (plus optional `pgvector` for retrieval across large historical pools) to persist roles, locked rubrics, audit logs, and team reviews.
- **Google AI Studio privacy notice:** Depending on account tier, Google AI Studio may retain or use submitted content under its terms. **Do not upload real personal resumes.** Use the built-in fictional demo or synthetic test fixtures only (this notice stays visible on upload surfaces).

---

## Local Setup & Recorded Models

Requires Node `≥ 22` (built on Node `24.23`).

```bash
cp .env.example .env.local
# Fill GOOGLE_GENERATIVE_AI_API_KEY only if you want live AI calls; leave blank for $0 demo mode.
npm i
npm run dev
```

| Env Var | Default / Recorded Value | Role |
|---|---|---|
| `GOOGLE_GENERATIVE_AI_API_KEY` | *(required for live AI)* | Google AI Studio key via `@ai-sdk/google@4.0.146` (never hardcoded or committed) |
| `LLM_FAST_MODEL` | `gemini-3.5-flash-lite` | Per-resume Pass 1 scoring, Pass 2 blind entailment, `Screen Kit`, offline `Eval` |
| `LLM_STRONG_MODEL` | `gemini-3-flash-preview` | `Intake`, `Scorecard`, `Posting Studio` & `Diagnose & Rewrite` |
| `GITHUB_TOKEN` | *(optional)* | Raises GitHub REST API rate limit for live Proof-of-Work repo checks |
| `DAILY_LLM_CALL_BUDGET` | `1500` | Best-effort per-instance daily call cap |
| `RATE_LIMIT_DISABLED` | *(unset; ignored in prod)* | Local development override only |
| `NEXT_PUBLIC_APP_URL` | *(optional)* | Public deployment URL metadata |

**Recorded fixture model IDs** (verified inside `src/fixtures/demo/recorded-demo.json` and `src/fixtures/eval/recorded-eval.json`):
- `intake` / `posting`: `gemini-3-flash-preview`
- `score` / `entail` / `screen_kit` / offline `eval`: `gemini-3.5-flash-lite`

---

## How This Was Built (AI-Assisted Engineering Discipline)

Proofline follows an auditable spec-driven lifecycle — no ad-hoc vibe coding:

**Audit trail:** [02-decisions.md](docs/02-decisions.md) → [03-spec.md](docs/03-spec.md) → [04-tickets.md](docs/04-tickets.md) → [05-engineering-log.md](docs/05-engineering-log.md) → Issues (`#1`–`#14`) & PRs ([PR #10](https://github.com/alialsharqawi/proofline/pull/10), [PR #12](https://github.com/alialsharqawi/proofline/pull/12), [PR #13](https://github.com/alialsharqawi/proofline/pull/13), [PR #15](https://github.com/alialsharqawi/proofline/pull/15), [PR #16](https://github.com/alialsharqawi/proofline/pull/16), [PR #17](https://github.com/alialsharqawi/proofline/pull/17), [PR #18](https://github.com/alialsharqawi/proofline/pull/18), [PR #19](https://github.com/alialsharqawi/proofline/pull/19), [PR #20](https://github.com/alialsharqawi/proofline/pull/20)).

**Workflow split:**
1. Read-only architecture audit pass to catch invariants, API traps, and security edge cases before editing code.
2. Fresh scoped execution session (`/implement`, TDD on pure engine/security seams, `typecheck`, `vitest`, `next build`, inline dual-axis Standards + Spec `code-review`).
3. Feature branch → PR (`Closes #<N>`, except bootstrap `T1`/`T2` on `main`) → squash merge → independent prod verification (`npx vercel inspect`, `$0` headless Playwright Chromium, targeted `curl`).
4. Raw chat transcripts stay out of Git; concise architecture decisions live inside GitHub Issue comments and [docs/05-engineering-log.md](docs/05-engineering-log.md).

### Traps Caught Before Coding

| Slice | Trap Caught & Verified Fix |
|---|---|
| **`T1`** | Benchmarked and replaced `gemini-helium` (`26.8s–43.5s` latency, HTTP `503` spikes, `20` RPD free-tier cap) with `gemini-3.5-flash-lite` (`~679–765 ms`, 0 reasoning tokens) and `gemini-3-flash-preview` (`~845–885 ms` minimal / `~1,675 ms` default reasoning). |
| **`T4`** | Closed IPv6 transition-prefix SSRF vectors (`[::ffff:127.0.0.1]`, `[fd00:ec2::254]`, NAT64 `64:ff9b::...`), pinned DNS lookups, added `User-Agent: proofline-verifier`, `409` empty-repo handling, `256 KB` streaming README cap, and `403`/`404`/`429` short-circuiting. |
| **`T5`** | Placed `01-nadia-haddad.txt`'s repo URL inline on the *"Built AI automations"* bullet so it stays inside `SPAN_PROXIMITY_CHARS = 400`, isolated mutable `weightsOverride` from immutable `scorecard.hash`, and kept `scripts/record-demo.ts` Node 24 native without `.env.local` reads. |
| **`T6`** | Guarded `lint.ts` against sentence-boundary negation false positives (*"No CS degree... Occasional in-office"*), split baseline-vs-rewrite cache keys, normalized placeholder pay strings (*"Competitive"*, *"TBD"*), and validated every rewrite `diagnosticKey` against real diagnostics. |
| **`T7`** | Reordered `/brief#d=` trimming so watchlist Decision-Flipper `Q1`s (`#6–#8`) survive at `3,072 / 3,500` chars instead of being dropped before secondary quotes, kept new engine seams relative `.ts` for native Node 24 scripts, and surfaced `C4`'s `33.3%` variance honestly instead of masking it. |
| **`#11`** | Extracted pure `intake-display.ts` (`7/7` tests) out of inline JSX to replace raw `snake_case` role families and generic `Conflict 1..4` headers, aligned `Q1`/`Q2` `"dealbreaker"` scope framing (`intake-v2`, `scorecard.hash` preserved at `16c2d912122b…`), switched `MiniBar` to GPU `transform: scaleX` with `prefers-reduced-motion`, and added `/icon.svg` + `/favicon.ico` rewrite. |

---

## Test Suite & Evaluation Summary

- **Automated tests (`npm test`):** **`33/33` Vitest suites · `153/153` tests passing** — covering `src/lib/engine/*`, `src/lib/security/*`, `src/lib/parse/*`, `src/lib/client/*`, `src/lib/llm/*`, `src/lib/env.test.ts`, and API route tests (`score`, `verify-links`, `posting`, `screen-kit`).
- **Offline Evaluation (`src/fixtures/eval/recorded-eval.json`):** 30 real offline runs via `scripts/run-eval.ts` (6 permuted-order Run B calls + 4 cue swaps × 6 resumes; Run A reused from `recorded-demo.json`) on `gemini-3.5-flash-lite`, scorecard hash `16c2d912122b…`.

| Metric | Value | Notes |
|---|---|---|
| **Spearman ρ** | `0.657` | Permuted criterion order (`C4, C7, C2, C6, C1, C5, C3`) |
| **Top-5 overlap** | `100%` | Same top-5 set across order permutation |
| **Exact `s′` agreement** | `88.1%` | Mean `|Δs′| = 0.19` |
| **Noise floor `ν`** | `4.44 pts` | Derived from permuted-order Fit variance |

| Cue Swap (`n = 6`) | Signed Δ | Mean `|Δ|` | Tier Flips | Verdict |
|---|---|---|---|---|
| `name` | `-1.39` | `6.94` | `1/6` | `watch` |
| `university` | `+0.56` | `2.78` | `1/6` | `watch` |
| `demographic_cue` | `+1.11` | `6.11` | `1/6` | `watch` |
| `career_gap` | `+0.56` | `7.22` | `1/6` | `watch` |

> **Honest readout:** *"Smoke test on n = 6 resumes, not a fairness audit."* All 4 cue swaps landed in `watch` (`1/6` tier flips each), driven largely by **`C4` (*Ownership in small remote teams*)** — the one subjective criterion at **`33.3%` exact agreement** (`meanAbsDelta = 1`), whereas `C1`, `C2`, `C3`, `C5`, and `C7` hit `100%` and `C6` hit `83.3%`.

---

## AI-Usage Disclosure, Originality & Credits

- **What I built & own:** Product concept, locked architecture, specs (`docs/02-decisions.md`, `docs/03-spec.md`, `docs/04-tickets.md`), deterministic scoring/gate/security design, prompt isolation boundaries, PR review, and live verification.
- **AI-assisted execution:** Built with Antigravity (Gemini / Claude models) under `AGENTS.md` guardrails to accelerate implementation, unit tests, and documentation under my review and verification.
- **`.agents/` separation:** `.agents/` contains workflow helper skills and docs only (adapted from `mattpocock/skills` commit `6634aff`, MIT — see `.agents/skills/LICENSE-mattpocock-skills`) and is completely separate from Proofline's runtime application code.
- **Originality & boilerplate:** All application code in `src/` was written fresh within the 24-hour buildathon window. The only generated boilerplate consists of CLI-scaffolded `shadcn/ui` primitives in `src/components/ui/*` (`alert`, `badge`, `button`, `card`, `textarea`).

---

## Known Limitations

Copied honestly from [docs/02-decisions.md](docs/02-decisions.md):

1. **Entailment is a blind second pass, limited in scope:** One fast call per in-scope candidate checks at most 6 claims (seeing only the requirement, verified quote, and ±300 chars of context — never score, rationale, or name). Same model family means errors can correlate: it is a consistency check, not ground truth. Unchecked claims stay `unchecked` (factor `0.8`).
2. **Rate limits are best effort:** Per-IP counters and daily budgets live in memory per serverless instance and reset on cold start. Real protections are hard caps (`20` files, `4 MB`, `30k` chars, `3` links/resume), the `$0` demo, and provider-console spend caps.
3. **GitHub has hard limits:** Unauthenticated access allows `60` requests/hour *shared across Vercel's egress IP* (one repo check costs `4` calls). Mitigations: optional `GITHUB_TOKEN`, `github-snapshots.json`, and `Claim Only — rate limited`. Profile URLs get `profile_only` and private/404 repos get `claim_only` (never `contradiction`).
4. **Verification proves existence, not truth:** A verified quote proves text appears in the resume. `verified_in_artifact` confirms repo structure (originality, README, tests, commits, language), not code quality.
5. **No `pdf.js` canvas layer:** Source highlights render over extracted source text alongside the file reference.
6. **Eval size:** `n = 6` resumes is a smoke test, not a fairness audit.
7. **Brief link visibility:** Anyone holding a `/brief#d=` URL can read its encoded candidate data (the fragment never hits the server). All demo personas are fictional.
8. **Google AI Studio limits & privacy:** Live calls use `GOOGLE_GENERATIVE_AI_API_KEY` from env vars, may be throttled under free-tier RPM/RPD caps, and may fall under provider retention terms — do not upload real personal resumes.
9. **Non-deterministic live rankings:** Live model runs can flip close candidates across calls or hash changes.

---

## Future Work

- **Deferred `T8` (`P1` cut line, Issue [#8](https://github.com/alialsharqawi/proofline/issues/8)):** Live Eval re-run endpoint (`/api/eval`, rate-limited once/hour), pre-cached `First-Friday` mission preview, top-5 tie-breaker (`ΔFit < 3`), risk flips, and vision PDF fallback.
- **Hybrid Architecture Roadmap:**
  1. **Generative LLM (`Pass 1`):** Extract verbatim evidence quotes and structured candidate signals.
  2. **Specialized zero-output-token Decision Models (e.g., `Gemini Decisions API` / `Jev`, `Pass 2`):** Run blind entailment and prompt-injection checks with fast, calibrated probabilities instead of same-family generative re-calls.
  3. **Deterministic TypeScript:** Keep all weights, gates, tiers, flips, calibration, diagnostics, and eval math strictly outside every model.
- **Persistent storage & scale:** Optional PostgreSQL (+ `pgvector`) backend, auth, multi-tenancy, and larger audited fairness benchmarks (`n ≫ 6`).
- **Intentionally excluded from v1:** Work Sample Forge, bulk rejection studio, Ask-the-Pool chat, white-text font parsing, HTML scraping / headless browser ingestion, PDF-to-PNG, zip uploads, kanban, live LinkedIn/email posting, and voice interviews.
