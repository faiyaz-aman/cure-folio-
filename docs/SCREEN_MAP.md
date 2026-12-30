# Carefolio Screen Map & Gap Analysis (`docs/SCREEN_MAP.md`)

> Maps every screen retrieved from Google Stitch project **`Digital Health SaaS Landing Page`** (`projects/6590010655225942960`) to its Next.js App Router route, reusable components, role access, and backend integration — and explicitly lists every **missing screen** required by [master-prompt.md](file:///c:/Users/RBSK/Desktop/health%20care%20app/docs/master-prompt.md).
>
> **Note:** No Stitch screens were created, replaced, or modified during inspection.

---

## 1. Retrieved Stitch Inventory

| # | Stitch Screen / Asset | Resource ID | Device | Size | Classification |
|---|---|---|---|---|---|
| 0 | `Clearscript - Design System` | `assets/canvas_node_node_2579158665173254839` | Design System | `960 × 1440` | Token & voice baseline (adapted in [DESIGN.md](file:///c:/Users/RBSK/Desktop/health%20care%20app/docs/DESIGN.md)) |
| 1 | `Clearscript — Landing Page` | `node_920350432030085097` | `DESKTOP` | `1280 × 5139` | **Reference only** (marketing page; excluded from MVP portal per `master-prompt.md`, but contains valuable **Review split-pane**, **Health Timeline**, **Interaction Alert**, and **Clinic Calendar** UI patterns) |
| 2 | `Clearscript — Patient Overview (Desktop)` | `node_14026210552496007035` | `DESKTOP` | `1280 × 1070` | **Primary visual template** (desktop app shell + Patient Home + embedded modal/section stubs) |
| 3 | `Clearscript — Patient Overview (Mobile)` | `node_7950258009142003440` | `MOBILE` | `390 × 1590` | **Primary visual template** (mobile shell, bottom nav, `More` drawer, mobile priority ordering) |

---

## 2. Stitch Screen → Next.js Route Mapping

### 2.1 Full Screens Retrieved from Stitch

| Stitch Source | Next.js App Router Route | Role Access | Disposition & Changes Required |
|---|---|---|---|
| `Patient Overview (Desktop)` + `Patient Overview (Mobile)` | `/patient` (Patient Home) | `patient` | **Adapt as MVP Home.** Lead with `"Today"`, next reminder, upcoming visit, and **`Scan prescription`** as the single primary action. Keep mobile priority order (`Needs your attention` above full schedule). Strip glassmorphism, ambient gradient, and `Active/Empty` toggle. Derive counts/dates dynamically in patient's IANA time zone. |
| `Landing Page` (excluded as route) | *(Not shipped as `/` marketing page)* | Public | `/` redirects signed-out users to `/login`, or signed-in users to `/patient` or `/staff` by role. Optionally keep a minimal non-marketing sign-in landing if desired (**Open decision #3**). |

### 2.2 Embedded Sections & Prototype Modals Extracted from Stitch HTML

These are **partial patterns** found inside `Landing Page` and `Patient Overview`, **not** standalone Stitch screens:

| Stitch Embedded Pattern | Source Screen | Target Next.js Route | Adaptation Needed |
|---|---|---|---|
| Sidebar `Prescriptions` stub + `Upload` modal (8-stage pipeline) | `Patient Overview` | `/patient/prescriptions` & `/patient/prescriptions/new` | Build real JPEG/PNG upload dropzone + camera capture, live status list (`queued`, `processing`, `needs_review`, `failed`), polling via TanStack Query without manual refresh. |
| Hero Split-Pane OCR Demo (Handwritten/Printed tabs, amber highlight, editable table) | `Landing Page` | `/patient/prescriptions/[id]/review` & `/staff/reviews/[id]` | Promote to **dedicated highest-polish full screen** (not a cramped quick-review modal). Add real signed-URL image viewer + bounding boxes, separate **Strength** vs. **Dose** + `Unit`/`Route`/`Frequency`/`Duration`/`Original directions`/`PRN`, raw OCR text, fuzzy-match suggestions, per-field provenance, mobile `Image ↔ Fields` toggle, and role-aware actions (`Save patient-reported draft` vs. clinician `Approve & activate for reminders`). |
| `Health Profile` / `Health timeline` panel | `Landing Page` + `Patient Overview` stub | `/patient/timeline` | Build real chronological feed combining prescriptions, active & past medications, reminders, and upcoming visits — each showing **source, date, author, and verification state**. |
| `Medication Safety` alert card + modal | `Landing Page` + `Patient Overview` | `/patient/interactions` (and panel on Review screen) | Add explicit 3-state display (`potential interaction found`, `no match in this dataset`, `unable to check`), incomplete coverage banner for unmapped ingredients, dataset version & review date, and **demo-mode gating** (live warnings off by default). |
| `Reminders` timeline + `Reminder details` modal | `Patient Overview` | `/patient/reminders` | Build full Today / Upcoming / Delivery History view showing immutable delivery records (`scheduled` → `dispatched` → `delivered` / `superseded` / `failed`), separate optional `Mark as taken` intake log, IANA time zone display, and optional VAPID Web Push opt-in/opt-out. |
| `Clinic Workspace & Scheduling` (weekly grid + agenda + drawer) | `Landing Page` | `/staff/schedule` | Build real booking/reschedule/cancel workflow backed by PostgreSQL `EXCLUDE USING gist` constraint. **Critical RLS change:** the embedded Stitch drawer previews patient medications (`Amoxicillin 500 mg`), which **must be hidden for `scheduler` role** and only shown to authorized `clinician` role! |
| `Appointments` sidebar stub | `Patient Overview` | `/patient/appointments` | Build patient view to see upcoming/past visits, book, reschedule, and cancel slots (with conflict error handling). |
| `Settings` & `Help` stubs | `Patient Overview` | `/patient/settings` & `/patient/help` | Time zone selector (IANA), Web Push notification toggle with generic lock-screen preview, privacy/demo-data disclaimer, scanning tips, and Carefolio open-source notice. |

---

## 3. Navigation Architecture & Relationships

```mermaid
flowchart LR
    Login["/login (Missing Stitch)"] --> RoleSwitch{"Authenticated Role"}

    RoleSwitch -->|"patient"| PHome["/patient (Stitch ✓)"]
    PHome --> PScan["/patient/prescriptions/new (Modal pattern only)"]
    PHome --> PRx["/patient/prescriptions (Stub only)"]
    PRx --> PReview["/patient/prescriptions/[id]/review (Pattern only)"]
    PScan --> PReview
    PHome --> PTime["/patient/timeline (Pattern only)"]
    PHome --> PRem["/patient/reminders (Pattern only)"]
    PHome --> PAppt["/patient/appointments (Stub only)"]
    PHome --> PSafety["/patient/interactions (Pattern only)"]
    PHome --> PSet["/patient/settings (Stub only)"]
    PHome --> PHelp["/patient/help (Stub only)"]

    RoleSwitch -->|"clinician"| SHome["/staff (Missing Stitch)"]
    RoleSwitch -->|"scheduler"| SSched["/staff/schedule (Pattern only)"]
    RoleSwitch -->|"org_admin"| SAdmin["/staff/admin (Missing Stitch)"]

    SHome --> SQueue["/staff/reviews (Missing Stitch)"]
    SQueue --> SReview["/staff/reviews/[id] (Pattern only)"]
    SHome --> SSched
    SReview --> SPat["/staff/patients/[id] (Missing Stitch)"]
    SAdmin --> SAudit["/staff/audit (Missing Stitch)"]
```

- **Patient Desktop Sidebar:** `Today` (`/patient`), `Prescriptions` (badge count of `needs_review`), `Timeline` (was `Health Profile`), `Medication Safety` (dot only when demo mode active & interaction found), `Reminders`, `Appointments`, plus bottom `Settings` & `Help`.
- **Patient Mobile Bottom Nav (4 slots):** `Today`, `Prescriptions`, `Appointments`, `More` (drawer → `Timeline`, `Medication Safety`, `Reminders`, `Settings`, `Help`, `Sign out`).
- **Staff Desktop Sidebar (Role-Filtered):**
  - `clinician`: `Review queue`, `Schedule`, `Patients`, `Settings`.
  - `scheduler`: `Schedule` **only** (never shows `Review queue`, `Patients` clinical records, or `Prescriptions`).
  - `org_admin`: `Members & Roles`, `Patient Grants`, `Audit Log`, `Interaction Rules (Demo/Importer)`.

---

## 4. Missing Screens (Not Designed in Stitch)

All routes below must be designed and built using the token/component system in [DESIGN.md](file:///c:/Users/RBSK/Desktop/health%20care%20app/docs/DESIGN.md):

| Priority | Route | Purpose |
|---|---|---|
| **P0** | `/login` (and `/unauthorized` 403 state) | Email/password auth for patient & staff synthetic demo accounts; calm centered card, no hero. |
| **P0** | `/patient/prescriptions/new` | File upload (JPEG/PNG), client size/type preview, camera input, server validation error display, instant redirect to status/review page. |
| **P0** | `/patient/prescriptions/[id]/review` | Full split-pane OCR review screen (desktop side-by-side; mobile `Image ↔ Fields` toggle), bounding-box overlay, field provenance, missing-field flags, strength vs. dose separation, `PRN` warning, live job states (`queued` / `processing` / `needs_review` / `failed`). |
| **P0** | `/staff/reviews` | Clinician **Review queue** compact table (patient, submitted date, scan type, flagged field count, status, org scope, open action). |
| **P0** | `/staff/reviews/[id]` | Clinician approval & activation view (shares review component with patient, unlocks `Clinician-verified` approval + `Activate for reminders` + audit-logged signed URL viewing). |
| **P1** | `/staff/schedule` | Full **Schedule** table + weekly hairline calendar view + booking/reschedule/cancel dialogs + double-booking conflict banner. Separate column/drawer visibility for `clinician` vs. `scheduler`. |
| **P1** | `/staff/patients/[id]` | Authorized clinician view of a patient's timeline, active/past medications, scans, and interaction check status. |
| **P1** | `/patient/timeline` | Full chronological timeline with filter chips (`All`, `Prescriptions`, `Medications`, `Reminders`, `Visits`), source/date/author/verification state on every row. |
| **P1** | `/patient/prescriptions` | Full list of uploaded scans with real-time job status pills, retry/error diagnostics for `failed` scans, and patient-reported vs. clinician-verified badges. |
| **P1** | `/patient/reminders` | Full schedule list, immutable delivery log tab, optional `Mark as taken` intake log, IANA time zone info, optional VAPID Web Push subscription toggle. |
| **P1** | `/patient/appointments` | Full patient upcoming/past appointments list, book/reschedule/cancel flow. |
| **P2** | `/patient/interactions` | Full 3-state interaction check screen (`potential interaction found` / `no match in this dataset` / `unable to check`), unmapped ingredient coverage breakdown, demo-mode label & disclaimer. |
| **P2** | `/staff/admin` & `/staff/audit` | Org admin management of memberships, patient authorization grants, immutable audit log viewer, and versioned interaction-rule importer status. |
| **P0** | Global UI States | Reusable **loading skeletons**, **empty states**, **error states with retry**, and **permission-denied (403)** views across all routes. |

---

## 5. Reusable Component Inventory

| Component | Location | Used By | Backend / State Hook |
|---|---|---|---|
| `AppShell` (`Sidebar`, `TopBar`, `MobileBottomNav`, `MoreDrawer`) | `components/layout/` | All patient & staff routes | Auth session + role, dynamic badge counts via TanStack Query |
| `StatusBadge` (icon + label + semantic token) | `components/ui/` | Every list, table, timeline, review | Maps DB enums strictly to explicit labels |
| `StatePanel` (`EmptyState`, `ErrorState`, `DeniedState`, `TableSkeleton`) | `components/ui/` | All routes | Driven by TanStack Query `isPending` / `isError` / HTTP `403` |
| `LiveRegion` (`aria-live="polite"`) | `components/ui/` | OCR status updates, booking conflicts, save confirmations | Announces state transitions for WCAG 2.2 AA |
| `SummaryMetricRow` | `components/overview/` | `/patient` | Derived server counts (reminders today, pending reviews, next visit) |
| `PrescriptionDropzone` | `components/prescriptions/` | `/patient/prescriptions/new` | `POST /api/prescriptions` (multipart upload → validate/EXIF-strip → Storage → job row) |
| `JobStatusBanner` | `components/prescriptions/` | Prescriptions list & Review | TanStack Query polling (`refetchInterval` while `queued`/`processing`) |
| `ScanCanvasWithBoxes` | `components/review/` | Patient & Staff Review | `GET /api/prescriptions/[id]/signed-url` (audited, short TTL) + OCR bbox JSONB |
| `MedicationFieldEditor` | `components/review/` | Patient & Staff Review | Strength/Dose split, provenance tooltip, fuzzy-match suggestion chips, `PRN` lock |
| `ReviewSplitWorkspace` | `components/review/` | Patient & Staff Review | Desktop side-by-side (`grid-cols-12`); mobile Radix `Tabs` (`Image ↔ Fields`) |
| `TimelineList` | `components/timeline/` | `/patient/timeline`, `/staff/patients/[id]` | Unified chronological query with source, date, author, verification badge |
| `ReminderTimeline` & `DeliveryLogList` | `components/reminders/` | `/patient`, `/patient/reminders` | Reads `reminder_instances` + immutable `reminder_deliveries`; separate optional intake action |
| `InteractionStatusCard` | `components/interactions/` | `/patient`, Review, `/patient/interactions` | Reads `interaction_checks` (3-state enum + unmapped list + demo flag) |
| `ClinicCalendar` & `AppointmentTable` & `AppointmentDrawer` | `components/schedule/` | `/staff/schedule`, `/patient/appointments` | `POST/PATCH/DELETE /api/appointments` handling PostgreSQL `23P01` exclusion conflicts |
| `StaffReviewQueueTable` | `components/staff/` | `/staff/reviews` | Org- & authorization-scoped query |
| `AuditLogTable` | `components/staff/` | `/staff/audit` | Read-only immutable `audit_logs` query (`org_admin` only) |

---

## 6. Key Interactions Requiring Backend Integration

1. **Authenticated Upload Pipeline:** `POST /api/prescriptions` → magic-byte MIME validation, size cap, decoded pixel dimensions check, EXIF strip → upload to private bucket `prescription-scans` → insert `prescriptions` (`queued`) + `jobs` (`ocr_prescription`) → audit log → return `202`; OCR runs after the response via `after()` with `GET`/`POST /api/cron/ocr` recovery for queued/stuck jobs.
2. **Short-Lived Signed URLs:** `GET /api/prescriptions/[id]/signed-url` → RLS-scoped auth check (denied for other patients, other orgs, and **all schedulers**) → mint short TTL URL (e.g., 60s) → insert `audit_logs` entry.
3. **Live Job Status Refresh:** TanStack Query polls `GET /api/prescriptions/[id]` while `status IN ('queued', 'processing')`, stopping automatically once `needs_review` or `failed`. Announces transitions via `aria-live`.
4. **Draft Save vs. Clinician Approval:**
   - Patient `PATCH /api/prescriptions/[id]/draft` → saves edits as `patient_reported`, `verification_state = 'unverified'` (kept distinct from clinician verification), sets `active_for_reminders = true` for **non-PRN** meds only (`is_prn = true` never gets fixed reminder times), creates/dedupes reminder schedules in the patient's IANA time zone, supersedes old pending instances, writes `audit_logs`.
   - Clinician `POST /api/staff/reviews/[id]/approve` → verifies role & patient grant → records edits, sets `verification_state = 'clinician_verified'`, optionally sets `active_for_reminders = true` (blocked if `is_prn = true` for fixed dose times), triggers reminder schedule creation in patient's IANA time zone, supersedes old pending reminders, writes `audit_logs`.
5. **Concurrent-Safe Scheduling:** `POST /api/appointments`, `PATCH /api/appointments/[id]`, `DELETE /api/appointments/[id]` → catch PostgreSQL exclusion violation (`SQLSTATE 23P01`) and return `409 Conflict` with clear UI message; supersede pending appointment reminders inside the same DB transaction.
6. **Reminder Delivery & Optional Intake Log:** `/api/cron/reminders` re-expands active schedules on a rolling 7-day horizon, then dispatches due `reminder_instances` into immutable `reminder_deliveries` (unique idempotency key) + optional generic VAPID Web Push (subscriptions registered by `/api/push/subscribe`). The open-portal poller (`/api/patient/reminders/due`) is scoped to the signed-in patient only. Patient `Mark as taken` writes separately to `reminder_intake_events` (never mutates `reminder_deliveries`).
7. **Interaction Check (Demo-Gated):** Server reads `INTERACTION_WARNINGS_ENABLED` / `INTERACTION_DEMO_MODE` flags + active confirmed medications (clinician-verified or patient-reported) → returns exact 3-state enum + unmapped ingredient IDs + rule-set version & review date, and persists each result to `interaction_checks` for the overview.

---

## 7. Open Design Decisions for User Review Before Coding

1. **Text Ink Palette:** Keep Stitch's deep **ink green** (`#142823`) or shift slightly to **ink-blue** (`#14222B`) as mentioned in `master-prompt.md`? *(Recommend keeping `#142823` with `#176957` teal.)*
2. **Typeface:** Standardize strictly on **one typeface (`Inter`)** via `next/font/google` per `master-prompt.md`, or keep Stitch's **Geist + Inter** pairing? *(Recommend `Inter` only + `lucide-react` icons.)*
3. **Root Route `/`:** Redirect `/` straight to `/login` (or role home when signed in) per `master-prompt.md` (*"not a landing page"*), or keep a stripped-down marketing page? *(Recommend redirect to `/login` / role home.)*
4. **Primary CTA Copy:** Standardize on **`Scan prescription`** (`master-prompt.md`) instead of Stitch's **`Upload prescription`**? *(Recommend `Scan prescription`.)*
5. **Global Search (`⌘K`):** Stitch's desktop header includes a `Search records… ⌘K` bar — include a simple DB-backed search filter in MVP, or defer it to keep MVP lean? *(Recommend deferring `⌘K` palette; use inline table filters on `/staff/reviews` and `/patient/prescriptions`.)*
6. **Patient `Mark as taken` Toggle:** Stitch includes a `"Mark as taken"` button on `Today's schedule` (tracked separately from delivery). Keep this optional patient intake log (`reminder_intake_events`) in MVP? *(Recommend keeping it — clean UX and respects immutable `reminder_deliveries`.)*
7. **Staff Appointment Drawer Privacy:** Confirm that **`scheduler`** sees only `{patient display name, time slot, clinician, clinic room, status}` with zero medications/scans, while **`clinician`** sees authorized record previews. *(Required by `master-prompt.md`.)*
