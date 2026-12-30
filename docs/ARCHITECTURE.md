# Carefolio — Architecture & Data Flow Analysis

> Snapshot date: 2026-12-31. Derived from source in `apps/web/` and `supabase/migrations/`.
> Demo/safety note: English-language synthetic demo data only. Not clinically validated, not claimed to be HIPAA/regulatory compliant.

---

## 1. What the System Is

**Carefolio** is a mobile-first prescription digitization + patient health-record app with a role-scoped clinic staff portal.

Core capabilities:

| Capability | Where it lives |
|---|---|
| Prescription scan → AI OCR → human review/verify | `POST /api/prescriptions` → Gemini 2.5 Flash → review screens |
| Patient self-verification + reminder activation | `PATCH /api/prescriptions/[id]/draft` |
| Clinician review queue + approve & activate | `/staff/reviews`, `POST /api/staff/reviews/[id]/approve` |
| Medication reminders (in-app + browser notifications) | `reminder_schedules` → `reminder_instances` → `/api/cron/reminders` |
| Appointments with DB-level double-booking prevention | `appointments` (`EXCLUDE USING gist`) |
| Drug interaction check (demo-gated, 3-state) | `GET /api/interactions/check` |
| Lab report upload + OCR | `POST /api/patient/lab-reports` |
| Health Passport (consent-based share links) | `passport_shares`, `/passport/[token]`, `GET /api/passport/[token]` |
| AI health assistant (chat + actions) | `POST /api/patient/assistant` (Gemini function calling) |
| Wellness integration (Google Fit) | OAuth connect/callback + `health_daily_metrics` |

**Shape:** One Next.js 16 application (`apps/web`) plus Supabase (Auth + Postgres + private Storage). There is **no separate backend service or worker process** — OCR, reminder expansion/dispatch, and integrations run inside Next.js Route Handlers.

---

## 2. Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16 App Router, React 19, TypeScript (strict), Tailwind CSS v4, Radix UI, TanStack Query v5, Zod 4, lucide-react |
| Server | Next.js Route Handlers (Node runtime), `server-only` guards on privileged modules |
| Auth | Supabase Auth (`@supabase/ssr`), cookie-based sessions, middleware `getClaims()` |
| Database | Supabase PostgreSQL, Row-Level Security on every public table, `SECURITY DEFINER` helpers, triggers, `btree_gist` exclusion constraint |
| Storage | Supabase Storage private bucket `prescription-scans` (JPEG/PNG, ≤ 10 MB) |
| AI | Google Gemini `gemini-2.5-flash` (`@google/genai`) — structured-output Vision OCR, lab OCR, assistant with tools |
| Integrations | Google OAuth 2.0 + Google Fit REST API |
| Testing | Vitest + Testing Library; SQL tests in `supabase/tests/` |
| Notifications | In-app (DB-backed) + browser `Notification` API via `/sw.js`; Web Push schema exists but VAPID flow is not wired |

---

## 3. High-Level System Architecture

```mermaid
flowchart TB
    subgraph Client["Browser — Patient / Staff / Public Passport viewer"]
        UI["Next.js App Router UI<br/>React 19 · Tailwind · Radix · TanStack Query · Zod"]
        POLLER["ReminderNotificationPoller<br/>+ public/sw.js"]
    end

    subgraph Next["Next.js 16 server (apps/web)"]
        MW["middleware.ts<br/>getClaims() on /patient/* and /staff/*"]
        PAGES["Server Components<br/>(auth) · (patient) · (staff) · /passport/[token]"]
        API["Route Handlers /api/*<br/>getUser() · Zod · RLS client + admin client"]
        LIB["Server libraries<br/>OCR · image sanitize · reminders · Google Health"]
    end

    subgraph Supa["Supabase"]
        AUTH["Supabase Auth<br/>email/password · JWT in cookies"]
        DB[("PostgreSQL<br/>RLS on all tables · SECURITY DEFINER fns · triggers")]
        STORAGE[("Private Storage bucket<br/>prescription-scans")]
    end

    subgraph Ext["External services"]
        GEMINI["Google Gemini 2.5 Flash<br/>Vision OCR · Lab OCR · Assistant + tool calling"]
        GOOGLE["Google OAuth / Fit API"]
        CRON["Vercel Cron or pg_cron<br/>CRON_SECRET"]
        NOTIF["Browser Notification API"]
    end

    UI --> MW --> PAGES
    UI -->|"fetch /api/*"| API
    POLLER -->|"POST /api/patient/reminders/due every 30s"| API
    POLLER --> NOTIF
    PAGES -->|"server reads"| DB
    PAGES --> AUTH
    API --> AUTH
    API -->|"user JWT → RLS enforced"| DB
    API -->|"service_role → bypasses RLS"| DB
    API --> STORAGE
    API --> LIB
    LIB --> GEMINI
    API --> GOOGLE
    CRON -->|"GET/POST /api/cron/reminders"| API
```

### Component responsibilities

| Component | Responsibility |
|---|---|
| `middleware.ts` | Session gate for `/patient/*` and `/staff/*` using `getClaims()` (local JWT verification, no remote Auth round-trip). Does **not** check role. |
| `createSupabaseServerClient()` (`lib/supabase/server.ts`) | Anon key + user cookies. **All authorization relies on RLS.** Used for reads and user-permitted writes. |
| `createSupabaseAdminClient()` (`lib/supabase/admin.ts`) | Service-role key, `server-only`. Used for storage upload/signed URLs, OCR persistence, audit logs, cron dispatch, public passport lookup, OAuth token storage. |
| `lib/ocr/*` | Gemini structured-output extraction for prescriptions (`gemini.ts`, `process-prescription.ts`) and lab reports (`gemini-lab.ts`); confidence tiering. |
| `lib/image/sanitize.ts` | Magic-byte MIME validation, size cap, decoded pixel dimension check, EXIF stripping, SHA-256 (via `sharp`). |
| `lib/reminders/dispatcher.ts` | Expands schedules into UTC instances (DST-safe via `Intl`), claims due instances, writes immutable deliveries. |
| `lib/integrations/google-health.ts` | Google OAuth URL/code exchange, token refresh, Fit aggregate queries. |
| `components/layout/*Shell.tsx` | Patient/Staff app shells with role-filtered navigation. Route groups mount the shells; pages fetch live data through `/api/*`. |

---

## 4. Repository Layout

```
health care app/
├── apps/web/
│   ├── public/sw.js                     # zero-cache service worker for notifications
│   └── src/
│       ├── middleware.ts                # session guard
│       ├── app/
│       │   ├── page.tsx                 # marketing LandingPage at /
│       │   ├── (auth)/login/
│       │   ├── (patient)/patient/       # patient portal pages
│       │   ├── (staff)/staff/           # clinician/scheduler/org_admin pages
│       │   ├── passport/[token]/        # public consent-scoped passport viewer
│       │   ├── unauthorized/
│       │   └── api/                     # Route Handlers (see §5)
│       ├── components/                  # ui, layout, overview, review, schedule, staff, assistant, reminders ...
│       └── lib/                         # supabase clients, ocr, reminders, integrations, schemas, image, portal fixtures
├── supabase/
│   ├── migrations/
│   │   ├── 20261228000001_extensions_and_schema.sql
│   │   ├── 20261228000002_rls_and_storage.sql
│   │   ├── 20261228000003_worker_queue_functions.sql
│   │   ├── 20261228000004_prescription_headers_and_confidence.sql
│   │   ├── 20261229000005_patient_self_reminders_and_times.sql
│   │   ├── 20261229000006_health_integrations.sql
│   │   └── 20261230000007_health_passport_and_sharing.sql
│   ├── seed.sql                         # synthetic orgs, drug catalog, demo interaction rules
│   └── tests/01_rls_and_constraints.test.sql
└── docs/                                # DESIGN, SCREEN_MAP, IMPLEMENTATION_PLAN, pre-pilot-review, this file
```

---

## 5. Route Surface

### Pages

| Area | Routes |
|---|---|
| Public/Auth | `/` (landing), `/login`, `/unauthorized`, `/passport/[token]` |
| Patient | `/patient` (overview), `/patient/prescriptions`, `/patient/prescriptions/new`, `/patient/prescriptions/[id]/review`, `/patient/timeline`, `/patient/interactions`, `/patient/reminders`, `/patient/appointments`, `/patient/passport`, `/patient/settings`, `/patient/help` |
| Staff | `/staff`, `/staff/reviews`, `/staff/reviews/[id]`, `/staff/schedule`, `/staff/patients/[id]`, `/staff/admin`, `/staff/audit` |

### API Route Handlers

| Domain | Endpoints |
|---|---|
| Auth | `POST /api/auth/register` (admin creates patient-only account), `GET /api/health` |
| Prescriptions | `GET/POST /api/prescriptions`, `GET/DELETE /api/prescriptions/[id]`, `GET /api/prescriptions/[id]/signed-url`, `POST /api/prescriptions/[id]/ocr`, `PATCH /api/prescriptions/[id]/draft` |
| Staff | `GET /api/staff/context`, `POST /api/staff/reviews/[id]/approve`, `GET /api/staff/patients/[id]`, `GET/POST /api/staff/admin`, `GET /api/staff/audit` |
| Patient data | `GET /api/patient/overview`, `GET /api/patient/timeline`, `GET/PATCH /api/patient/settings`, `GET/POST /api/patient/reminders`, `POST /api/patient/reminders/due`, `POST /api/patient/assistant` |
| Appointments | `GET/POST /api/appointments`, `PATCH/DELETE /api/appointments/[id]` |
| Interactions | `GET /api/interactions/check?patientId=...` |
| Lab reports | `GET/POST /api/patient/lab-reports`, `GET/PATCH/DELETE /api/patient/lab-reports/[id]` |
| Passport | `GET /api/patient/passport`, `GET/POST /api/patient/passport/shares`, `POST /api/patient/passport/shares/[id]/revoke`, `GET /api/passport/[token]` (public) |
| Health metrics | `GET/POST/DELETE /api/patient/health-metrics`, `GET /api/integrations/google/connect`, `GET /api/integrations/google/callback` |
| Push | `POST /api/push/subscribe` |
| Cron | `GET/POST /api/cron/reminders` (requires `CRON_SECRET`) |

---

## 6. Data Model

### 6.1 Clinical Core ERD

```mermaid
erDiagram
    AUTH_USERS ||--|| PROFILES : "profile (id)"
    PROFILES ||--o| PATIENT_PROFILES : "patient record"
    PROFILES ||--o{ ORG_MEMBERSHIPS : "staff role"
    ORGANIZATIONS ||--o{ ORG_MEMBERSHIPS : "has"
    PROFILES ||--o{ PATIENT_AUTHORIZATIONS : "clinician grant (optional)"
    PATIENT_PROFILES ||--o{ PATIENT_AUTHORIZATIONS : "consents"
    ORGANIZATIONS ||--o{ PATIENT_AUTHORIZATIONS : "scope clinical/schedule"

    PATIENT_PROFILES ||--o{ PRESCRIPTIONS : "uploads"
    ORGANIZATIONS ||--o{ PRESCRIPTIONS : "owned by"
    PRESCRIPTIONS ||--o| OCR_RESULTS : "1:1"
    PRESCRIPTIONS ||--o{ MEDICATIONS : "extracted"
    DRUG_CATALOG ||--o{ MEDICATIONS : "catalog match"
    DRUG_CATALOG ||--o{ DRUG_INGREDIENT_MAP : "maps"
    DRUG_INGREDIENTS ||--o{ DRUG_INGREDIENT_MAP : "maps"
    INTERACTION_RULE_SETS ||--o{ INTERACTION_RULES : "versioned rules"
    DRUG_INGREDIENTS ||--o{ INTERACTION_RULES : "ingredient A/B"
    PATIENT_PROFILES ||--o{ INTERACTION_CHECKS : "checked"

    PATIENT_PROFILES ||--o{ APPOINTMENTS : "books"
    ORGANIZATIONS ||--o{ APPOINTMENTS : "clinic"
    PROFILES ||--o{ APPOINTMENTS : "clinician"

    PATIENT_PROFILES ||--o{ REMINDER_SCHEDULES : "has"
    MEDICATIONS ||--o{ REMINDER_SCHEDULES : "medication target"
    APPOINTMENTS ||--o{ REMINDER_SCHEDULES : "appointment target"
    REMINDER_SCHEDULES ||--o{ REMINDER_INSTANCES : "expanded UTC occurrences"
    REMINDER_INSTANCES ||--o{ REMINDER_DELIVERIES : "immutable log"
    REMINDER_INSTANCES ||--o{ REMINDER_INTAKE_EVENTS : "optional Mark as taken"
    PROFILES ||--o{ PUSH_SUBSCRIPTIONS : "web push"
    ORGANIZATIONS ||--o{ AUDIT_LOGS : "PHI-free metadata"
    PROFILES ||--o{ AUDIT_LOGS : "actor"
```

### 6.2 Passport, Wellness & Platform ERD

```mermaid
erDiagram
    PATIENT_PROFILES ||--o{ LAB_REPORTS : "uploads"
    PATIENT_PROFILES ||--o{ PASSPORT_SHARES : "creates"
    AUTH_USERS ||--o{ PASSPORT_SHARES : "owner"
    PASSPORT_SHARES ||--o{ PASSPORT_SHARE_ACCESS_LOGS : "access history"
    AUTH_USERS ||--o{ HEALTH_CONNECTIONS : "OAuth tokens"
    AUTH_USERS ||--o{ HEALTH_DAILY_METRICS : "daily metrics"
    JOBS {
        uuid id PK
        text type
        text status
    }
    AUDIT_LOGS {
        uuid id PK
        text action
        text outcome
    }
```

### 6.3 Table groups

| Group | Tables |
|---|---|
| Identity/org | `organizations`, `profiles` (1:1 `auth.users`), `org_memberships` (`clinician`/`scheduler`/`org_admin`), `patient_profiles`, `patient_authorizations` (per patient ↔ org, optional clinician, scope `clinical`/`schedule`, revocable) |
| Drug reference | `drug_ingredients`, `drug_catalog` (aliases[]), `drug_ingredient_map`, `interaction_rule_sets` (version, review_status), `interaction_rules` (severity, reviewed), `interaction_checks` (3-state result + ruleset snapshot) |
| Prescriptions | `prescriptions` (status `queued|processing|needs_review|approved|failed`; source `ocr_draft|patient_reported|clinician_verified`; verification_state; header metadata; `confidence_tier` `auto_verified|needs_review|manual_check_required`), `ocr_results` (raw_text, boxes, provenance, mean_confidence), `medications` (strength separate from dose, PRN flag, flagged_fields, `ocr_confidence`, `patient_verified_at`) |
| Scheduling | `appointments` (`tstzrange` + exclusion constraint on clinician overlap for booked/confirmed), `reminder_schedules` (IANA timezone, `local_times time[]`, exactly one of medication/appointment target), `reminder_instances` (unique `schedule_id + local_occurrence_key`, `due_at` UTC), `reminder_deliveries` (immutable, `UNIQUE(instance, channel)`, idempotency key), `reminder_intake_events` (separate, upsert per instance+patient), `push_subscriptions` |
| Health Passport | `lab_reports` (OCR results JSONB, status), `passport_shares` (token, selected record UUID arrays, expiry, revocation), `passport_share_access_logs` (viewer hint, truncated IP prefix) |
| Wellness | `health_connections` (provider `google_fit|strava`, tokens, expiry), `health_daily_metrics` (steps, HR, calories, active minutes, distance, sleep; unique user+provider+date) |
| Platform | `jobs` (queue protocol), `audit_logs` (immutable via trigger) |

### 6.4 Notable DB invariants

- `appointments`: `EXCLUDE USING gist (clinician_user_id WITH =, time_range WITH &&) WHERE status IN ('booked','confirmed')` — concurrent double-booking raises SQLSTATE `23P01`, mapped to HTTP 409.
- `medications`: `chk_prn_never_fixed_reminders` prevents `active_for_reminders = true` when `is_prn = true`.
  - Migration 005 **dropped** the earlier `chk_reminders_require_clinician_verified` constraint and updated RLS so patients may self-activate non-PRN reminders (`active_for_reminders = NOT is_prn`).
- `audit_logs` and `reminder_deliveries`: `BEFORE UPDATE OR DELETE` trigger raises an exception (append-only).
- `reminder_instances`: `UNIQUE (schedule_id, local_occurrence_key)` gives idempotent expansion.
- `profiles.reminder_preferences` JSONB defaults to `{morning 08:00, afternoon 14:00, evening 20:00, bedtime 22:00}`.

---

## 7. Authentication, Roles & Authorization

```mermaid
flowchart LR
    REQ["Incoming request"] --> MW{"middleware.ts<br/>/patient/* or /staff/*?"}
    MW -->|"no session JWT"| LOGIN["302 → /login"]
    MW -->|"session present / API route"| ROUTE["Route Handler / Server Component"]
    ROUTE --> GETUSER["supabase.auth.getUser()<br/>(cookie JWT)"]
    GETUSER --> RLS["User-scoped Supabase queries<br/>Postgres RLS evaluates auth.uid()"]
    RLS --> HELPERS["SECURITY DEFINER helpers:<br/>is_patient_owner · is_org_member · has_org_role ·<br/>can_view_patient_clinical · can_review_patient_in_org ·<br/>can_manage_patient_schedule"]
    ROUTE -->|"privileged step"| ADMIN["service_role admin client<br/>(storage, audit, OCR persist, cron, public token)"]
```

Role model:

| Role | Access summary (enforced by RLS, not middleware) |
|---|---|
| Patient | Own `patient_profiles`, prescriptions, OCR, medications, reminders, intake events, lab reports, shares, health data; schedule for self. |
| `clinician` | Clinical read/write on patients with an active `patient_authorizations` (`scope='clinical'`, org match, optional clinician binding). Can approve via `/api/staff/reviews/[id]/approve` (explicit `org_memberships` check + RLS). |
| `scheduler` | Schedule-scoped only (`appointments`, patient display info). **Denied all clinical tables** (`prescriptions`, `ocr_results`, `medications`, `interaction_checks`, `reminder_instances`/`deliveries`). |
| `org_admin` | Manage `org_memberships` and `patient_authorizations` in own org; read `audit_logs`; read patient display names for org. |
| Public (no auth) | `/passport/[token]` API lookups only, via service role after token/expiry/revocation validation. |
| `service_role` | Server only; bypasses RLS. Guarded with `import "server-only"`. |

Self-registration (`POST /api/auth/register`) always creates a **patient** account only (admin API creates `auth.users`, `profiles`, `patient_profiles`); staff roles can never be self-assigned.

---

## 8. Data Flows

### 8.1 Prescription Upload → OCR → Review / Approval

```mermaid
sequenceDiagram
    autonumber
    actor P as Patient (browser)
    participant API as Next.js API
    participant ST as Private Storage
    participant DB as PostgreSQL
    participant G as Gemini 2.5 Flash
    participant CL as Clinician (browser)

    P->>API: POST /api/prescriptions (multipart image)
    API->>DB: auth.getUser() + patient_profiles (RLS)
    API->>API: validateAndStripPrescriptionImage()<br/>magic bytes, ≤10MB, dimensions, strip EXIF, sha256
    API->>ST: admin upload org/patient/rxId.ext
    API->>DB: INSERT prescriptions (status=queued) as user (RLS)
    API->>DB: UPDATE prescriptions.status=processing (admin)
    API->>G: image + responseSchema (header, meds, confidence, flagged_fields)
    G-->>API: structured JSON
    alt unreadable / zero meds / error
        API->>DB: UPDATE prescriptions status=failed, failure_code/detail
    else readable
        API->>DB: UPSERT ocr_results; replace unverified ocr_draft medications
        API->>DB: UPDATE prescriptions header metadata, overall_confidence,<br/>confidence_tier, status
    end
    API->>DB: INSERT audit_logs PRESCRIPTION_UPLOADED
    API-->>P: 201 {prescription, ocrResult}

    Note over P,DB: Confidence tiers — 1.0 & 0 flagged = auto_verified<br/>→ prescription status "approved" immediately<br/>≥0.5 = needs_review · <0.5 = manual_check_required

    P->>API: GET /api/prescriptions/[id] (status, ocr, meds)
    P->>API: GET /api/prescriptions/[id]/signed-url
    API->>DB: RLS check prescription visible (schedulers/others get 0 rows)
    API->>ST: createSignedUrl(TTL 60s default)
    API->>DB: INSERT audit_logs SIGNED_URL_ISSUED (denied attempts logged too)
    API-->>P: signedUrl + expiresInSeconds

    alt Patient reviews & verifies
        P->>API: PATCH /api/prescriptions/[id]/draft {confirm, medications[]}
        API->>DB: UPDATE medications → source=patient_reported,<br/>verification_state=unverified, active_for_reminders=!isPrn,<br/>patient_verified_at
        API->>DB: supersede old schedules; INSERT new reminder_schedules<br/>(times resolved from frequency + patient prefs/timezone)
        API->>DB: expandReminderSchedule() → 7 days of UTC instances
        API->>DB: UPDATE prescription status=approved, verified_medicine_names; audit
        API-->>P: {saved, remindersActivated, scheduledInstances}
    else Clinician approves
        CL->>API: POST /api/staff/reviews/[id]/approve {medications[] with localTimes}
        API->>DB: verify org_memberships role=clinician for rx.org_id
        API->>DB: UPDATE medications → clinician_verified, verified_by/at
        API->>DB: supersede old reminder_schedules, INSERT new, expand 7 days
        API->>DB: UPDATE prescription status=approved, verification_state=clinician_verified; audit
        API-->>CL: {approved:true}
    end
```

Additional prescription endpoints:

- `POST /api/prescriptions/[id]/ocr` — re-run Gemini OCR on the stored image (retry path; RLS-verified read).
- `DELETE /api/prescriptions/[id]` — supersedes schedules, deletes pending instances, OCR rows, storage object, medications (or unlinks/deactivates if immutable delivery history exists), prescription, audit entry.

### 8.2 Reminder Lifecycle

```mermaid
flowchart LR
    A["medication active_for_reminders=true<br/>non-PRN"] --> B["reminder_schedules<br/>IANA timezone + local_times"]
    B --> C["expandReminderSchedule()<br/>7-day horizon → UTC reminder_instances<br/>idempotent on schedule_id + occurrence key"]
    D["Cron: GET/POST /api/cron/reminders<br/>Bearer CRON_SECRET"] --> E
    E2["Patient portal open:<br/>Poller POST /api/patient/reminders/due every 30s"] --> E
    E["dispatchDueReminders()<br/>select pending due ≤ now (limit 50)<br/>optimistic pending → claimed → sent"] --> F[("reminder_deliveries<br/>immutable · in_app · idempotent")]
    F --> G["In-app list / Today timeline"]
    E2 --> H["Browser Notification via sw.js<br/>generic title/body"]
    F --> I["Patient Mark as taken<br/>→ reminder_intake_events (separate upsert)"]
    J["Settings timezone/prefs, assistant tool,<br/>re-verification, approval, delete"] --> K["supersede_pending_reminders()<br/>pending → superseded"]
    K --> B
```

Notes:

- `resolveTimesFromFrequency(frequency, isPrn, prefs)` maps frequency buckets (e.g., twice daily) onto the patient's preferred morning/afternoon/evening/bedtime slots; PRN always yields no fixed times.
- `computeDueUtcForLocalTime()` handles DST by double-offset calculation with `Intl.DateTimeFormat`.
- Delivery channel currently written is `in_app`. The immutable `reminder_deliveries` row is distinct from the patient's optional intake event.
- Browser notifications only fire while the portal is open and permission is granted. `push_subscriptions` table + `/api/push/subscribe` exist, but no VAPID web-push sender is implemented.

### 8.3 Appointments

1. `POST /api/appointments` validates payload, inserts `time_range` as `[start, end)` through the user-scoped client (RLS via `can_manage_patient_schedule`).
2. Postgres gist exclusion constraint rejects overlapping booked/confirmed slots for the same clinician → API maps `23P01` to `409 DOUBLE_BOOKING_CONFLICT`.
3. `PATCH/DELETE /api/appointments/[id]` handle reschedule/cancel under the same RLS.
4. `GET /api/patient/overview` also surfaces the patient's next booked/confirmed appointment.

### 8.4 AI Assistant

```mermaid
sequenceDiagram
    autonumber
    actor P as Patient
    participant API as POST /api/patient/assistant
    participant DB as Supabase
    participant G as Gemini 2.5 Flash

    P->>API: {message, history (≤12)}
    API->>DB: getUser + profile (timezone, reminder_preferences) + patient_profile
    API->>DB: parallel context: last 15 prescriptions, 25 medications,<br/>10 lab reports, 15 upcoming reminders, 5 appointments, today's health metrics
    API->>G: system prompt (records JSON) + tools:<br/>mark_dose_taken · update_reminder_times · create_passport_share_link
    G-->>API: text reply OR functionCalls
    alt no tool calls
        API-->>P: {reply, actionsPerformed: []}
    else tool calls
        API->>DB: mark_dose_taken → upsert reminder_intake_events
        API->>DB: update_reminder_times → update profiles + active schedules, supersede + re-expand
        API->>DB: create_passport_share_link → insert passport_shares (random token)
        API->>G: candidate content + function responses
        G-->>API: final natural-language reply
        API-->>P: {reply, actionsPerformed}
    end
```

Tool executions use the signed-in patient's user-scoped client where RLS allows, plus admin for schedule re-expansion. The model only ever sees the requesting patient's context.

### 8.5 Health Passport (Consent-Based Sharing)

```mermaid
sequenceDiagram
    autonumber
    actor P as Patient
    actor V as Visiting clinician (no account)
    participant API as Next.js API
    participant DB as PostgreSQL

    P->>API: POST /api/patient/passport/shares<br/>{selected ids, recipientLabel, expiresInHours 1..720}
    API->>DB: INSERT passport_shares (24-byte random hex token)
    API->>DB: INSERT audit_logs PASSPORT_SHARE_CREATED
    API-->>P: shareUrl /passport/<token>
    P-->>V: sends link out-of-band

    V->>API: GET /passport/<token>
    V->>API: GET /api/passport/<token>
    API->>DB: admin lookup passport_shares by token
    alt missing / revoked / expired
        API-->>V: 404 or 410 (REVOKED / EXPIRED)
    else valid
        API->>DB: fetch ONLY selected prescriptions/labs/medications,<br/>re-filtered by share.patient_id
        API->>DB: INSERT passport_share_access_logs<br/>(browser hint, masked IP prefix)
        API-->>V: passport JSON, Cache-Control: no-store
    end

    P->>API: POST /api/patient/passport/shares/[id]/revoke
    API->>DB: UPDATE revoked_at = now()
```

Also: `GET /api/patient/passport` aggregates the owner's records + active/expired/revoked shares with access logs. Share links are bearer tokens (no login for the viewer).

### 8.6 Lab Reports

`POST /api/patient/lab-reports` mirrors the prescription pipeline: auth → patient profile → `validateAndStripPrescriptionImage` → admin upload to `prescription-scans` under `.../labs/` → `extractLabReportWithGemini` → insert `lab_reports` (`status=needs_review` or `failed`, results JSONB, flagged fields, raw OCR text). `GET/PATCH/DELETE /api/patient/lab-reports/[id]` read/verify/remove under owner RLS.

### 8.7 Interaction Check (Demo-Gated)

`GET /api/interactions/check?patientId=`:

1. If neither `INTERACTION_WARNINGS_ENABLED` nor `INTERACTION_DEMO_MODE` is `"true"` → `{enabled:false, status:"unable_to_check"}` (both default off).
2. Loads active, `clinician_verified` medications for the patient under RLS (schedulers denied).
3. Any medication without `catalog_drug_id` → `unable_to_check` with `unmappedIngredients`.
4. Maps catalog drugs → ingredient IDs → loads latest **reviewed** `interaction_rule_sets` → matches rules → `potential_interaction_found` or `no_match_in_dataset`, returning rule-set version, review date, `is_demo`.
5. The overview route surfaces the latest stored `interaction_checks` row when present; `interaction_checks` rows are read here.

### 8.8 Google Fit Integration

```mermaid
sequenceDiagram
    autonumber
    actor P as Patient
    participant API as Next.js API
    participant GO as Google OAuth / Fit
    participant DB as Supabase

    P->>API: GET /api/integrations/google/connect
    API-->>P: 302 to Google consent
    GO-->>API: GET /api/integrations/google/callback?code=...
    API->>DB: getUser via cookie session
    API->>GO: exchange code → tokens
    API->>DB: upsert health_connections (google_fit, tokens, expiry)
    API->>GO: fetch today's aggregate summary (patient timezone)
    API->>DB: upsert health_daily_metrics (user, google_fit, date)
    API-->>P: 302 /patient?connected=google_fit

    P->>API: POST /api/patient/health-metrics (manual sync)
    API->>DB: load connection + profile timezone
    alt token expired
        API->>GO: refresh token → update connection
    end
    API->>GO: fetch today's metrics
    API->>DB: upsert health_daily_metrics
    API-->>P: payload

    P->>API: DELETE /api/patient/health-metrics
    API->>DB: delete health_connections row (disconnect)
```

`GET /api/patient/health-metrics` reads the cached row for today in the patient's timezone and returns `connections/configured/metrics`. The `health_daily_metrics` values also feed the patient overview and the assistant context. Only `google_fit` is implemented; `strava` exists in schema constraints only.

### 8.9 Read Aggregations

- **Patient overview** (`GET /api/patient/overview`): parallel RLS reads of profile + patient profile, then reminder instances (with nested schedule → medication), intake events, prescriptions needing review, next appointment, latest interaction check, recent medications → composes counts, today's schedule (in patient timezone), alerts, recent records. Client hook `usePatientOverview` + `PatientOverviewView`.
- **Timeline** (`GET /api/patient/timeline`): parallel reads of prescriptions, medications, reminder deliveries, appointments → merged chronological event list with source/author/verification labels.
- **Staff context** (`GET /api/staff/context`): org membership role + org + org patients for scheduling UIs.

---

## 9. Cross-Cutting Concerns

| Concern | Implementation |
|---|---|
| Validation | Zod schemas on every mutating handler and in `lib/schemas/domain.ts`; SQL CHECK constraints + RLS as second line. |
| Audit trail | `audit_logs` appended by server using admin client (upload, signed URL issued/denied, approval attempts/allowed, patient verification, share created, delete). Immutable via trigger. Metadata intended PHI-free. |
| Storage privacy | Bucket `prescription-scans` is private; storage RLS policy denies direct client reads (`bucket_id <> 'prescription-scans'`). Only server-mediated upload and short-TTL signed URLs (default 60s) are allowed; every issue/failed attempt audited. |
| Image safety | Server-side magic-byte check, 10 MB cap, decoded dimension bounds, EXIF strip, SHA-256 recorded. |
| Cron auth | `/api/cron/reminders` accepts `Authorization: Bearer <CRON_SECRET>` or `x-cron-secret`; returns 401 if secret unset/mismatched. |
| RLS hardening | All helper functions `SECURITY DEFINER` with fixed `search_path = public, pg_temp`; queue RPCs revoked from `anon`/`authenticated`, granted only to `service_role`. |
| Env/config | See `.env.example`: Supabase URL/anon/service-role, `GEMINI_API_KEY`, `CRON_SECRET`, storage/TTL limits, interaction flags (off by default), optional VAPID. |
| Synthetic data | `supabase/seed.sql` provides two orgs, demo drugs and a reviewed demo interaction rule set; README/UI label demo-only. |

---

## 10. Findings, Drift & Risks (from code review)

Ordered roughly by impact:

1. **Reminder expansion horizon ends after 7 days.** `expandReminderSchedule()` generates instances for `horizonDays = 7` starting at `schedules.starts_on` and is invoked only on approve / patient verify / settings change / assistant tool call. `GET/POST /api/cron/reminders` only dispatches existing pending instances; it never re-expands schedules. Schedules created more than 7 days ago will stop producing reminders unless something re-triggers expansion. Consider a rolling top-up in the cron path.
2. **`/api/patient/reminders/due` triggers global dispatch.** Any authenticated patient's 30-second browser poll calls `dispatchDueReminders(50)` for **all** patients' due reminders (not just the caller). Functionally idempotent, but it lets any patient trigger global work and could starve other patients under load; also the cron secret path is the intended scheduler. Consider scoping the poller to the caller's reminders or making dispatch cron-only.
3. **Synchronous OCR in the upload request.** `POST /api/prescriptions` uploads, inserts, calls Gemini, then returns. Long scans can hit serverless/route timeouts and a client abort mid-request may leave `status='processing'` with no automatic resume. The `jobs` queue + `POST /api/prescriptions/[id]/ocr` retry exist, but the queue is not used.
4. **Legacy worker queue is dead code.** `jobs` table + `claim_next_job` / `complete_job` / `fail_job` SQL functions remain (granted to service_role only) but no TypeScript code reads/writes `jobs`. Docs still describe a Python worker in places (`migrations/003` comments, `docs/pre-pilot-review.md` mentions PaddleOCR, README mentions no Python worker).
5. **Patient self-verification relaxed the original clinician-only invariant.** Migration 005 dropped `chk_reminders_require_clinician_verified` and permits a patient to verify their own non-PRN medications as `source_type='patient_reported'`, `verification_state='unverified'` and activate reminders (`rx.status='approved'`). Meanwhile interaction checks consider only `clinician_verified` meds, and `docs/SCREEN_MAP.md` / `master-prompt` still describe clinician verification as the gate. Ensure UI copy, compliance narrative, and downstream filtering agree with this behavior.
6. **Public passport endpoint is a bearer-token surface.** Token entropy is strong (24 random bytes hex), expiry/revocation are enforced, responses are `no-store`, and access is logged. However there is no auth, rate limiting, or CAPTCHA on `GET /api/passport/[token]`, and `service_role` reads bypass RLS after token validation. Suitable for a demo; harden before real PHI.
7. **OAuth tokens stored plaintext.** `health_connections.access_token` / `refresh_token` are plain columns (RLS owner-only). Consider encryption-at-rest at the app level or Supabase Vault for production.
8. **Middleware checks session only, not role.** Route access for `/staff` vs `/patient` is enforced by API/RLS checks and UI role filtering rather than route-level role guards; e.g., a signed-in patient could load the `/staff` page shell, though data calls fail via RLS. Server-side page guards would tighten UX and defense-in-depth. Also `/` currently renders the marketing `LandingPage` (SCREEN_MAP had recommended a redirect).
9. **Web Push is scaffolded but not wired.** `push_subscriptions` + `/api/push/subscribe` + VAPID env vars exist, and `reminder_deliveries.channel` allows `web_push`, but only `in_app` deliveries are written and browser notifications rely on the open-portal poller. `strava` is in schema checks only.
10. **AI assistant sends patient context to Gemini.** The system prompt embeds the patient's prescriptions, meds, labs, reminders, appointments, and health metrics. Fine for synthetic demo data with a consumer Gemini API key; for real PHI this requires a BAA-covered Vertex AI/Gemini configuration, data minimization, and consent review.
11. **Interaction checks rely on stored `interaction_checks` for overview.** The check endpoint computes results but does not appear to persist a new `interaction_checks` row; the overview only shows the latest stored row if some other path writes it. Verify whether rows are ever inserted (only seed/demo otherwise).
12. **Cron schedule not committed.** No `vercel.json`/cron config or Supabase `pg_cron` SQL was found, so reminder dispatch depends on external scheduling being configured with `CRON_SECRET`.

---

## 11. Remediation Summary (2026-12-31, Strava excluded)

All findings above except Strava implementation were addressed:

1. **Rolling reminder expansion:** `/api/cron/reminders` calls `expandActiveReminderSchedules()` (rolling 7-day top-up from each schedule's local today) before dispatch; `/api/patient/reminders/due` also tops up only the signed-in patient.
2. **Scoped patient poll:** `/api/patient/reminders/due` resolves the signed-in patient first and calls `dispatchDueReminders(50, { patientId })`; global dispatch remains cron-only.
3. **Async OCR with recovery:** `POST /api/prescriptions` and `POST /api/prescriptions/[id]/ocr` enqueue `jobs` rows and return `202`; `after()` runs OCR post-response; `/api/cron/ocr` reclaims queued jobs/expired leases via `claim_next_job`. Upload no longer blocks on Gemini.
4. **Queue is live (no dead worker code):** the existing `jobs` table + `claim_next_job` / `complete_job` / `fail_job` are now used by the Next.js queue helper; migration 008 adds `claim_job_by_id` and restricts job types to `ocr_prescription`. Docs no longer describe a PaddleOCR/Python worker.
5. **Patient self-verification reconciled:** migration 009 tightens RLS so patients can edit drafts/self-activate non-PRN reminders only as `unverified`/`patient_reported` and cannot set `clinician_verified`/`verified_by`; interaction checks include patient-reported active meds; UI copy and SCREEN_MAP/IMPLEMENTATION_PLAN were updated.
6. **Public passport hardening:** `GET /api/passport/[token]` now has per-IP + per-token fixed-window rate limiting (`429` + `Retry-After`) and `no-store`/nosniff/no-referrer headers (edge/WAF or Redis limiter still recommended for production).
7. **OAuth token protection:** Google tokens are encrypted at rest with AES-256-GCM (`HEALTH_TOKEN_ENCRYPTION_KEY`) via `lib/crypto/token-cipher.ts`; callback reads legacy plaintext transparently; OAuth `state` is now a random httpOnly cookie validated on callback.
8. **Role-aware access:** `/staff/*` and `/patient/*` layouts enforce DB-backed role guards server-side (`lib/auth/guards.ts`), and `/` redirects signed-in users to their role home.
9. **Web Push wired (no Strava):** server uses `web-push` + VAPID to send generic lock-screen payloads and writes `reminder_deliveries.channel='web_push'` rows when delivered; `/patient/reminders` subscribes/unsubscribes browsers via `/api/push/subscribe` (POST/DELETE). Migration 008 restricts health provider checks to `google_fit`.
10. **PHI-capable AI path:** shared `createGeminiClient()` supports Vertex AI (`GEMINI_USE_VERTEX_AI=true`, `GOOGLE_CLOUD_PROJECT/LOCATION`) for BAA deployments; consumer `GEMINI_API_KEY` remains the default for synthetic demos.
11. **Interaction checks persisted:** `/api/interactions/check` writes every evaluated outcome to `interaction_checks`, so the overview's latest-check badge reflects live evaluations.
12. **Cron scheduled:** Supabase Cron (`pg_cron` + `pg_net`, available on Free/Hobby) calls `/api/cron/reminders` every minute and `/api/cron/ocr` every 5 minutes with `Authorization: Bearer <CRON_SECRET>`; Vercel Hobby does not permit sub-daily Vercel Cron jobs, so `vercel.json` crons are only an option on Vercel Pro. README documents the setup.

---

## 11. Quick Reference — Key Files

| Concern | File(s) |
|---|---|
| Session gate | `apps/web/src/middleware.ts` |
| Supabase clients | `apps/web/src/lib/supabase/{server,admin,client,env}.ts` |
| Prescription upload/OCR | `apps/web/src/app/api/prescriptions/route.ts`, `lib/ocr/process-prescription.ts`, `lib/ocr/gemini.ts`, `lib/image/sanitize.ts` |
| Patient verify / reminders | `apps/web/src/app/api/prescriptions/[id]/draft/route.ts`, `lib/reminders/dispatcher.ts`, `lib/reminders/frequency.ts` |
| Clinician approval | `apps/web/src/app/api/staff/reviews/[id]/approve/route.ts` |
| Cron / poller | `apps/web/src/app/api/cron/reminders/route.ts`, `api/patient/reminders/due/route.ts`, `components/reminders/ReminderNotificationPoller.tsx`, `public/sw.js` |
| Assistant | `apps/web/src/app/api/patient/assistant/route.ts`, `components/assistant/PatientAssistantWidget.tsx` |
| Passport | `api/patient/passport/**`, `api/passport/[token]/route.ts`, `app/passport/[token]/page.tsx` |
| Lab OCR | `api/patient/lab-reports/**`, `lib/ocr/gemini-lab.ts` |
| Integrations | `api/integrations/google/**`, `api/patient/health-metrics/route.ts`, `lib/integrations/google-health.ts` |
| Schema / RLS | `supabase/migrations/20261228*.sql`, `20261229*.sql`, `20261230*.sql` |
