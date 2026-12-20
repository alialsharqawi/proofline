# 06 — Proofline Design System (`v1.0`)

Visual direction: **Editorial Evidence Workbench** — calm, authoritative, high-trust B2B recruiting software built like a forensic audit ledger rather than a neon AI dashboard.

Preview route: [`/design`](../src/app/design/page.tsx) (linked subtly from `/debug`; keeps `/` focused and uncluttered).

---

## 1. Visual Principles

1. **Evidence over ornament.** Open warm alabaster canvas (`#FCFBFA`), pure white document cards (`#FFFFFF`), borderless warm tonal trays (`#F5F3EE`), crisp 1px stone hairlines (`#E5E2DB`) reserved for outer frames/inputs, and deep carbon ink (`#14171A`). No purple gradients, neon glows, or decorative glassmorphism.
2. **One restrained authority accent.** Deep spruce teal (`#134E4A`) anchors primary CTAs, active stepper nodes, and selected states. Semantic color is reserved strictly for evidentiary status—never decoration.
3. **Tabular precision.** Every score, weight, latency figure, token count, and SHA-256 prefix renders in `IBM Plex Mono` with `tabular-nums` so columns line up cleanly during side-by-side reviews.
4. **Honest states.** AI fallbacks, loading progress, elapsed times, empty states, and parse errors are rendered explicitly with calibrated semantic surfaces—never hidden behind vague spinners.
5. **Progressive disclosure.** Behavioral anchors (0–3), full traces, and debug diagnostics stay collapsed until requested, keeping dense recruiting decisions scannable.

---

## 2. Layout Grid, Spacing, Radii & Elevation

| Token | Value | Usage |
|---|---|---|
| Workbench max-width | `max-w-6xl` (`1152px` base rem) | Header, footer, and 2-column `Review` workbench |
| Stage / narrative max-width | `max-w-5xl` | Landing hero, `Role`, `Posting`, `Screen` |
| Reading / print max-width | `max-w-3xl` | Hiring Manager `Brief` & `/brief` reader |
| Horizontal page gutter | `px-4 sm:px-6` | Prevents edge crowding on `390px` mobile |
| Section vertical rhythm | `gap-6`, `py-8 sm:py-10` | Clear separation between Stage 1 → 2 → 3 cards |
| Card padding | `p-5` (`[--card-spacing:--spacing(5)]`, `sm`: `4`) | Generous internal breathing room |
| Grid gutters | `gap-3` (dense lists), `gap-4`–`gap-5` (split panes) | Two-column JD / HM notes & Review layout |
| Border radius — inputs / small buttons | `8px` (`rounded-lg`) | Inputs, selects, `xs`/`sm` buttons, rank chips |
| Border radius — sub-cards / primary CTA | `12px` (`rounded-xl`) | Tonal sub-cards, alerts, `default`/`lg` buttons |
| Border radius — outer cards | `16px` (`rounded-2xl`) | Top-level document `<Card>`, Review panels, Brief cards |
| Border radius — pills | `9999px` (`rounded-full`) | Stepper pills, segmented tab trays, status badges |
| Border discipline | `1px solid #E5E2DB` (`#D2CEC4` on inputs); borderless tonal trays | Avoids triple-nested box clutter |
| Elevation (tokens in `globals.css`) | `shadow-card`, `shadow-control`, `shadow-primary-cta`, `shadow-pill-active` | Warm subtle lift on cards and spruce primary CTAs |

---

## 3. Color Tokens

### 3.1 Core Neutrals & Primary Accent

| Role | CSS Token | Hex | Usage |
|---|---|---|---|
| Canvas | `--background` | `#FCFBFA` | App background (open warm alabaster) |
| Surface (Card / Popover) | `--card` / `--popover` | `#FFFFFF` | Document cards, editors, dropdown surfaces |
| Subtle Surface | `--surface-subtle` | `#F5F3EE` | Borderless tonal trays inside white cards |
| Frame Surface | `--surface-frame` | `#F2EFE8` | Recessed showcase stage frame |
| Secondary / Muted | `--secondary` / `--muted` | `#EFECE6` / `#F1EFEA` | Recessed controls and progress tracks |
| Ink | `--foreground` | `#14171A` | Primary headings, body copy, strong labels |
| Subtle Ink | `--muted-foreground` | `#4E5660` | Helper copy, metadata, secondary labels |
| Border | `--border` | `#E5E2DB` | Hairline dividers and outer card outlines |
| Input Border | `--input` | `#D2CEC4` | Form inputs, textareas, selects |
| Primary Accent | `--primary` | `#134E4A` | Primary CTA buttons, active step pill, checked tags |
| Primary Hover | `--primary-hover` | `#0F3F3C` | Hover state for primary buttons |
| Primary Foreground | `--primary-foreground` | `#F8FAFC` | Text/icons on `--primary` |
| Accent Tint | `--accent` | `#EAF3F2` | Selected framing options, soft active highlights |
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

- **UI & Editorial Sans:** `Inter` (`400`, `500`, `600`, `700`) → `--font-inter` → Tailwind `font-sans` / `font-heading`
- **Technical Mono:** `IBM Plex Mono` (`400`, `500`, `600`, `700`) → `--font-ibm-plex-mono` → Tailwind `font-mono` (used for SHA-256 prefixes, weights, criterion IDs, verbatim quote offsets, latencies, model names)

| Role | Font | Size / Line-Height | Weight | Tracking | Example |
|---|---|---|---|---|---|
| Display Hero | Inter | `2.3rem–3.35rem` / `1.06` | `600` | `-0.038em` | Landing headline |
| Page Title (`h1`/`h2`) | Inter | `text-xl`–`text-2xl` / `1.22` | `600` | `-0.025em` | Design System / Stage heading |
| Section Card Title | Inter | `text-lg` / `1.3` | `600` | `-0.02em` | `Job Description & Hiring Manager Notes` |
| Subheading (`h3`) | Inter | `text-sm` / `1.4` | `600` | `-0.015em` | `JD vs. Reality Conflicts` |
| Body Copy | Inter | `text-sm` / `1.6` | `400` | `0` | Narrative strip, descriptions |
| Dense UI / Row Text | Inter | `text-xs` / `1.5` | `400–500` | `0` | Conflict details, form labels |
| Micro Label / Eyebrow | Inter | `text-xs` / `1.3` | `600` | `+0.06em` | Uppercase section kicker |
| Mono Data / Hash / Quote | IBM Plex Mono | `text-xs` / `1.5` | `400–500` | `0` (`tabular-nums`) | `sha256:a391cbf760e7`, `12,229 ms` |

*(Root `html` `font-size` scales responsively in `globals.css`: `16.5px` base, `18px` at `sm`, `19.5px` at `lg`.)*

### WCAG AA Contrast Verification (Measured)

All core and semantic pairs pass WCAG AA (`≥ 4.5:1` for normal text); key ratios verified programmatically:

- Ink `#14171A` on Canvas `#FCFBFA` (`17.41:1`), Surface `#FFFFFF` (`17.99:1`), Subtle `#F5F3EE` (`16.22:1`), Secondary `#EFECE6` (`15.26:1`)
- Subtle Ink `#4E5660` on Canvas `#FCFBFA` (`7.19:1`), Surface `#FFFFFF` (`7.44:1`), Subtle `#F5F3EE` (`6.71:1`), Secondary `#EFECE6` (`6.31:1`)
- Primary FG `#F8FAFC` on Primary `#134E4A` (`9.06:1`) and Hover `#0F3F3C` (`11.17:1`)
- Accent Ink `#0F3F3C` on Accent Tint `#EAF3F2` (`10.35:1`)
- Primary `#134E4A` on Surface `#FFFFFF` (`9.48:1`)
- Destructive `#B91C1C` on Surface `#FFFFFF` (`6.47:1`)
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

- **Fonts:** `Inter` (headings/body) · `IBM Plex Mono` (hashes, weights, evidence quotes, metrics)
- **Canvas Background:** `#FCFBFA` · **Slide Card:** `#FFFFFF` · **Subtle Tray:** `#F5F3EE` · **Frame:** `#F2EFE8` · **Card Border:** `#E5E2DB`
- **Primary Text:** `#14171A` · **Secondary Text:** `#4E5660`
- **Brand Accent (Spruce Teal):** `#134E4A` · **Soft Accent Wash:** `#EAF3F2`
- **Evidence / Verified:** `#047857` (ink `#065F46`, tint `#ECFDF5`)
- **Unicorn Alert / High Risk:** `#C2410C` (ink `#7C2D12`, tint `#FFF7ED`)
- **Conflict / Warning:** `#92400E` (ink `#78350F`, tint `#FFFBEB`)
- **Dealbreaker Gate:** `#B91C1C` (ink `#7F1D1D`, tint `#FEF2F2`)
- **Fallback / AI Trace:** `#334E68` (ink `#1E3A5F`, tint `#EEF2F7`)
- **Duplicate / Rejected:** `#4B5563` (ink `#374151`, tint `#F1F2F4`)
