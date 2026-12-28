# Carefolio Visual Design System (`docs/DESIGN.md`)

> **Sources reconciled:**
> - **Visual source of truth:** Google Stitch project `Digital Health SaaS Landing Page` (`projects/6590010655225942960`), asset `Clearscript - Design System` (`assets/canvas_node_node_2579158665173254839`), and the 3 exported HTML screens.
> - **Authoritative product, safety & constraint spec:** [master-prompt.md](file:///c:/Users/RBSK/Desktop/health%20care%20app/docs/master-prompt.md).
>
> Where the Stitch files conflict with `master-prompt.md`, **security, functionality, accessibility, and constraint rules from `master-prompt.md` take precedence**. All discrepancies are called out explicitly below.

---

## 1. Visual Direction & Principles

- **Tone:** Calm, precise, trustworthy clinic portal — not a marketing site or AI dashboard.
- **Hierarchy:** Short declarative headlines (sentence case), generous whitespace, crisp `1px` hairline borders (`#DDE6E1`), and layered neutral surfaces (`#F8FAF9` ground under `#FFFFFF` working panes).
- **Color meaning:** Deep teal (`#176957`) is reserved for primary actions and active/verified state indicators. Amber (`#FFEDE3` / `#904D00`) marks items needing human review or potential interactions. Red (added extension token — missing from Stitch) is reserved strictly for failures, high-severity warnings, and permission/validation errors. **Never rely on color alone** — always pair status with an icon and explicit text label.
- **Numbers & clinical metadata:** Always apply `tabular-nums` to times (`08:00 AM`), dates (`18 Sep 2026`), dosages/strengths (`500 mg`), counts, and durations (`7 days`).
- **Voice:** Plain-spoken, factual, zero hype. Never imply diagnostic authority, guaranteed OCR accuracy, or that "no match" means a medication combination is safe.

---

## 2. Color Tokens

### 2.1 Extracted from Stitch (`Clearscript - Design System`)

| Token | Hex | Usage |
|---|---|---|
| `primary` | `#176957` | Primary buttons (`Scan prescription`, `Approve`), active indicators, key links |
| `on-primary` | `#FFFFFF` | Text & icons on `primary` |
| `primary-hover` | `#005141` | Hover/pressed state on primary controls |
| `accent-mint` | `#E8F4EF` | Active nav item background, verified/confirmed badge fill, subtle highlight |
| `on-accent-mint` | `#142823` | Text & icons on `accent-mint` |
| `surface` | `#F8FAF9` | Main application canvas (warm off-white) |
| `on-surface` | `#142823` | Primary headings & clinical data (deep ink green) |
| `surface-card` | `#FFFFFF` | Content panels, tables, form panes, modals |
| `on-surface-card` | `#142823` | Primary text inside cards/tables |
| `surface-muted` | `#F1F5F3` | Table headers, secondary panel headers, hover backgrounds |
| `on-surface-muted` | `#52645E` | Secondary metadata, timestamps, captions, helper text |
| `outline` | `#DDE6E1` | Standard `1px` hairline borders and row dividers |
| `outline-strong` | `#BDC9C4` | Hover borders, dashed dropzones, secondary timeline dots |
| `warning` | `#904D00` | Warning icons, uppercase caution labels, active caution borders |
| `on-warning` | `#FFFFFF` | Text on solid `warning` |
| `warning-container` | `#FFEDE3` | Amber tint fill for `Needs review` cells, alerts, uncertain scan highlights |
| `on-warning-container` | `#4D2600` | High-contrast body/label text inside `warning-container` |
| `warning-outline` | `#FFB77D` | Border around caution badges, uncertain fields, and alert panels |

### 2.2 Required Extension Tokens (Missing in Stitch, Required by `master-prompt.md`)

Stitch defines **no error/danger token** and no neutral-info badge. Add these restrained clinic-appropriate tokens (WCAG 2.2 AA contrast verified during implementation):

| Token | Suggested Hex | Usage |
|---|---|---|
| `danger` | `#9F2323` | Failed OCR icon, validation errors, destructive cancel actions, 403 error accent |
| `danger-container` | `#FDECEC` | Failed job banner, permission-denied notice, concurrent booking conflict alert |
| `on-danger-container` | `#5C1212` | High-contrast text on `danger-container` |
| `danger-outline` | `#F2B4B4` | Border for error alerts and invalid inputs |
| `status-neutral-bg` | `#F1F5F3` | `Patient-reported`, `Scheduled`, `No match in dataset`, `Unable to check` badges |
| `status-neutral-fg` | `#394A45` | Text on neutral status badges |

> **Discrepancy — Ink Hue:** Stitch uses deep **ink green** (`#142823`) and slate green (`#52645E`); `master-prompt.md` mentions *"ink-blue text"*. Keeping Stitch's `#142823` palette keeps complete cohesion with the deep teal (`#176957`) and mint (`#E8F4EF`), or it can be shifted slightly toward ink-blue-slate (`#14222B`) if requested. **Open decision #1.**

---

## 3. Typography

### 3.1 Extracted from Stitch

| Role | Stitch Font | Size / Line Height / Tracking | Weight |
|---|---|---|---|
| `display-lg` | `Geist` | `60px / 66px / -1.5px` (landing only) | `700` |
| `display-lg-mobile` | `Geist` | `36px / 42px / -0.9px` (landing only) | `700` |
| `headline-lg` | `Geist` | `40px / 46px / -0.8px` (landing only) | `600` |
| `headline-lg-mobile` | `Geist` | `28px / 34px / -0.5px` | `600` |
| `headline-md` | `Geist` | `28px / 34px / -0.5px` | `600` |
| `headline-sm` | `Geist` | `20px / 28px / -0.3px` | `600` |
| `title-lg` | `Inter` | `18px / 26px / -0.2px` | `600` |
| `title-md` | `Inter` | `15px / 22px / -0.1px` | `600` |
| `title-sm` | `Inter` | `13px / 18px / 0px` | `600` |
| `body-lg` | `Inter` | `18px / 28px / 0px` | `400` |
| `body-md` | `Inter` | `16px / 26px / 0px` | `400` |
| `body-sm` | `Inter` | `14px / 20px / 0px` | `400` |
| `label-lg` | `Inter` | `14px / 20px / 0px` | `500` |
| `label-md` | `Inter` | `13px / 18px / 0.1px` | `500` |
| `label-sm` | `Inter` | `12px / 16px / 0.6px` | `600` |

> **Discrepancy — One Typeface Rule:** Stitch pairs `Geist` (headings) + `Inter` (UI/body) and loads `Material Symbols Outlined` via Google Fonts CDN. `master-prompt.md` specifies *"One readable typeface"*.
> - **Recommendation:** Standardize on **`Inter`** via `next/font/google` (self-hosted at build time, zero runtime external font requests to third-party CDNs) for all roles — headings, body, tables, and labels — using `font-semibold` (`600`) and tight tracking (`-0.02em`) on titles. Replace Material Symbols CDN with local/bundled `lucide-react` icons or self-hosted SVGs so no runtime requests leak user presence or break offline. **Open decision #2.**

---

## 4. Layout, Spacing & Grid

```yaml
spacing:
  xs: 4px      # icon-to-label gap, tight stacked metadata
  sm: 8px      # compact vertical gap, badge padding, nav item gap
  md: 16px     # default card padding, form row gap, mobile page gutter
  lg: 24px     # desktop content padding, 12-col gutter (gap-6), section spacing
  xl: 32px     # major block gap
  2xl: 48px    # empty-state padding
  section-y: 88px  # landing page only (not used in portal views)
  page-x: 24px
```

- **App Shell (Desktop ≥ `1024px`):**
  - Left fixed sidebar: `w-60` (`240px`), `border-r border-outline`, solid `bg-surface-card`.
  - Top bar: `h-14` (`56px`), sticky, `border-b border-outline`, solid `bg-surface-card`, breadcrumb on left, search / notifications / profile menu on right.
  - Main workspace: `max-w-6xl mx-auto p-6`, 12-column grid (`gap-6`).
- **App Shell (Mobile `< 768px`):**
  - Sticky compact top bar (`h-12`–`h-14`), solid `bg-surface-card`, page title + notifications.
  - Content padding `px-4 py-6 pb-24`.
  - Fixed bottom navigation bar (4 items max: `Today`, `Prescriptions`, `Visits`, `More` drawer) with solid `bg-surface-card` and `border-t border-outline`.
  - **Mobile priority order (preserved from Stitch):** *"Needs your attention"* sits **above** the full reminder schedule and recent records so urgent review items are seen immediately on small screens.

---

## 5. Borders, Radii, Elevation & Motion

### 5.1 Corner Radii

| Token | Value | Usage |
|---|---|---|
| `rounded-sm` | `6px` | Nav items, badges, inline inputs, icon tiles, uncertain cell highlight |
| `rounded` (default) | `10px` | Buttons, dropdowns, compact inputs |
| `rounded-md` | `14px` | Cards, tables, timeline panels, alert containers |
| `rounded-lg` | `16px` | Modals, popovers, split-view review frame |
| `rounded-full` | `9999px` | Numeric pill badges, dot indicators (avoid pill buttons inside portal to keep restrained clinic feel) |

> **Note:** Stitch's Landing Page uses `rounded-full` pill CTAs and `rounded-xl` (`20px`) window frames; the Patient Overview uses tighter `6px–14px` corners. Match the **Patient Overview** restrained radii across all portal screens to align with `master-prompt.md` (*"restrained corners"*).

### 5.2 Elevation & Surface Rules

> **Discrepancy — Glassmorphism & Gradients:**
> - `Clearscript - Design System` explicitly states: *"No backdrop blur or glassmorphism is used on cards; the sticky header uses a solid or near-opaque warm off-white background with a bottom border."*
> - However, `patient_desktop.html` and `patient_mobile.html` actually implement `.app-ambient-bg` radial gradients and `bg-surface-card/85 backdrop-blur-md` on sidebars, top bars, popovers, bottom navigation, and modal backdrops.
> - `master-prompt.md` explicitly forbids: ***"No gradients, glass effects, decorative illustrations, hero banners."***
> - **Resolution (authoritative):** Remove `.app-ambient-bg` radial gradients and all `backdrop-blur-*` glass effects in production. Use solid `#F8FAF9` ground, solid `#FFFFFF` surfaces, `1px solid #DDE6E1` hairlines, and at most one crisp shadow (`shadow-sm` / subtle dialog shadow `0 12px 32px -8px rgba(20, 40, 35, 0.08)`).

### 5.3 Motion

```yaml
state-change:
  duration: 120ms
  timingFunction: ease-out        # hover, focus, active toggle
surface-enter:
  duration: 200ms
  timingFunction: cubic-bezier(0.2, 0, 0, 1)  # Radix dialogs, tabs, popovers
```
Always respect `@media (prefers-reduced-motion: reduce)`.

---

## 6. Reusable UI Patterns (Extracted from Stitch + Hardened for Carefolio)

1. **Compact Navigation Item:** `rounded-sm`, left `2px` vertical `primary` bar when active, `bg-accent-mint` fill, optional numeric badge (`warning-container` + `warning-outline` border) or dot indicator.
2. **Summary Strip Row / Compact List Item:** Thin `1px` border, uppercase `label-sm` eyebrow, `tabular-nums` primary value, `body-sm` supporting metadata, subtle `32×32` icon chip (`accent-mint`, `warning-container`, or `surface-muted`). On **Patient Home**, prefer a compact `Today` list layout over excessive card grids per `master-prompt.md`.
3. **Status Badge (Icon + Text Always):**
   - `Queued` / `Scheduled` / `Patient-reported` / `No match in dataset` / `Unable to check` → neutral outline/muted surface.
   - `Processing` → teal-tinted subtle badge with `aria-live="polite"` announcement.
   - `Needs review` / `Potential interaction found` / `Incomplete coverage` → `warning-container` + `warning-outline` + warning icon + `#4D2600` ink.
   - `Clinician-verified` / `Confirmed` / `Active` → `accent-mint` + `primary` check icon.
   - `Failed` / `Cancelled` / `Permission denied` → `danger-container` + `danger-outline` + error icon + `#5C1212` ink.
4. **Vertical Schedule Timeline:** Left fixed-width `tabular-nums` time column, continuous `1px` `outline` vertical rail, circular node marker (solid-border `primary` for due/delivered, `outline-strong` for future), medication summary + delivery badge separate from intake confirmation button.
5. **Split-Pane OCR Review Table (Desktop) / Labeled Key-Value Rows (Mobile):**
   - Left pane: original image (served via short-lived signed URL) with SVG/canvas bounding-box overlay; amber border highlights map 1:1 to uncertain fields.
   - Right pane: structured editable fields keeping **Strength** and **Prescribed Dose** separate, plus **Unit**, **Route**, **Frequency**, **Duration**, **Original directions**, `PRN` indicator, raw OCR text, fuzzy-match suggestion chip (never auto-applied), and per-field provenance.
   - Mobile: effortless Radix Tabs/segmented toggle (`Image` ↔ `Fields`).
6. **Interaction Warning Banner (`role="alert"`):** Always uses `warning-container`, `warning-outline`, icon, dataset version + review date, explicit coverage status (`potential interaction found` | `no match in this dataset` | `unable to check`), `DEMO DATA` tag when in demo mode, and disclaimer never advising to start/stop/change medication.
7. **Compact Staff Data Table:** `bg-surface-muted` header row, `label-md` column headers, `divide-y divide-outline`, `tabular-nums` timestamps/IDs, single-line `whitespace-nowrap` action buttons, crisp empty/loading/error states.
8. **Clinic Calendar Grid + Detail Drawer:** Weekly hairline grid (desktop) collapsing to agenda list (mobile), left-accent color strips per status, dashed `primary` open slots, right-hand selected appointment drawer with booking/reschedule/cancel controls. **Role-gated:** schedulers see booking fields only — never medication/scan data inside the drawer.
9. **Accessible Primitives (Radix UI):** Dialog (focus trap, Esc close), Tabs (arrow-key nav, `aria-controls`), Popover, Accordion (`+` / `−` circular toggle from FAQ), Toast / `aria-live="polite"` status announcer, visible `ring-2 ring-primary ring-offset-2` focus outlines everywhere.

---

## 7. Known Visual Bugs & Copy Fixes Identified in Stitch Preview

| # | Observation in Stitch HTML / Thumbnail | Required Fix in Carefolio |
|---|---|---|
| 1 | Brand reads **`Clearscript`** everywhere (`clearscript.app/clinic`, `About Clearscript`). | Rename to **`Carefolio`** consistently. |
| 2 | Primary CTA reads **`Upload prescription`**. | Change Patient Home single primary CTA to **`Scan prescription`** (matches `master-prompt.md`). |
| 3 | Thumbnail summary card reads **`2 reminders today`**, while `Today's schedule` lists **3** (`08:00 AM`, `12:30 PM`, `08:00 PM`). | Derive counts dynamically from real DB rows (`reminder_instances`). |
| 4 | **`All reminders`** and **`View alert`** wrap onto 2 lines in the rendered desktop preview. | Add `whitespace-nowrap shrink-0` to action links/buttons. |
| 5 | Date (`Sun, 27 Dec 2026`) and timezone (`PST`) are hardcoded in HTML. | Compute dynamically using the patient's stored IANA time zone (`profiles.timezone`). |
| 6 | Prototype header includes **`Active | Empty state`** toggle. | Remove toggle from production header; drive empty/loading/error/denied states from real TanStack Query states. |
| 7 | Hero & FAQ contain decorative inline SVG stickers, floating cards, and macOS window chrome dots. | Exclude from all portal screens (`master-prompt.md`: no decorative illustrations or hero banners). |
| 8 | Quick-review modal lets patients appear to unilaterally confirm medications. | Enforce role & provenance separation: `Patient-reported` draft vs. `Clinician-verified` activation for reminders. |
| 9 | Hero table merges strength & dose into one **`Dosage`** column (`500 mg`). | Split into **`Strength`** and **`Prescribed Dose` + `Unit`**, plus `Route`, `Frequency`, `Duration`, `Original directions`, `PRN`. |
