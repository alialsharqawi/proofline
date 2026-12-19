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

### Dec 19, 2026 — Official Rules, Unstop Form Audit & Live State Sync
- **Challenge:** Needed a single committed snapshot of official buildathon rules, Unstop form conflicts, remaining ticket priorities, and pitch notes before `T4`–`T7` and final submission.
- **Live state:** Prod URL `https://proofline-blush.vercel.app`; public repo `https://github.com/alialsharqawi/proofline`. `T1` (`gemini-3-flash-preview` strong tier), `T2` (`sha256: fcfbf0d0afc5` live lock example), and `T3` (`gemini-3.5-flash-lite`, `pass 1+2`, zero-cost dup/scan handling; `16/16` Vitest suites / `70/70` tests, merged via PR `#12` / `51f8eb5`) are live. `README.md` is still pending final release.
- **Rules & form audit:** Recorded the Unstop video-length conflict (`1–2 min` in WhatsApp + Timeline vs. `3–5 min` in the submission form remark), confirmed Round 2 is `Demo & Technical Discussion`, elevated `T6` (`2 Posting`) to mandatory `P0`, documented the stateless + browser-side storage trade-off (`localStorage` in current code, PostgreSQL migration path), and locked AI-tool disclosure + `.agents/` separation.
- **Branch / PR:** `docs/buildathon-handoff-sync`

### `T4` · SSRF-guarded Proof-of-Work verifier, GitHub short-circuit & snapshot fixtures
- **Challenge:** Needed verifiable artifact checks (GitHub repos/profiles + general portfolio URLs) without exposing server-side SSRF/DNS-rebinding vectors, hitting GitHub API rate limits on demo URLs, or tainting unrelated scoring criteria on contradictions.
- **Root Cause:** Candidate URLs can point to private/metadata IPs (incl. IPv4-mapped or transition IPv6 like NAT64/6to4), redirect to internal hosts, or trigger missing `User-Agent` `403`s, `409` empty-commit errors, or oversized `/readme` bodies on GitHub's REST API.
- **Fix & Metric:** Built headless `T4`: `LinkVerdictSchema` + `VerifyLinksRequestSchema` (`src/lib/schemas.ts`), `isPublicIp`/`checkWebUrl` (`src/lib/security/ssrf.ts` using `ipaddr.js@2.5.0`, rejecting IPv6 transition prefixes outright, pinned `dns.lookup` handling both `opts.all` and single callbacks, literal-IP validation before `https.request`, SNI guard, single shared 3s deadline across redirects and `HEAD`→ranged `GET`), `inspectGitHubLink` (`src/lib/security/github.ts` with `User-Agent: proofline-verifier`, `403`/`404`/`429` short-circuit, `409` empty repo handling, top-level author/committer login match, HTTP-200 README check, 256 KB streaming cap), `src/fixtures/github-snapshots.json` covering all 5 demo URLs, `applyLinkVerdicts` (`src/lib/engine/artifacts.ts`, criterion-scoped precedence `contradiction > verified_in_artifact > claim_only`), and `POST /api/verify-links` (returns `ok: true` with `verdict: 'blocked'` per SSRF target). Verified `20/20` Vitest suites (`92/92` tests), `typecheck`, and `next build` cleanly.
- **Branch / PR:** `feat/t4-proof-of-work` / PR [#16](https://github.com/alialsharqawi/proofline/pull/16) (`Closes #4`, squash-merged in `cd94721`)

### `T5` · Decision-Story Review, bounded Pairwise Calibration & `$0` 12-candidate demo
- **Challenge:** Needed progressive-disclosure Review (`Proof Lens`, 5 Beats, Impact Map, closed-by-default drawers), real-time weight sliders/pairwise calibration without mutating locked `scorecard.hash`, and a `$0` one-click 12-candidate demo with deterministic `verified_in_artifact` / `claim_only` / `contradiction` proof chips.
- **Root Cause:** Without `weightsOverride` separated from `scorecard.criteria`, sliders or pairwise picks would alter `scorecard.hash` and invalidate `scoredAgainstHash`; `01-nadia-haddad.txt` also needed its repo URL inline on the `"Built AI automations"` bullet within `SPAN_PROXIMITY_CHARS = 400`, and `screen-batch-view.tsx` had not yet wired `POST /api/verify-links` into live scoring.
- **Fix & Metric:** Built pure TDD modules `impact.ts`, `flip.ts`, `evidence.ts`, and `calibration.ts` (`25/25` Vitest files, `107/107` tests); bumped Zustand `persist` to `v3` (`linkVerdicts`, `decision`, `weightsOverride`, `calibrationPicks`, `proofLensCollapsed`, `loadSampleDemo`); wired non-fatal `POST /api/verify-links` + `applyLinkVerdicts()` in `screen-batch-view.tsx`; recorded `src/fixtures/demo/recorded-demo.json` (12 candidates, `130.8 KB`, `cache: 'fixture'`, 0 secret hits) via native Node 24 `scripts/record-demo.ts` verifying `01` Nadia `verified_in_artifact`, `06` Jordan `claim_only`, and `04` Marcus `contradiction` on `C1`; built `src/components/review/*`. Local headless Playwright caught and fixed a `63px` mobile `390×844` overflow inside the `Proof of Work` drawer, literal backticks in drawer subtitles, and narrow Beat 2 mobile wrapping; re-run passed in `153ms` with `0` LLM calls, `0` console/page errors, and `0px` overflow across desktop and mobile.
- **Branch / PR:** `feat/t5-decision-review` / PR [#17](https://github.com/alialsharqawi/proofline/pull/17) (`Closes #5`, squash-merged in `4e6de8e`)

### `T6` · Posting Studio, Pool Diagnostics, lint & `$0` Diagnose & Rewrite loop
- **Challenge:** Proofline's mandatory official Additional Feature needed ready-to-publish postings derived from the locked rubric (never echoing resolved raw-JD conflicts like Austin in-office, CS degree, `"rockstar"`, or `5+` yrs LLM), zero false-positive linting, deterministic Pool Diagnostics over the active scored pool, and validated Diagnose & Rewrite changelogs with zero RPD spend in the sample demo.
- **Root Cause:** Naive substring linters suppress contradictions across sentence boundaries (`"No CS degree... Occasional in-office"`), naive cache keys collide baseline vs. rewrite requests, and LLMs can emit hallucinated `diagnosticKey` values or placeholder salaries (`"Competitive"`, `"TBD"`).
- **Fix & Metric:** Built pure TDD modules `diagnostics.ts` (`N=10`, `signalRatio=0.6`, `topLeak=gapRate_C4` at `0.6`, `weightsOverride` recomputation via `evaluateCandidate()`, `yearsExperience: null` tracked as unknown), `lint.ts` (word-bounded inclusive lexicon, `mentor junior` guard, sentence-boundary clause negation guard, pay-transparency info nudge, separate `scrubbedConflicts`), and `posting.ts` (`PLATFORM_CATALOG` for all 14 `PlatformId`s, compensation placeholder normalization, safe criterion-ID alias resolution dropping invalid keys), plus isolated `POST /api/posting` (`8 req / 10 min`, 1 retry on empty rewrite changelog → `502 schema_invalid`). Recorded 4 live `gemini-3-flash-preview` fixture postings (`152.8 KB`, `cache: 'fixture'`, 0 leaked conflicts, 4 validated changelog keys: `gapRate_C4`, `gapRate_C1`, `seniorityMismatchRate`, `unknownRate_C7`); wired Zustand `v4` (`isUnmodifiedDemoPool`-gated `$0` fixture serving) and editorial UI (`PostingStudio` + Review's closed-by-default `Pool Diagnostics` tab). Verified `28/28` Vitest suites (`128/128` tests) and mocked headless Playwright (`0` console/page/request errors, `0` `/api/posting` demo calls, `0px` overflow on `1440×900` & `390×844`).
- **Branch / PR:** `feat/t6-posting-studio` / PR [#18](https://github.com/alialsharqawi/proofline/pull/18) (`Closes #6`, squash-merged in `962c785`)

### `T7` · Screen Kit, zero-gap Not Selected, `/brief#d=` HM Brief, Agent Trace & offline Eval readout
- **Challenge:** Needed criterion-bound Decision-Flipper Screen Kits, a guaranteed zero-gap `Not Selected` template, a stateless shareable `/brief#d=` URL hash payload within `<= 3,500` chars (where the unmodified demo's flips live on `#6–#8` rather than `#1–#5`), an honest Agent Trace drawer, and real pre-cached Eval metrics without inflating Vercel runtime or spending live demo RPD.
- **Root Cause:** First-pass brief trimming dropped `watchlist[].q1` before reducing `top[].evidence` from 2 quotes to 1 (losing the pool's Decision-Flipper `Q1`s on `#6–#8` even at `2,614 / 3,500` chars), and existing `src/lib/engine/*` `@/` imports block native Node 24 recording/eval scripts unless new engine seams use relative `.ts` imports.
- **Fix & Metric:** Built pure Node 24-compatible TDD modules `not-selected.ts` (type-enforced zero-gap boundary + ALL-CAPS/honorific greeting normalization), `brief-codec.ts` (`lz-string` + PII redaction + `12,000`-char pre-decompression guard + `watchlist` support, reordered trim to preserve watchlist `Q1`s at `3,072 / 3,500` chars), `eval-metrics.ts` (tie-averaged Spearman `ρ`, noise floor `ν`, `pass`/`watch`/`fail` verdict rules, honest Agent Trace cost labels), and `screen-kit.ts` + `POST /api/screen-kit` (`15 req / 10 min`, server-side evidence filtering, deterministic `Q1` binding, hash+flip-keyed caching). Recorded 8 real `gemini-3.5-flash-lite` Screen Kits (`recorded-demo.json`, `166.7 KB`) and 30 real offline eval runs (`scripts/run-eval.ts` → `recorded-eval.json`: `ρ = 0.657`, `Top-5 = 100%`, `exact s' = 88.1%`, `ν = 4.44 pts`, all 4 cue swaps `watch` with `1/6` tier flips driven by `C4` variance `33.3%` exact agreement — honestly surfaced instead of masked). Verified `32/32` Vitest suites (`145/145` tests), `typecheck`, `next build`, and isolated headless Playwright (`0` console/page/request errors, `0` live demo calls, empty `localStorage` on `/brief#d=`, `0px` overflow at `1440×900` & `390×844`).
- **Branch / PR:** `feat/t7-screen-kit-brief-eval` / PR [#19](https://github.com/alialsharqawi/proofline/pull/19) (`Closes #7`, squash-merged in `78b3d45`)

### Post-T7 · Issue #11 UI polish, deterministic intake display & subtle GPU motion
- **Challenge:** Live `1 Role` and `3 Screen` screenshots plus PR `#10` sign-off surfaced raw `snake_case` role families (`software_engineering`), generic `Conflict 1..4` headers, dropped non-conflicting HM constraints/dealbreakers, `ms`-heavy workflow pills, `"dealbreaker"` vs. `"primary weighting priority"` framing drift (`Q1`/`Q2`), hidden lower-weight/gate criteria on `Locked Scorecard`, inconsistent `Privacy Notice` casing, a Landing `"hire."` orphan, a wrapped `1.6 lh` row in `/design`, missing `/favicon.ico`, and abrupt state reveals without skeleton loaders or reduced-motion guards.
- **Root Cause:** Presentation formatting lived inline inside JSX (`role-intake-flow.tsx` even duplicated `TraceBadge`), `intake-v1` lacked contiguous-tenure and `"dealbreaker"`-scope rules, `MiniBar` transitioned layout `width` instead of GPU `transform`, and `src/app/icon.svg` + `/favicon.ico` rewrite did not exist.
- **Fix & Metric:** Added pure TDD seam `src/lib/engine/intake-display.ts` (`7/7` tests: `formatRoleFamilyLabel`, `deriveConflictTopic`, `extractConfirmedConstraints`, `formatWorkflowTracePill`), bumped `INTAKE_PROMPT_VERSION = 'intake-v2'` and aligned `recorded-demo.json` `Q1`/`Q2` (`scorecard.hash` unchanged at `16c2d912122b…`), added `src/app/icon.svg` + `/favicon.ico` rewrite (both `200 image/svg+xml`), GPU-only `.pl-stage-enter` + `scaleX` `MiniBar` + `prefers-reduced-motion: reduce`, warm-stone skeletons (`intake-skeleton`, `scorecard-skeleton`, `screen-kit-loading`), `+4 more (incl. 1 gate)` banner, unified casing/fixture labels, Landing two-line headline with footer anchor, and widened `/design` `TYPE_SCALE` column (`280px`, `1.6 lh` verified single-line). Verified `33/33` Vitest suites (`152/152` tests), `typecheck`, `next build`, and isolated headless Playwright (`0` console/page/request/`>=400` errors, `0px` overflow on `1440×900` & `390×844`, `animationName === 'none'` under reduced motion).
- **Branch / PR:** `feat/ui-polish-motion` / PR [#20](https://github.com/alialsharqawi/proofline/pull/20) (`Closes #11`, squash-merged in `de10d17`)

### `T9` · Release: `README.md`, copy audit, `#14` write-up prep & final prod QA
- **Challenge:** Needed a concise, judge-ready `README.md` covering every `#9` / `#14` / comment `#7871492285` requirement without fabricated metrics or unverified marketing stats, a ready-to-paste Unstop `Solution Write-up` on `#14`, and final end-to-end production QA while leaving the YouTube URL placeholder and `#14` open until video recording.
- **Root Cause:** No `README.md` existed on `main`, Issue `#11` still showed `PR pending` in the audit trail, and release claims needed strict cross-checking against `recorded-demo.json`, `recorded-eval.json`, `src/`, and `gh api` PR records.
- **Fix & Metric:** Audited `src/` for unverified `"X hours/seconds"` stats (zero marketing hits; only fictional resume text, `4h`/`5h` ET policy, `10`-min outreach text, rate-limit policy strings, and unit-test mocks), wrote `README.md` with Mermaid architecture diagram, 30s judge quick-start, database/privacy trade-off, recorded models (`gemini-3.5-flash-lite`, `gemini-3-flash-preview`), 6 verified `Traps Caught Before Coding`, `33/33` suites / `152/152` tests, honest `recorded-eval.json` readout (`n=6`, `ρ=0.657`, `Top-5=100%`, `exact s'=88.1%`, `ν=4.44 pts`, `C4` `33.3%`), AI-usage disclosure, `Known Limitations`, and Hybrid `Future Work` roadmap; backfilled `#11` → `PR #20` / `de10d17`. Verified `npm run typecheck`, `npm test`, `npm run build`, and zero secret hits.
- **Branch / PR:** `docs/t9-release-readme` (`Closes #9` only — PR/SHA pending pre-commit; `#14` kept open for video URL & Unstop submit)

---

## 3. Ticket Audit Trail (`T1`–`T9`)

| Ticket | Issue # | Branch / PR | Commit | Key Verification / Metric |
|---|---|---|---|---|
| `T1` Scaffold, live deploy & risk proof | [#1](https://github.com/alialsharqawi/proofline/issues/1) (Closed) | `main` (bootstrap) | `d962124`, `dad5692`, `54b5d8e`, `c33c1d3` | `GET /api/health` green on Vercel (`keyConfigured: true`); 4/4 parser fixtures passed (`unpdf`, `mammoth`, scanned paste fallback, dedup); `fast` ping `~0.56s`. |
| `T2` Intake Reality-Check → locked Scorecard | [#2](https://github.com/alialsharqawi/proofline/issues/2) (Closed) | `main` (bootstrap) | `fe148b9` | `8/8` test files (`40/40` tests); prod `dpl_6r9CKGcMWDcBr2jjY2YA6iGMA9dX` (`Ready`); live `intake` `12,229 ms` (Unicorn Alert + 4 conflicts) & `scorecard` `17,238 ms` (7 criteria, sum 100); hash `a391cbf760e73d91…`; `0` console/request errors. |
| `T3` Scoring engine + batch queue + ranked list | [#3](https://github.com/alialsharqawi/proofline/issues/3) (Closed) | `feat/t3-scoring-engine` / PR [#12](https://github.com/alialsharqawi/proofline/pull/12) | `51f8eb5` | `16/16` test files (`70/70` tests); 2-pass `/api/score` + blind entailment + `verifyQuote` (`0.90` Levenshtein); 12 synthetic personas; Playwright batch (`01–04` + `429` retry + scanned paste recovery, `0` errors, `0px` overflow). |
| `T4` Proof-of-Work engine (links + SSRF) | [#4](https://github.com/alialsharqawi/proofline/issues/4) (Closed) | `feat/t4-proof-of-work` / PR [#16](https://github.com/alialsharqawi/proofline/pull/16) | `cd94721` | `20/20` test files (`92/92` tests); SSRF guard + GitHub short-circuit verifier + 5 snapshot URLs + `applyLinkVerdicts` + `POST /api/verify-links` (`typecheck` & `build` green). |
| `T5` Decision-Story Review + Impact Map + Flip + Calibration + demo | [#5](https://github.com/alialsharqawi/proofline/issues/5) (Closed) | `feat/t5-decision-review` / PR [#17](https://github.com/alialsharqawi/proofline/pull/17) | `4e6de8e` | `25/25` test files (`107/107` tests); 12-candidate `$0` demo (`130.8 KB`, `cache: 'fixture'`, Proof Lens ✓ / claim only / ✗ verified); Playwright `153ms` hydration, `0` LLM calls, `0` errors, `0px` overflow (`1440×900` & `390×844`). |
| `T6` Posting Studio + Pool Diagnostics | [#6](https://github.com/alialsharqawi/proofline/issues/6) (Closed) | `feat/t6-posting-studio` / PR [#18](https://github.com/alialsharqawi/proofline/pull/18) | `962c785` | `28/28` test files (`128/128` tests); 4 recorded postings (`152.8 KB`, `cache: 'fixture'`, 0 leaked conflicts, 4 validated rewrite keys); mocked Playwright `0` demo API calls, `0` errors, `0px` overflow (`1440×900` & `390×844`). |
| `T7` Screen Kit + HM Brief + Trace + pre-cached Eval | [#7](https://github.com/alialsharqawi/proofline/issues/7) (Closed) | `feat/t7-screen-kit-brief-eval` / PR [#19](https://github.com/alialsharqawi/proofline/pull/19) | `78b3d45` | `32/32` test files (`145/145` tests); 8 recorded Screen Kits (`166.7 KB`) + 30-run offline Eval (`ρ=0.657`, `Top-5=100%`, `ν=4.44`, 4× `watch`); `/brief#d=` `3,072/3,500` chars in clean context; Playwright `0` demo LLM calls, `0` errors, `0px` overflow (`1440×900` & `390×844`). |
| `Post-T7` UI polish & subtle motion pass | [#11](https://github.com/alialsharqawi/proofline/issues/11) (Closed) | `feat/ui-polish-motion` / PR [#20](https://github.com/alialsharqawi/proofline/pull/20) | `de10d17` | `33/33` test files (`152/152` tests); `scorecard.hash` unchanged; `/favicon.ico` + `/icon.svg` `200 image/svg+xml`; Playwright `0` errors, `0px` overflow (`1440×900` & `390×844`), `prefers-reduced-motion` verified. |
| `T8` Cut-line bundle (Live Eval re-run, First-Friday) | [#8](https://github.com/alialsharqawi/proofline/issues/8) | Deferred (`P1` cut line) | N/A | Deliberately deferred to protect Google AI Studio free-tier RPM/RPD & Vercel 60s reliability; Eval readout ships in `T7` via reproducible offline `scripts/run-eval.ts` (`$0` prod tab). |
| `T9` Release: README, polish, demo video | [#9](https://github.com/alialsharqawi/proofline/issues/9) | `docs/t9-release-readme` (PR pending) | Pending | `README.md` + copy audit + `#14` write-up draft + prod judge-path Playwright QA; YouTube link placeholder pending recording. |

---

## 4. Demo Video Cheat Sheet / Core Pitch

**Verified URLs to open before recording:**
- Live app: https://proofline-blush.vercel.app
- GitHub repo: https://github.com/alialsharqawi/proofline
- GitHub Issues board: https://github.com/alialsharqawi/proofline/issues
- Engineering Log (this file): https://github.com/alialsharqawi/proofline/blob/main/docs/05-engineering-log.md

### Core Contrast Line
Most resume tools take a PDF and spit out a magic `Match 84%` with a two-line summary. Proofline enforces one rule: **the LLM only extracts evidence; deterministic TypeScript handles scoring, gates, and ranking.**

### 6 Differentiators
1. **`Intake Reality-Check` (`T1`):** Fixes JD vs. hiring-manager Slack contradictions (`5+` yrs LLM, Austin vs. remote with 4h ET overlap, dropped CS degree, vague buzzwords like *"rockstar"*) before the first resume arrives.
2. **`SHA-256` & Deterministic Math (`T2`):** Explicit dealbreakers become weight-0 pure gates; weights sum to 100 in code; canonical SHA-256 lock before screening begins.
3. **`$0` Production Guards & `pass 1+2` Blind Entailment (`T3`):** Duplicate PDFs and unreadable scans stop locally at zero AI cost (with inline paste recovery); readable resumes run on 2 parallel workers; Pass 1 verifies verbatim quotes in code; Pass 2 runs blind entailment (quote vs. claim, stripped of name and score).
4. **SSRF-Guarded GitHub Verifier (`T4`):** Separates shipped work from empty forks / profile-only links with graceful `github-snapshots.json` / `rate_limited` (`claim_only`) fallback; wired into live screening and the `$0` Review demo (`T5`).
5. **`2 Posting` from Cleaned Rubric (`T6` — mandatory):** Generates a ready-to-publish job posting free of resolved JD conflicts, recommends best regional platforms with reasoning, lints deterministically, and rewrites from real Pool Diagnostics with validated changelog keys.
6. **Engineering Maturity (`Specs · PRs · Log · Tests · Eval`):** Built through written specs, PRs, live engineering log, Vitest suite, and offline eval harness (`T7`) — signals strong engineering habits for the `AI-First Software Engineer` hiring track and Round 2 walkthrough.

### 3 Judge / Round-2 Q&As
1. **Why not let the LLM do scoring & ranking end to end?** Reproducibility, auditability, and separation of strengths: LLM extracts structured evidence signals only; deterministic TypeScript computes weights, gates, and rank keys.
2. **What happens on corrupt PDFs or GitHub rate limits during a live demo?** Local `$0` duplicate stop, inline paste recovery for unreadable scans, and `github-snapshots.json` / `rate_limited` (`claim_only`) fallback for GitHub links.
3. **How do you prevent flattery from buzzwords like *"rockstar"*?** Upfront rewrite into testable criteria during Intake, verbatim quote verification in code (`verifyQuote`), and a blind entailment second pass stripped of candidate name and score.

### Video Target & Clarifications
- **Resolved WhatsApp clarification (Issue `#14`, Dec 19, 17:23–17:24 EET):** **`1–5 min` videos are all accepted** (*"Keep it crisp: introduce yourself, explain your approach, and show your app working"*).
- **Camera & format:** Camera is **optional** (skipping camera does not lose points as long as the approach is explained clearly). Simple screen recording with voice is sufficient; no editing required. Upload as YouTube Unlisted (`anyone with link`).
- **Deadline assumption:** Organizer deadline reply still pending as of 17:25 EET — keep assuming **Sun Dec 20, `10:00 AM IST` / `06:30 AM EET`** until confirmed otherwise.
- **Ranking disclaimer:** Do NOT promise a fixed `#1` candidate order (`Devon` vs. `Nadia` variance across live runs due to scorecard hash changes and/or `gemini-3.5-flash-lite` variance).
