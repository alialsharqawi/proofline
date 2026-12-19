# 04 — Tickets (vertical-slice tracer bullets)

**Sizes:** S ≈ 45 min · M ≈ 1.5 h · L ≈ 3 h. The **P0 path totals about 13.5 h with no slack.** Clock checkpoints are in EET (deadline **06:30 EET = 10:00 IST**).

Every ticket needs the **Done gate** before its commit: `npm run typecheck` (= `tsc --noEmit`) ✅, the targeted `vitest` files ✅, `npm run build` ✅, `git push` → Vercel prod deploy green.

```mermaid
flowchart LR
  T1 --> T2 --> T3
  T2 --> T6
  T3 --> T4 --> T5
  T3 --> T5
  T3 --> T6
  T5 --> T7 --> T9
  T6 --> T9
  T5 -.-> T8
  T7 -.-> T8
```

---

### T1 · Scaffold, live deploy & early risk proof — `P0` · `M` · blocks T2 · ⏱ by 15:00
- Run `git init`. Create `AGENTS.md`, `.env.example`, and `.gitignore` (ignores `.env*` except `.env.example`). First commit: `docs: add planning specs, AGENTS.md, and env example`.
- Scaffold Next 16 (TS, Tailwind, App Router, `src/`), shadcn/ui init, vitest, `typecheck` script, pinned dependencies from `docs/03-spec.md` + `@ai-sdk/google@4.0.146`.
- Write `src/lib/env.ts` (Zod env schema for `GOOGLE_GENERATIVE_AI_API_KEY`, `LLM_FAST_MODEL`, `LLM_STRONG_MODEL`, optional `GITHUB_TOKEN`, etc.).
- `src/lib/llm/models.ts`: Google AI Studio provider (`@ai-sdk/google`) → `models.fast` / `models.strong` from env vars. `GET /api/health` with `?ping=1` sends a 1-line `Output.object` ping to each tier (safely gated, clear safe error when env vars missing, never logs secrets).
- `/api/parse`: unpdf + mammoth + sanitizer + gibberish guard + dedup keys. Add the shared API envelope + rate limiter + body caps.
- `scripts/make-fixtures.ts` → the 4 files in `public/fixtures/`.
- Minimal upload page that shows the parse result and privacy notice (advising not to upload real personal resumes).
- **Done when:**
  - `vitest`: `sanitize.test.ts`, `parse-quality.test.ts` (fixture 3 → `fail`, char-split → `warn`), `dedupe.test.ts` (fixtures 1 & 4 share keys), `rate-limit.test.ts`
  - `/api/health?ping=1` → fails clearly with a safe message when key missing locally; both tiers `ok` once configured on prod, with **no secret in the response**
  - fixtures 01 (PDF) and 02 (DOCX) parse cleanly in Next.js server runtime; fixture 03 shows the paste fallback
  - `git grep -i "api_key=" -- ':!*.example'` is empty
- **Commits:** `docs: add planning specs, AGENTS.md, and env example` → `feat: scaffold proofline with llm smoke ping and guarded resume parsing`

### T2 · Intake Reality-Check → locked Scorecard — `P0` · `M` · blocked by T1 · blocks T3, T6 · ⏱ by 16:45
- `/api/intake` and `/api/scorecard` (strong model, `Output.object`). `normalizeScorecard()` + strict `ScorecardSchema`.
- Zustand store with `persist`.
- UI: JD + HM-notes textareas → Reality-Check card (conflicts, vague claims, 🦄 Unicorn Alert) → 3 framing questions → Scorecard editor (weights, dealbreaker toggle, anchors collapsed, Impact nodes) → **Lock** (computes hash). The stepper unlocks Posting and Screen.
- Fixture: Lanternfield JD + HM notes in `src/fixtures/demo/role.json`.
- **Done when:**
  - `vitest`: `scorecard-normalize.test.ts` (largest-remainder sums to 100; dealbreaker ⇒ must; weight 0 only for gates; dangling node links dropped; hash stable under key order)
  - on prod, the fixture JD produces the Unicorn Alert plus ≥ 1 JD-vs-HM conflict, and locking produces a valid scorecard
- **Commit:** `feat: add intake reality-check and anchored scorecard lock`

### T3 · Scoring engine + batch queue + ranked list — `P0` · `L` · blocked by T2 · blocks T4, T5, T6-diagnostics · ⏱ by 20:00
- `/api/score`: untrusted wrapper → pass 1 (fast) → `verifyQuote` → provisional tier → **blind entail pass 2** (≤ 6 claims) → consistency flags → regex link extraction → trace.
- `src/lib/engine/score.ts`: s′, q, Fit/Coverage/Upside, dealbreaker gates, tiers, rank key.
- Client queue: 4 in parallel, retries at 1 s/3 s, per-file states, dedup before scoring, 20-file cap.
- Plain ranked list (rank, name, tier chip, Fit/Coverage).
- Author the 17 fictional resume texts in `src/fixtures/demo/candidates/*.txt`.
- **Done when:**
  - `vitest`: `fuzzy-quote.test.ts` (exact, whitespace or curly-quote variants, ellipsis segments, < 12 chars, 0.89 vs 0.90 boundary), `score.test.ts` (Fit/Coverage math, buzzword cap, unverified → 0), `dealbreaker.test.ts` (confirmed fail caps at `not_a_fit` even at Fit 95; missing evidence → `needs_human_check`), `entailment-downgrade.test.ts` (must criterion s=3 + `weak_or_unrelated` → `needs_human_check`), `consistency.test.ts`
  - on prod, uploading fixtures 01–04 scores 2, flags 1 duplicate and fails 1 parse, with no batch abort
- **Commit:** `feat: add rubric-anchored scoring with quote verification and blind entailment pass`

### T4 · Proof-of-Work engine (links + SSRF) — `P0` · `M` · blocked by T3 · blocks T5 · ⏱ by 21:45
- `src/lib/security/ssrf.ts` (pinned `lookup`, IPv4/IPv6/mapped/NAT64/6to4 checks, redirect re-validation, 3 s, HEAD → ranged GET on 405).
- GitHub repo inspection (4 calls) and profile summary (1 call), with `GITHUB_TOKEN` fallback handling. `src/fixtures/github-snapshots.json` for demo URLs.
- `/api/verify-links` (≤ 3 per resume). Artifact verdicts feed back into `strength` / `artifact` → s′ and q.
- **Done when:**
  - `vitest`: `ssrf.test.ts` (rejects `http:`, userinfo, `localhost`, `127.0.0.1`, `10.x`, `169.254.169.254`, `[::1]`, `[::ffff:127.0.0.1]`, `[fd00:ec2::254]`, `64:ff9b::a9fe:a9fe`, a redirect to a private IP via a mocked lookup; accepts a public IP), `github-verdict.test.ts` (fork with 0 owner commits → contradiction; profile → `profile_only`, never verified; 404 → claim_only; 403 → `rate_limited`), `artifact-feedback.test.ts` (contradiction → s′ = 0 → downgrade trigger)
  - on prod, a snapshot URL returns `cache:'snapshot'` and `https://169.254.169.254` returns `blocked`
- **Commit:** `feat: add proof-of-work link verification with ssrf guard and github artifact checks`

### T5 · Decision-Story Review + Impact Map + Flip + Pairwise Calibration + one-click demo — `P0` · `L` · blocked by T3, T4 · blocks T7 · ⏱ by 00:45
- Review layout per spec §7: Role strip, Reveal, Top-3 proof lines with chips, Uncertainty beat (flip), Action beat (Shortlist / Hold / Pass), **Proof Lens**, Impact Map SVG strip.
- Drawers: Full rubric, Proof of Work, Source text highlight, plus **Calibrate** drawer with **manual weight sliders** and **Pairwise Calibration** (3 `A vs B` picks, bounded 0.5×–1.8× nudges, inconsistency/cycle notes, rank-delta animation; dealbreaker gates untouched).
- `src/lib/engine/{impact,flip,evidence,calibration}.ts`.
- `scripts/record-demo.ts` records real outputs for the 17 fixtures. **[Run sample demo]** hydrates the whole state (role, scorecard, candidates, verdicts, posting placeholder) at \$0.
- **Done when:**
  - `vitest`: `impact-map.test.ts` (evidenced / plausible / unproven thresholds; all-gate node fallback), `flip.test.ts` (fixture-like pool yields `#7 → #2 on C1`; no flip emitted when no rank gain; tie-break by weight), `top-evidence.test.ts`, `sliders.test.ts` (override renormalizes to 100 and re-ranks without any LLM call), `calibration.test.ts` (max-disagreement pair choice; clamp to 0.5×–1.8× of initial weight; sums to 100; gates untouched; cycle and inconsistency prose)
  - on prod, the demo loads in < 2 s with zero `/api/score` calls (check the Network tab); the 3 "Built AI automations" candidates show ✓ / claim-only / ✗ in the Proof Lens; the default view shows only the 5 beats + Impact strip
- **Commit:** `feat: add decision-story review with impact map, flip conditions, pairwise calibration, and sample demo`

### T6 · Posting Studio + Pool Diagnostics — `P0` · `M` · standalone part blocked by T2; diagnostics part by T3 · ⏱ by 02:15
- `/api/posting` (strong): LinkedIn hook, job board, HN line, 3–5 platforms chosen from the `PlatformId` catalog, region toggle.
- Deterministic lint (inclusive lexicon + contradictions + pay nudge).
- `src/lib/engine/diagnostics.ts` + Pool Diagnostics tab + **Diagnose & Rewrite**, which shows a changelog whose `diagnosticKey`s are validated against the real diagnostics object.
- Record the fixture posting.
- **Done when:**
  - `vitest`: `diagnostics.test.ts` (rates, top-leak argmax, excludes duplicates and parse failures), `lint.test.ts` ("rockstar", junior + 6 yrs, remote + in-office, null comp)
  - on prod, Posting works **right after Lock with zero resumes**, and Rewrite after the demo pool returns a non-empty changelog
- **Commit:** `feat: add connected posting studio with platform picks, lint, and pool diagnostics`

### T7 · Screen Kit, messages, HM Brief, Agent Trace & pre-cached Eval readout — `P0` · `M` · blocked by T5 · ⏱ by 03:30 (**feature freeze**)
- `/api/screen-kit` (fast): Q1 = **Decision-Flipper Question** bound to the flip criterion, plus the outreach draft (approved evidence only).
- Deterministic fixed-template `Not Selected` message and the `Next Step` / `Not Selected` toggle.
- `/brief#d=` page: lz-string payload, progressive trim ≤ 3,500 chars, **Copy Markdown**, **Print PDF** (`@media print`).
- Agent Trace drawer (stages, latency, tokens, estimated cost, cache, quote-verified and entailment rates). Pre-cache the screen kits for the demo's top 3.
- **Pre-cached Eval tab readout (`P0`):** `src/lib/engine/eval-metrics.ts` + recorded fixture JSON showing `Spearman ρ`, `Top-5 overlap`, and `Bias Δ` vs noise floor (with smoke-test caption; live re-run button stays in `P1`).
- **Done when:**
  - `vitest`: `brief-codec.test.ts` (round-trip; worst case trimmed to ≤ 3,500 chars; schema-valid after decode), `not-selected.test.ts` (output contains no criterion gap or weakness text; ≤ 1 verified strength), `eval-metrics.test.ts` (Spearman with ties, Top-5 overlap, Δ verdict vs noise floor)
  - on prod, a brief link opened in a private window renders the top 5 + #1 vs #2 + flips + Q1, and the Eval tab renders the pre-cached readout with zero live calls
- **Commit:** `feat: add screen kit, hiring-manager brief, agent trace, and pre-cached eval readout`

### T8 · Cut-line bundle — `P1` · `M` · blocked by T5, T7 · **only if T7 lands before 02:45**
In this order, each as its own commit; stop at any point:
1. **Live Eval re-run button** (`/api/eval`, rate-limited once per hour, wired into the existing P0 Eval tab) → `feat: add live eval re-run endpoint and trigger`
2. **First-Friday**, pre-cached for the top 3, labeled "proposed plan" → `feat: add first-friday mission preview`
3. Risk flips, tie-breaker, vision fallback → leave them for Future Work unless there's time left.

### T9 · Release: README, polish, demo video — `P0` · `S` · blocked by T6, T7 · ⏱ 03:30–05:30, submit by **05:30 EET** (1 h buffer)
- README: live link + **[Run sample demo]**, tagline, the 10-second narrative, one Mermaid architecture diagram, `.env.example` + `npm i && npm run dev`, recorded model IDs, `How This Was Built` (spec → tickets → tests), `Known Limitations` (copied honestly from 02).
- Empty, loading and error states. A copy audit for unverified stats (`grep -riE "[0-9]+ (hours|seconds)" src` reviewed).
- Record the 1–2 min video along the narrative: three identical claims → "where's the proof?" → Proof Lens → Decision Story → flip → Posting + Diagnose → Brief.
- **Done when:** the full Done gate passes; a fresh clone + `.env` runs locally; a judge-path click-through on prod (Demo → Review → Posting → Brief) shows no console errors; `git log` reads as docs → feat → test → fix; the video is uploaded and linked.
- **Commit:** `docs: add readme with architecture, build process, and known limitations`

> **If behind schedule, cut in this order:** T8 entirely → the source-text drawer (keep chips) → Proof Lens animation → Print PDF (keep Copy Markdown) → HN line. **Never cut:** the demo loader, dealbreaker semantics, quote verification, standalone Posting.

---

## Buildathon Execution Priority & Cutoff (Dec 19, 2026)
- **Hard deadline:** Sunday, Dec 20, 2026, **10:00 AM IST = 06:30 AM EET (Cairo)**. Ignore Unstop's live countdown widget bug (+3h 30m offset), `EEST` typo, and conflicting template dates (`Friday 6 PM IST`, `Saturday 20 Dec`).
- **Target code freeze:** **~03:00–03:30 AM EET** to preserve ~3h for video recording, upload, Incognito QA, and Unstop submission.
- **Priority sequence:**
  1. **`T4` (`#4`, GitHub Verifier):** Keep scope tight and clean (SSRF guard + `github-snapshots.json` + `rate_limited`/`claim_only` fallback) — avoid over-engineering.
  2. **`T5` (`#5`, `Review` + `Proof Lens` + `Flip Conditions` + 12-candidate clickable demo pool):** Required to visually satisfy the official Core Feature (*"with clear reasoning for each pick"*) without manual uploads.
  3. **`T6` (`#6`, `2 Posting` + platform recommendations):** **MANDATORY / NON-NEGOTIABLE** official Additional Feature.
  4. **`T7` (`#7`, `Brief` + `Eval`):** **Simplifiable** if nearing code freeze (keep concise `Brief` + automated test/eval summary instead of a heavy Eval UI).
  5. **`#11` (UI polish):** Already carries live-screenshot catch comments for `1 Role` and `3 Screen`.
  6. **Final Release / Docs:** Create `README.md` (5 required sections) + final `Solution Write-up` + Incognito checks + video upload + submission.
- **Quota note:** Dual Antigravity pools (`Gemini 5h` resets ~6:53 PM EET with ~75% weekly remaining; `Claude/GPT` weekly resets ~7:23 PM EET). Single-agent execution only; prefer `Medium` models for routine tasks.
