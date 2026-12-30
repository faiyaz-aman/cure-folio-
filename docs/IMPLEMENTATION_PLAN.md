# Carefolio Implementation Plan (`docs/IMPLEMENTATION_PLAN.md`)

> **Authoritative specification:** [master-prompt.md](file:///c:/Users/RBSK/Desktop/health%20care%20app/docs/master-prompt.md)  
> **Visual system & screen mapping:** [DESIGN.md](file:///c:/Users/RBSK/Desktop/health%20care%20app/docs/DESIGN.md) · [SCREEN_MAP.md](file:///c:/Users/RBSK/Desktop/health%20care%20app/docs/SCREEN_MAP.md)  
> **Status:** Draft plan awaiting user approval. **No application code, dependencies, migrations, or DB tables have been created yet.**

---

## 1. Locked Technology Stack & Hard Constraints

| Layer | Approved Technology | Hard Exclusions |
|---|---|---|
| **Frontend / BFF** | Next.js (App Router), TypeScript, Tailwind CSS, Radix UI, TanStack Query, `@supabase/ssr` | No OCR in Route Handlers or Server Actions; no client-side service-role keys; no PHI in service-worker caches |
| **Database / Auth / Storage** | Supabase (PostgreSQL, Auth, private Storage bucket `prescription-scans`, RLS, committed CLI SQL migrations) | No public scan bucket; no direct client Storage reads; no recursive RLS policies |
| **Background Worker** | Standalone always-on Python worker (Docker, CPU-only): PaddleOCR PP-OCRv5 + OpenCV, deterministic direction parser, local fuzzy drug matcher, minute-tick reminder dispatcher | **NO** Celery, **NO** RabbitMQ, **NO** Redis, **NO** hosted LLM, **NO** paid API, **NO** GPU |
| **Notifications** | In-app reminder list (reliable primary channel) + optional Web Push via VAPID | No medication names/doses on lock-screen push text |
| **Data** | English-language synthetic demo data only | No real patient data in fixtures, logs, analytics, or caches |

---

## 2. Source Reconciliation Summary (Master Prompt vs. Stitch)

- **Functionality, security, roles, architecture, and constraints:** `docs/master-prompt.md` always wins.
- **Visual tokens, layout rhythm, component polish, and hierarchy:** Stitch project `6590010655225942960` wins **except** where explicitly overridden by `master-prompt.md`:
  1. Product name **`Carefolio`** (replaces `Clearscript`).
  2. **No gradients or glassmorphism** (replaces `.app-ambient-bg` and `backdrop-blur-*` in Stitch HTML).
  3. **No landing-page hero/stickers** in MVP portal (root `/` routes to `/login` or role home).
  4. **Role-distinct verification:** patients may save `patient_reported` drafts and self-activate non-PRN reminders (never `clinician_verified`); clinicians perform `clinician_verified` approval (replaces Stitch's patient-only `"Confirm and save"` wording).
  5. **Separate `strength` and `prescribed dose + unit`** plus `route`, `frequency`, `duration`, `original_directions`, `is_prn`, raw OCR text, bounding boxes, and per-field provenance (expands Stitch's 4-column table).
  6. **Scheduler RLS isolation** (replaces Stitch's clinic drawer showing medications for all staff).
  7. **Interaction warnings** always distinguish 3 states + coverage gaps + ship off by default behind demo mode.

---

## 3. Proposed Repository Structure

```text
carefolio/
├── apps/
│   └── web/                          # Next.js (App Router), TypeScript, Tailwind, Radix, TanStack Query
│       ├── public/
│       │   └── sw.js                 # Minimal Web Push listener ONLY (zero caching of patient data)
│       ├── src/
│       │   ├── app/
│       │   │   ├── page.tsx          # Role-aware redirect (/login, /patient, /staff)
│       │   │   ├── (auth)/login/
│       │   │   ├── (patient)/patient/
│       │   │   │   ├── page.tsx                  # Today Home (primary Stitch template)
│       │   │   │   ├── prescriptions/
│       │   │   │   │   ├── page.tsx              # List + live status pills
│       │   │   │   │   ├── new/page.tsx          # Scan prescription upload
│       │   │   │   │   └── [id]/review/page.tsx  # Split-pane Review (highest polish)
│       │   │   │   ├── timeline/page.tsx         # Chronological timeline
│       │   │   │   ├── reminders/page.tsx        # Schedule + immutable delivery log
│       │   │   │   ├── appointments/page.tsx     # Book/reschedule/cancel
│       │   │   │   ├── interactions/page.tsx     # 3-state demo-mode checker
│       │   │   │   ├── settings/page.tsx         # IANA tz + VAPID opt-in
│       │   │   │   └── help/page.tsx
│       │   │   ├── (staff)/staff/
│       │   │   │   ├── page.tsx                  # Leads with Review queue + Schedule
│       │   │   │   ├── reviews/
│       │   │   │   │   ├── page.tsx              # Compact review queue table
│       │   │   │   │   └── [id]/page.tsx         # Clinician approval & activation
│       │   │   │   ├── schedule/page.tsx         # Calendar + table + role-gated drawer
│       │   │   │   ├── patients/[id]/page.tsx    # Authorized clinician patient record
│       │   │   │   ├── admin/page.tsx            # Org memberships, grants, rule importer
│       │   │   │   └── audit/page.tsx            # Immutable audit log viewer
│       │   │   ├── unauthorized/page.tsx         # 403 permission-denied view
│       │   │   └── api/
│       │   │       ├── prescriptions/            # Upload (validate/EXIF), list, draft PATCH
│       │   │       │   └── [id]/signed-url/      # Audited short-TTL signed URL mint
│       │   │       ├── staff/reviews/[id]/approve/
│       │   │       ├── appointments/             # Book/reschedule/cancel (handles 23P01)
│       │   │       ├── reminders/                # Read schedules/deliveries, optional intake
│       │   │       ├── push/subscribe/           # VAPID subscription storage
│       │   │       ├── interactions/check/       # 3-state check (demo-gated)
│       │   │       └── admin/                    # Grants, memberships, audit, importer trigger
│       │   ├── components/
│       │   │   ├── layout/           # AppShell, Sidebar, TopBar, MobileBottomNav, MoreDrawer
│       │   │   ├── ui/               # Radix primitives, StatusBadge, StatePanel, LiveRegion
│       │   │   ├── overview/         # SummaryMetricRow
│       │   │   ├── prescriptions/    # PrescriptionDropzone, JobStatusBanner
│       │   │   ├── review/           # ReviewSplitWorkspace, ScanCanvasWithBoxes, MedicationFieldEditor
│       │   │   ├── timeline/         # TimelineList
│       │   │   ├── reminders/        # ReminderTimeline, DeliveryLogList
│       │   │   ├── schedule/         # ClinicCalendar, AppointmentTable, AppointmentDrawer
│       │   │   ├── interactions/     # InteractionStatusCard
│       │   │   └── staff/            # StaffReviewQueueTable, AuditLogTable
│       │   └── lib/
│       │       ├── supabase/         # Session-scoped server/browser clients (anon key + SSR)
│       │       ├── auth/             # Role guards & org-scope checks
│       │       ├── image/            # Magic-byte MIME, size, decoded dims, EXIF strip (sharp)
│       │       ├── validation/       # Zod schemas shared across forms & routes
│       │       ├── interactions/     # 3-state evaluator & feature-flag gate
│       │       └── push/             # Generic-payload VAPID helper
│       ├── e2e/                      # Playwright end-to-end tests
│       └── package.json
├── services/
│   └── worker/                       # Standalone CPU-only Python worker (Docker)
│       ├── app/
│       │   ├── main.py               # Worker loop + 1-min reminder tick + graceful SIGTERM
│       │   ├── config.py             # Env settings (no hardcoded secrets)
│       │   ├── health.py             # HTTP /health (DB ping + loop heartbeat)
│       │   ├── logging_config.py     # Structured JSON logs (PHI-scrubbed allowlist)
│       │   ├── db.py                 # psycopg3 connection pool & transaction helpers
│       │   ├── queue.py              # FOR UPDATE SKIP LOCKED claim, lease reaper, backoff
│       │   ├── storage.py            # Fetch private scan bytes (service-role server-only)
│       │   ├── ocr/
│       │   │   ├── preprocess.py     # OpenCV deskew, grayscale/contrast, denoise
│       │   │   ├── engine.py         # PaddleOCR PP-OCRv5 (CPU) wrapper
│       │   │   ├── parser.py         # Deterministic parser: strength vs dose, PRN guard
│       │   │   └── matcher.py        # Local drug-name fuzzy matching (suggestions only)
│       │   ├── reminders/
│       │   │   ├── scheduler.py      # IANA tz / DST-safe schedule expansion & superseding
│       │   │   └── dispatcher.py     # Idempotent claim + immutable delivery + optional VAPID
│       │   └── interactions/
│       │       └── importer.py       # Versioned interaction rule importer
│       ├── eval/
│       │   ├── samples/              # Labeled synthetic printed & handwritten images
│       │   ├── labels.json           # Ground-truth field annotations
│       │   └── evaluate.py           # Exact field accuracy (printed vs handwritten, unresolved counted)
│       ├── tests/                    # pytest: queue, crash recovery, parser, DST, dedup
│       ├── Dockerfile                # CPU-only image
│       └── pyproject.toml
├── supabase/
│   ├── config.toml
│   ├── migrations/                   # Committed sequential SQL migrations
│   ├── seed.sql                      # Synthetic English demo data (orgs, roles, drugs, demo rules)
│   └── tests/                        # Direct pgTAP/SQL RLS & constraint tests
├── docs/
│   ├── master-prompt.md              # Authoritative requirements
│   ├── DESIGN.md                     # Visual design system
│   ├── SCREEN_MAP.md                 # Stitch mapping & gap analysis
│   ├── IMPLEMENTATION_PLAN.md        # This roadmap
│   ├── local-dev.md                  # Local startup (Supabase + next dev + worker)
│   └── pre-pilot-review.md           # Clinical, security & regulatory review checklist
├── docker-compose.yml                # Single always-on CPU worker service (+ restart policy)
├── .env.example
└── README.md
```

---

## 4. Database Schema, Relationships & RLS Architecture

### 4.1 Core Tables & Constraints

| Domain | Tables | Key Constraints & Invariants |
|---|---|---|
| **Identity & Tenancy** | `organizations`, `profiles`, `org_memberships`, `patient_profiles`, `patient_authorizations` | `profiles.id` FK → `auth.users(id)`. `profiles.timezone` validated IANA tz string. `org_memberships.role` ∈ `('clinician','scheduler','org_admin')`. Explicit `patient_authorizations(patient_id, org_id, clinician_id, scope, granted_by, revoked_at)`. |
| **Prescriptions & OCR** | `prescriptions`, `ocr_results`, `medications`, `drug_catalog`, `drug_ingredients`, `drug_ingredient_map` | `prescriptions.status` ∈ `('queued','processing','needs_review','approved','failed')`. `ocr_results` stores `raw_text`, `engine_version`, `boxes jsonb`, `field_provenance jsonb`. `medications` keeps **separate** `strength_value`, `strength_unit`, `dose_value`, `dose_unit`, `route`, `frequency`, `duration_text`, `original_directions`, `is_prn`, `source_type` (`ocr_draft`\|`patient_reported`\|`clinician_verified`), `verification_state` (`unverified`\|`clinician_verified`), `active_for_reminders boolean` (CHECK: `NOT (active_for_reminders AND is_prn)`; migration 005 dropped the clinician-only activation constraint and migration 009 tightens RLS so patients can only self-activate as `unverified`/`patient_reported` while `clinician_verified` stays clinician-only). |
| **Scheduling** | `appointments` | `time_range tstzrange NOT NULL`, `status` ∈ `('booked','confirmed','cancelled','completed')`. **`EXCLUDE USING gist (clinician_id WITH =, time_range WITH &&) WHERE (status IN ('booked','confirmed'))`** (requires `btree_gist`) prevents concurrent double-booking in Postgres. |
| **Reminders** | `reminder_schedules`, `reminder_instances`, `reminder_deliveries`, `reminder_intake_events`, `push_subscriptions` | `reminder_schedules` stores `timezone` (IANA), local wall-clock rule, `status` (`active`\|`superseded`\|`paused`). `reminder_instances` stores UTC `due_at`, `status` (`pending`\|`claimed`\|`sent`\|`superseded`\|`failed`), `UNIQUE (schedule_id, local_occurrence_key)`. **`reminder_deliveries` is append-only/immutable** (DB trigger blocks `UPDATE`/`DELETE`) with **`UNIQUE (reminder_instance_id, channel)`** preventing duplicates across retries. `reminder_intake_events` records optional patient `Mark as taken` separately. |
| **Interactions** | `interaction_rule_sets`, `interaction_rules`, `interaction_checks` | `interaction_rule_sets`: `version`, `source`, `is_demo`, `review_status`, `reviewed_at`. `interaction_rules`: `ingredient_a_id`, `ingredient_b_id`, `severity`, `summary` (no start/stop/change advice). `interaction_checks`: `status` ∈ `('potential_interaction_found','no_match_in_dataset','unable_to_check')`, `unmapped_ingredients jsonb`, `coverage_complete boolean`, `rule_set_id`, `is_demo`. |
| **Job Queue & Audit** | `jobs`, `audit_logs` | `jobs`: `id`, `type`, `payload jsonb`, `status` (`queued`\|`processing`\|`succeeded`\|`failed`\|`dead_letter`), `attempts`, `max_attempts`, `run_after`, `started_at`, `claimed_at`, `claim_expires_at`, `worker_id`, `error jsonb`, `idempotency_key UNIQUE`. **`audit_logs` is append-only/immutable** (blocks `UPDATE`/`DELETE`), capturing actor, org, action, target table/id, sanitized metadata (no scan text/PHI), timestamp. |

### 4.2 RLS & Storage Security Design

- All authorization helpers are **`SECURITY DEFINER`** functions with **`SET search_path = public, pg_temp`** (never recursive policy subqueries):
  - `is_org_member(p_org_id uuid)`
  - `has_org_role(p_org_id uuid, p_roles text[])`
  - `is_patient_owner(p_patient_id uuid)`
  - `can_view_patient_clinical(p_patient_id uuid)` → `true` for patient owner, or authorized `clinician` (active grant in same org) — **always `false` for `scheduler`**.
  - `can_manage_patient_schedule(p_patient_id uuid)` → `true` for patient owner, or same-org `scheduler`/`clinician`/`org_admin`.
- **Storage Bucket (`prescription-scans`):**
  - `public = false`.
  - Direct `SELECT` denied to `anon` and `authenticated` clients in `storage.objects` policies.
  - All uploads/reads flow through Next.js server Route Handlers (session-scoped auth check + audited short-TTL signed URL) or the Python worker (server-only credential).
- **Next.js Client Scoping:** Always use `@supabase/ssr` with the **anon key + signed-in user JWT** so RLS executes on every query. Service-role key is confined strictly to server-only helpers (`storage` upload after auth check, `signed-url` mint after auth check, `audit_logs` insert if needed, and worker process).

---

## 5. Next.js ↔ Python Worker Communication (via PostgreSQL)

There is **no broker** (no Celery/RabbitMQ/Redis) and **no HTTP RPC** from Next.js to the worker:

1. **Enqueue (Next.js → Postgres):**
   - Route Handler validates request & image, uploads sanitized image to private Storage, then in one transaction inserts `prescriptions` (`status = 'queued'`) and `jobs` (`type = 'ocr_prescription'`, `status = 'queued'`, `idempotency_key`).
2. **Claim (Worker → Postgres):**
   ```sql
   UPDATE jobs
   SET status = 'processing',
       attempts = attempts + 1,
       started_at = COALESCE(started_at, now()),
       claimed_at = now(),
       claim_expires_at = now() + interval '5 minutes',
       worker_id = %s
   WHERE id = (
     SELECT id FROM jobs
     WHERE (status = 'queued' AND run_after <= now())
        OR (status = 'processing' AND claim_expires_at < now())
     ORDER BY run_after ASC, created_at ASC
     FOR UPDATE SKIP LOCKED
     LIMIT 1
   )
   RETURNING *;
   ```
   - Bounded retries: if `attempts >= max_attempts` on failure, mark `dead_letter` (and update `prescriptions.status = 'failed'` with structured error code — no PHI in logs).
3. **Crash Recovery:** If the worker crashes mid-job, `claim_expires_at` expires and the next tick/worker safely reclaims the job. Idempotency keys (`ocr_results` upsert by `prescription_id`, `UNIQUE (reminder_instance_id, channel)` on `reminder_deliveries`) prevent duplicate outputs or duplicate reminder sends.
4. **Live UI Updates (Postgres → Next.js):**
   - TanStack Query polls `GET /api/prescriptions/[id]` (e.g., every `2s` while `queued`/`processing`), automatically stopping when status reaches `needs_review` or `failed`, and announces state changes via `aria-live="polite"`.
5. **1-Minute Reminder Tick (Worker → Postgres):**
   - Every 60 seconds, worker expands any newly activated `reminder_schedules` (DST-safe via `zoneinfo`) into `reminder_instances`, atomically claims due instances (`status = 'pending' AND due_at <= now()`) with `FOR UPDATE SKIP LOCKED`, inserts immutable `reminder_deliveries` (`in_app`, plus optional `web_push` using generic text), and marks instance `sent`.
   - Any prescription edit, deactivation, or appointment reschedule/cancel marks pending `reminder_instances` as `superseded` **inside the same SQL transaction** as the edit.

---

## 6. Phased Development Roadmap & Testing Strategy

### Phase 1 — Foundation: Worker Protocol, Schema, RLS & Storage
- **Deliverables:**
  - Initialize Supabase CLI project (`supabase/config.toml`), committed SQL migrations for all tables, `btree_gist` exclusion constraint, `SECURITY DEFINER` helpers (`SET search_path`), RLS policies, append-only triggers (`audit_logs`, `reminder_deliveries`), private `prescription-scans` bucket policies.
  - Synthetic seed script (`supabase/seed.sql`): 2 orgs, 2 patients (cross-patient/cross-org isolation testing), `clinician`, `scheduler`, `org_admin`, local drug catalog + ingredient map, versioned **demo** interaction rules.
  - Standalone Python worker skeleton (`Dockerfile`, `docker-compose.yml`), `psycopg3` pool, atomic `FOR UPDATE SKIP LOCKED` queue, lease reaper, bounded retries, `/health` endpoint, PHI-scrubbed structured JSON logger.
- **Tests (Gate to Phase 2):**
  - Direct SQL/RLS tests: cross-patient denial, cross-org denial, `scheduler` denied on `prescriptions`/`ocr_results`/`medications`/`interaction_checks`, direct Storage read denial.
  - Python worker protocol tests: atomic concurrent claim (no double claim), bounded retries → `dead_letter`, stale-claim crash recovery.

### Phase 2 — Upload Hardening & CPU OCR Pipeline
- **Deliverables:**
  - Server-side upload endpoint (`POST /api/prescriptions`): magic-byte JPEG/PNG validation, file-size cap, decoded pixel dimension cap, EXIF stripping, private Storage write, job enqueue, audit log.
  - Short-lived audited signed-URL endpoint (`GET /api/prescriptions/[id]/signed-url`).
  - Worker OCR pipeline: OpenCV preprocessing → PaddleOCR PP-OCRv5 (CPU) → deterministic parser separating `strength` vs. `dose` + `unit`/`route`/`frequency`/`duration`/`original_directions` + `is_prn` guard → local fuzzy drug-name matcher (**suggestions only**, never silent overwrite) → missing fields left blank & flagged → raw text + boxes + provenance saved.
  - Labeled synthetic OCR evaluation set (`services/worker/eval/`) with printed & handwritten samples.
- **Tests:**
  - Reject spoofed MIME, oversized file, invalid/bomb dimensions; verify EXIF stripped.
  - Parser tests: strength vs. dose separation, `PRN` never generates fixed dose times, ambiguous directions flagged.
  - OCR failure & low-confidence tests: corrupted image → `failed` state with structured error; blurry image → unresolved fields preserved & flagged.
  - **Eval report:** exact field accuracy separately for **printed** and **handwritten** samples, explicitly counting unresolved fields.

### Phase 3 — Next.js App Shell, Auth & Highest-Polish Review Screen
- **Deliverables:**
  - Scaffold Next.js App Router + Tailwind (tokens from [DESIGN.md](file:///c:/Users/RBSK/Desktop/health%20care%20app/docs/DESIGN.md)) + Radix UI + TanStack Query + `@supabase/ssr` + `Inter` (`next/font/google`).
  - Accessible `AppShell` (desktop sidebar + top bar, mobile bottom nav + `More` drawer), `StatusBadge`, `StatePanel` (empty/loading/error/403), `LiveRegion`.
  - `/login`, `/unauthorized`, role-aware `/` redirect.
  - `/patient/prescriptions/new` (`Scan prescription`), `/patient/prescriptions` (live-updating status pills), and **dedicated split-pane Review screen** (`/patient/prescriptions/[id]/review` & `/staff/reviews/[id]`) with signed-URL image + bounding-box overlay, desktop split / mobile `Image ↔ Fields` toggle, separate strength/dose, provenance markers, suggestion chips, patient-reported draft save vs. clinician-verified approval & activation.
- **Tests:**
  - Component tests for keyboard navigation, focus rings, `aria-live` status transitions, mobile toggle.
  - Authorization tests: patient cannot call `/approve` or set `clinician_verified` / `active_for_reminders`; scheduler gets `403` on signed-URL and review endpoints.

### Phase 4 — Patient Home, Timeline & Staff Portal (Scheduling)
- **Deliverables:**
  - `/patient` Home matching Stitch structure (refined per [DESIGN.md](file:///c:/Users/RBSK/Desktop/health%20care%20app/docs/DESIGN.md)): `"Today"`, next reminder, upcoming visit, `"Scan prescription"` primary action, mobile `"Needs your attention"` priority.
  - `/patient/timeline` unified chronological feed (source, date, author, verification state).
  - `/staff` & `/staff/reviews` compact **Review queue** table, `/staff/patients/[id]`, `/staff/admin`, `/staff/audit`.
  - `/staff/schedule` (weekly hairline calendar + compact table + role-gated drawer) & `/patient/appointments` (book/reschedule/cancel).
- **Tests:**
  - **Concurrent appointment booking test:** fire parallel overlapping `POST /api/appointments` requests for the same clinician; verify exactly 1 succeeds and all others fail cleanly with DB `23P01` → HTTP `409 Conflict`.
  - Role visibility tests verifying `scheduler` never receives medications or scan refs in API payload or UI.
  - WCAG 2.2 AA automated check (`axe` / keyboard walkthrough) on key screens.

### Phase 5 — Reminders, DST Safety & Demo Interaction Warnings
- **Deliverables:**
  - Worker `scheduler.py` (IANA tz expansion via `zoneinfo`, superseding on prescription/appointment edits) & `dispatcher.py` (1-min tick, `FOR UPDATE SKIP LOCKED`, immutable `reminder_deliveries`, optional VAPID Web Push with generic text).
  - Minimal `public/sw.js` push-only service worker (zero caching of API/patient data).
  - `/patient/reminders` (in-app reliable channel + immutable delivery log + optional `Mark as taken` intake log), `/patient/settings` (IANA tz + VAPID toggle).
  - Versioned interaction rule importer (`importer.py`), 3-state evaluator (`potential_interaction_found` | `no_match_in_dataset` | `unable_to_check`), confirmed-ingredients-only check, incomplete-coverage reporting, live warnings **off by default**, demo mode banner & non-directive disclaimer.
- **Tests:**
  - **Duplicate reminder prevention:** retry + concurrent dispatcher ticks produce exactly **1** `reminder_deliveries` row per `(instance_id, channel)`.
  - **Superseded reminders:** editing prescription or rescheduling/cancelling appointment marks pending instances `superseded` and generates replacements without duplicates.
  - **DST transition tests:** spring-forward non-existent hour and fall-back ambiguous hour for IANA time zones (e.g., `America/Los_Angeles`).
  - **PRN safety test:** `is_prn = true` medication never schedules fixed-time reminders.
  - **Interaction states test:** verifies all 3 explicit states + unmapped ingredient coverage flag + demo-off default.

### Phase 6 — End-to-End Proof, Docs & Pilot-Readiness Checklist
- **Deliverables:**
  - Single automated E2E Playwright flow: **synthetic scan → queued/processing → draft (`needs_review`) → clinician approval → patient timeline → one delivered reminder**.
  - `.env.example`, `docs/local-dev.md` (local Supabase + `next dev` + Docker worker OR local venv worker), updated `README.md`.
  - `docs/pre-pilot-review.md` documenting clinical validation, OCR accuracy thresholds, privacy/security audit, legal/regulatory review, incident response, and backup/retention requirements needed before any real-patient pilot (explicitly making **no** compliance or clinical validation claims).
- **Verification:** Full test suite run (`supabase test db`, `pytest`, Vitest/Jest, Playwright E2E, OCR eval report, Docker worker `/health` + restart survival check).

---

## 7. Technical Risks & Dependency Compatibility Notes

| Risk | Impact | Mitigation |
|---|---|---|
| **PaddleOCR PP-OCRv5 CPU image size, RAM & native wheel compatibility (Windows host vs. Linux Docker)** | High | Pin Python 3.11 + `paddlepaddle` CPU wheel + `paddleocr` inside **Linux slim Docker container** (documented in `docker-compose.yml`). Pre-download PP-OCRv5 model weights during image build or mount a named volume so container restarts don't re-download. |
| **Worker OCR blocking the 1-minute reminder tick** | High | Run OCR processing and the 60-second reminder tick on **separate asyncio/thread loops** with separate `psycopg3` pool connections (or keep bounded subprocess timeout for OCR) so a slow 15s CPU scan never delays due reminders. |
| **EXIF stripping & image-bomb DoS in Next.js** | Medium | Use `sharp` (Node.js native) with `limitInputPixels`, magic-byte check (`file-type` or header sniffing), hard file-size limit (e.g., 10 MB), and `.rotate()` + metadata strip before uploading to Storage. |
| **Service Worker accidentally caching PHI** | High | Keep `public/sw.js` strictly minimal (`push` + `notificationclick` listeners only; **zero** `fetch` cache handler). Push payload contains generic text only. |
| **Supabase Auth session + Next.js Server Actions / Route Handlers** | Medium | Use `@supabase/ssr` with cookie-backed anon-key client everywhere; add explicit ESLint/import guard ensuring `SUPABASE_SERVICE_ROLE_KEY` is only imported in `lib/supabase/admin.ts` (`server-only`). |
| **DST edge cases (`America/Los_Angeles` etc.)** | Medium | Store local wall-clock rule + IANA timezone in `reminder_schedules`; compute UTC `due_at` using Python standard-library `zoneinfo` (`tzdata` installed in Docker!). Explicitly define and test spring-forward (shift forward to next valid instant) and fall-back (`fold=0` first occurrence). |
| **Handwritten OCR accuracy limits on CPU** | High | Never auto-approve or auto-activate; default low-confidence/ambiguous/missing fields to blank + `needs_review`; report exact printed vs. handwritten accuracy transparently in `eval/`. |
| **Windows PowerShell local dev differences** | Low | Provide Docker Compose as primary reproducible path for the Python worker, plus clear PowerShell-compatible commands in `docs/local-dev.md`. |

---

## 8. Approval Gate

Before creating any project files, installing packages, or writing SQL migrations, please review and confirm:
1. All **7 open design decisions** in [SCREEN_MAP.md](file:///c:/Users/RBSK/Desktop/health%20care%20app/docs/SCREEN_MAP.md#L139-L148) (ink palette, single typeface `Inter`, `/` redirect, `Scan prescription` CTA label, defer `⌘K` search, keep optional `Mark as taken` log, scheduler privacy rule).
2. Approval to begin **Phase 1** (Supabase migrations, RLS helpers, Storage policies, seed script, Python worker protocol + Docker Compose, and direct RLS/queue tests).
