# 06 — Proofline Design System (`v1.0`)

Visual direction: **Editorial Evidence Workbench** — calm, authoritative, high-trust B2B recruiting software built like a forensic audit ledger rather than a neon AI dashboard.

Preview route: [`/design`](../src/app/design/page.tsx) (linked subtly from `/debug`; keeps `/` focused and uncluttered).

---

## 1. Visual Principles

1. **Evidence over ornament.** Warm archival paper canvas (`#F7F6F3`), pure white document cards (`#FFFFFF`), crisp 1px stone hairlines (`#DFDCD4`), and deep carbon ink (`#16181A`). No purple gradients, neon glows, or decorative glassmorphism.
2. **One restrained authority accent.** Deep spruce teal (`#134E4A`) anchors primary CTAs, active stepper nodes, and selected states. Semantic color is reserved strictly for evidentiary status—never decoration.
3. **Tabular precision.** Every score, weight, latency figure, token count, and SHA-256 prefix renders in `IBM Plex Mono` with `tabular-nums` so columns line up cleanly during side-by-side reviews.
4. **Honest states.** AI fallbacks, loading progress, elapsed times, empty states, and parse errors are rendered explicitly with calibrated semantic surfaces—never hidden behind vague spinners.
5. **Progressive disclosure.** Behavioral anchors (0–3), full traces, and debug diagnostics stay collapsed until requested, keeping dense recruiting decisions scannable.

---

## 2. Layout Grid, Spacing, Radii & Elevation

| Token | Value | Usage |
|---|---|---|
| Workbench max-width | `max-w-6xl` (`1152px`) | Main header, workflow views, `/design`, footer |
| Reading / narrative max-width | `max-w-3xl` (`768px`) | Landing thesis block, empty states, briefs |
| Horizontal page gutter | `px-4 sm:px-6` | Prevents edge crowding on `390px` mobile |
| Section vertical rhythm | `gap-6`, `py-8 sm:py-10` | Clear separation between Stage 1 → 2 → 3 cards |
| Card padding | `p-5` / `px-5 py-4` (compact rows `p-3.5`) | Generous internal breathing room |
| Grid gutters | `gap-3` (dense lists), `gap-4` (split panes) | Two-column JD / HM notes & conflict grids |
| Border radius — controls | `6px` (`rounded-md`) | Inputs, selects, small chips, anchor boxes |
| Border radius — cards / primary | `8px` (`--radius: 0.5rem`, `rounded-lg`) | Cards, alerts, lock bar, buttons |
| Border radius — outer frames | `10px`–`12px` (`rounded-xl`) | Callout banners, locked summary bar |
| Border radius — pills | `9999px` (`rounded-full`) | Stepper pills, status badges, criterion tags |
| Border discipline | `1px solid #DFDCD4` (`#CCC8BD` on inputs) | Primary structural separator across all surfaces |
| Elevation (flat-first) | `0 1px 2px rgba(22, 24, 26, 0.04)` | Subtle lift on white cards; sticky header uses `backdrop-blur` + bottom hairline |

---

## 3. Color Tokens

### 3.1 Core Neutrals & Primary Accent

| Role | CSS Token | Hex | Usage |
|---|---|---|---|
| Canvas | `--background` | `#F7F6F3` | App background (warm stone paper) |
| Surface (Card / Popover) | `--card` / `--popover` | `#FFFFFF` | Document cards, editors, dropdown surfaces |
| Subtle Surface | `--surface-subtle` | `#FAF9F7` | Inset panels inside white cards, quote trays |
| Muted Surface | `--muted` / `--secondary` | `#EFECE6` | Narrative strips, lock bar, recessed controls |
| Ink | `--foreground` | `#16181A` | Primary headings, body copy, strong labels |
| Subtle Ink | `--muted-foreground` | `#545B63` | Helper copy, metadata, secondary labels |
| Border | `--border` | `#DFDCD4` | Hairline dividers and card outlines |
| Input Border | `--input` | `#CCC8BD` | Form inputs, textareas, selects |
| Primary Accent | `--primary` | `#134E4A` | Primary CTA buttons, active step pill, checked tags |
| Primary Hover | `--primary-hover` | `#0F3F3C` | Hover state for primary buttons |
| Primary Foreground | `--primary-foreground` | `#F8FAFC` | Text/icons on `--primary` |
| Accent Tint | `--accent` | `#EAF2F1` | Selected framing options, soft active highlights |
| Accent Ink | `--accent-foreground` | `#0F3F3C` | Text on `--accent` |
| Focus Ring | `--ring` | `#1F6E68` | Keyboard focus ring (`ring-ring/50`) |
| Destructive | `--destructive` | `#B91C1C` | Hard errors, invalid weight sum, destructive actions |

### 3.2 Semantic Status Pairs

Each state defines four coordinated tokens (`surface`, `border`, `solid`/`icon`, `ink`) exposed in Tailwind via `@theme inline` (`bg-evidence`, `border-evidence-border`, `text-evidence-ink`, etc.).

| Semantic State | Usage | Surface | Border | Solid / Icon | Ink |
|---|---|---|---|---|---|
| **Evidence / Confirmed** | Verified verbatim quotes, locked scorecard, passing gates, verified public artifacts | `#ECFDF5` | `#A7F3D0` | `#047857` | `#065F46` |
| **Unicorn Alert / High Risk** | Impossible role specs, severe scope mismatch, ungrounded high-risk claims | `#FFF7ED` | `#FDBA74` | `#C2410C` | `#7C2D12` |
| **Conflict / Warning** | JD-vs-HM contradictions, vague buzzwords, auto-renormalization notices, `warn` quality | `#FFFBEB` | `#FCD34D` | `#92400E` | `#78350F` |
| **Dealbreaker Gate** | Must-pass rubric gates (`≤ 3`), failed gates, critical parse/API errors | `#FEF2F2` | `#FECACA` | `#B91C1C` | `#7F1D1D` |
| **Fallback / AI Trace** | Transparent `strong → fast` model fallback, model IDs, latency/cache traces | `#EEF2F7` | `#C2D0E0` | `#334E68` | `#1E3A5F` |
| **Duplicate / Rejected** | Deduplicated resumes, rejected drafts, disabled/secondary metadata | `#F1F2F4` | `#D1D5DB` | `#4B5563` | `#374151` |

*(Dark-mode CSS variables mirror the warm charcoal/spruce hierarchy in `src/app/globals.css`, while `v1.0` ships light-mode editorial paper as the default surface.)*

---

## 4. Typography (`next/font/google`)

- **UI & Editorial Sans:** `IBM Plex Sans` (`400`, `500`, `600`, `700`) → `--font-ibm-plex-sans` → Tailwind `font-sans` / `font-heading`
- **Technical Mono:** `IBM Plex Mono` (`400`, `500`, `600`) → `--font-ibm-plex-mono` → Tailwind `font-mono` (used for SHA-256 prefixes, weights, criterion IDs, verbatim quote offsets, latencies, model names)

| Role | Font | Size / Line-Height | Weight | Tracking | Example |
|---|---|---|---|---|---|
| Display Hero | IBM Plex Sans | `32px–40px` / `1.12` | `600` | `-0.025em` | Landing headline |
| Page Title (`h1`/`h2`) | IBM Plex Sans | `22px–24px` / `1.22` | `600` | `-0.02em` | Design System / Stage heading |
| Section Card Title | IBM Plex Sans | `18px` / `1.3` | `600` | `-0.015em` | `2. Intake Reality-Check` |
| Subheading (`h3`) | IBM Plex Sans | `14px` / `1.4` | `600` | `-0.005em` | `JD vs. Reality Conflicts` |
| Body Copy | IBM Plex Sans | `14px` / `1.6` | `400` | `0` | Narrative strip, descriptions |
| Dense UI / Row Text | IBM Plex Sans | `13px` / `1.45` | `400–500` | `0` | Conflict details, form labels |
| Micro Label / Eyebrow | IBM Plex Sans | `11px` / `1.3` | `600` | `+0.06em` | Uppercase section kicker |
| Mono Data / Hash / Quote | IBM Plex Mono | `11px–12px` / `1.5` | `400–500` | `0` (`tabular-nums`) | `sha256:a391cbf760e7`, `12,229 ms` |

### WCAG AA Contrast Verification (Measured)

All core and semantic pairs pass WCAG AA (`≥ 4.5:1` for normal text); key ratios verified programmatically:

- Ink `#16181A` on Canvas `#F7F6F3` (`16.47:1`), Surface `#FFFFFF` (`17.80:1`), Muted `#EFECE6` (`15.10:1`)
- Subtle Ink `#545B63` on Canvas `#F7F6F3` (`6.36:1`), Surface `#FFFFFF` (`6.88:1`), Muted `#EFECE6` (`5.83:1`)
- Primary FG `#F8FAFC` on Primary `#134E4A` (`9.06:1`) and Hover `#0F3F3C` (`11.17:1`)
- Accent Ink `#0F3F3C` on Accent Tint `#EAF2F1` (`10.28:1`)
- Primary `#134E4A` on Surface `#FFFFFF` (`9.48:1`)
- Evidence Ink `#065F46` / Solid `#047857` on `#ECFDF5` (`7.29:1` / `5.21:1`)
- Unicorn Ink `#7C2D12` / Solid `#C2410C` on `#FFF7ED` (`8.83:1` / `4.88:1`)
- Conflict Ink `#78350F` / Solid `#92400E` on `#FFFBEB` (`8.75:1` / `6.84:1`)
- Gate Ink `#7F1D1D` / Solid `#B91C1C` on `#FEF2F2` (`9.16:1` / `5.91:1`); `#B91C1C` on `destructive/10` (`5.45:1`)
- Trace Ink `#1E3A5F` / Solid `#334E68` on `#EEF2F7` (`10.23:1` / `7.69:1`)
- Duplicate Ink `#374151` / Solid `#4B5563` on `#F1F2F4` (`9.20:1` / `6.75:1`)

---

## 5. Motion, Loading & Feedback Rules

- **Transitions:** `150ms cubic-bezier(0.2, 0, 0, 1)` on color, border, and background states only—no bouncy springs or layout-shifting transforms.
- **Skeletons match real layout:** Pending cards render structural rectangles matching exact card heights/columns using a calm opacity shimmer (`animate-pulse` on `#EFECE6` / `#E5E1D8`).
- **Honest elapsed-time indicators:** Multi-second AI operations (`Intake`, `Scorecard`, `Batch Screen`) show an explicit inline status + elapsed seconds counter (`Running Reality-Check… 12s`) and surface the real `latencyMs`, `cache` status, and any `fallbackReason` afterward via `TraceBadge`.
- **Reduced motion:** Respect `prefers-reduced-motion: reduce` (disable shimmer/spin motion while keeping static progress text clear).

---

## 6. Presentation Reuse (Canva — `T9`)

Copy-paste constants so final demo slides match Proofline's live UI 1:1:

- **Fonts:** `IBM Plex Sans` (headings/body) · `IBM Plex Mono` (hashes, weights, evidence quotes, metrics)
- **Canvas Background:** `#F7F6F3` · **Slide Card:** `#FFFFFF` · **Card Border:** `#DFDCD4` · **Muted Tray:** `#EFECE6`
- **Primary Text:** `#16181A` · **Secondary Text:** `#545B63`
- **Brand Accent (Spruce Teal):** `#134E4A` · **Soft Accent Wash:** `#EAF2F1`
- **Evidence / Verified:** `#047857` (ink `#065F46`, tint `#ECFDF5`)
- **Unicorn Alert / High Risk:** `#C2410C` (ink `#7C2D12`, tint `#FFF7ED`)
- **Conflict / Warning:** `#92400E` (ink `#78350F`, tint `#FFFBEB`)
- **Dealbreaker Gate:** `#B91C1C` (ink `#7F1D1D`, tint `#FEF2F2`)
- **Fallback / AI Trace:** `#334E68` (ink `#1E3A5F`, tint `#EEF2F7`)
- **Duplicate / Rejected:** `#4B5563` (ink `#374151`, tint `#F1F2F4`)
