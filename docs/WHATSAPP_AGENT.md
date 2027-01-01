# Carefolio WhatsApp Agent — Implementation Plan & Feature Reference

**Status:** Planned (reference document for implementation)
**Scope:** 1:1 WhatsApp chat with the Carefolio bot (no WhatsApp group required)
**Cost target:** Build and pilot on free tiers only
**Last updated:** January 2026

---

## 1. Summary

The Carefolio WhatsApp Agent lets a patient do everything in the web app from a **1:1 WhatsApp chat** with the Carefolio business number. The web app remains the source of truth; WhatsApp is an additional front door.

A patient can:
- Link their WhatsApp number to their Carefolio account via a one-time code
- Send a prescription photo and have it OCR'd, reviewed, and turned into medications + reminder schedules on the website
- Mark doses as taken, snoozed, or skipped
- Update reminder times, timezone, and preferences
- Ask what medicines are due today
- Create time-limited Health Passport share links
- Manage appointments, medications, and other patient data (final version)
- Get help and navigate to the right Carefolio page

All of this uses the **existing** Next.js app, Supabase database/storage, Gemini OCR/assistant, and reminder dispatcher. No paid orchestration framework, worker, or Redis is required.

### Explicit non-goals for this version

- No WhatsApp group chats (1:1 only)
- No WhatsApp pharmacy cart / price aggregation / ordering
- No clinician/staff WhatsApp access
- No paid WhatsApp reminder templates (WhatsApp stays reactive; reminders remain in-app + Web Push)
- No LangGraph or other agent framework (deterministic router + Gemini function calling)
- No unofficial WhatsApp APIs (Meta WhatsApp Cloud API only)

---

## 2. Final Feature Capabilities

### 2.1 Account & linking

| Capability | Behaviour |
|---|---|
| Connect WhatsApp | Settings page generates a 6-digit code (10-min expiry, single use). User sends `START <code>` (or opens `wa.me` deep link prefilled) to the business number. |
| Identity mapping | Verified phone number is stored in `whatsapp_identities` linked to the signed-in `profiles.id`. |
| Status display | Settings shows Connected / Not connected, linked number, linked date, and a Disconnect button. |
| Disconnect | Revokes the identity; future messages from that number get "Not linked" guidance. |
| Unlinked numbers | Only receive instructions to link via the website. No health data or account information is disclosed. |
| Opt-in / opt-out | `STOP` disables WhatsApp messages for that number; `START` re-enables (with active link). |
| Account safety | One active WhatsApp identity per phone number and per user in v1. Codes are hashed, rate-limited, and single-use. |

### 2.2 Prescription upload & medication creation

| Capability | Behaviour |
|---|---|
| Send a prescription photo | User sends a JPEG/PNG image (≤ 5 MB recommended, Meta media limits enforced). Bot acknowledges and processes asynchronously. |
| OCR | Media is downloaded immediately from Meta, validated, sanitized (existing image sanitizer), stored in the private scan bucket, and processed by the existing Gemini OCR job queue (`ocr_prescription`). |
| Draft summary | When OCR completes, bot sends a concise summary: patient, hospital/doctor if available, each medicine with strength, dose, frequency, duration, and confidence warnings. |
| Confirm / Edit / Cancel | User replies `CONFIRM`, `EDIT <n> <field> <value>`, or `CANCEL`. Confirmation runs the same server logic as `PATCH /api/prescriptions/[id]/draft`: medications upserted, `verification_state = unverified` (patient-reported), schedules expanded from the patient's local today. |
| Web visibility | The prescription, medications, and reminder schedules appear on the website immediately; dashboard/reminder queries invalidate on next poll. |
| Failure handling | Unreadable image → ask for a clearer photo. Unsupported file → explain accepted formats. OCR service failure → retry via existing job queue/`/api/cron/ocr`; user notified if terminal. |
| Multiple medicines | All extracted medicines are included in one draft confirmation flow. |
| Duplicate protection | Repeated uploads/retries are idempotent via `wa_message_id` and job idempotency keys. |
| Manual fallback | User can type medicine name + strength + frequency if the photo can't be read or they have no photo. |

### 2.3 Reminders & dose actions

| Capability | Behaviour |
|---|---|
| Today's medicines | `TODAY` / "what medicines do I have today" returns today's active medication doses with times and status in the patient's timezone. |
| Mark taken | `TAKEN` or "I took my Metformin" marks the matching due/upcoming reminder instance as taken and records a `reminder_intake_events` row. If multiple match, bot asks which one. |
| Snooze | `SNOOZE 10` / `SNOOZE 30` snoozes the due dose and ensures an in-app reminder appears again later. |
| Skip | `SKIP` marks the dose skipped (with confirmation if ambiguous). |
| Change reminder times | "Change evening reminder to 9 pm" / `SET EVENING 21:00` updates `reminder_preferences`, rebuilds active schedules (same logic as `PATCH /api/patient/settings`), supersedes stale pending instances, and expands from local today. |
| Timezone | `SET TIMEZONE Asia/Kolkata` updates profile timezone and rebuilds active schedules. |
| Schedule overview | `SCHEDULE` / "show my reminder times" lists current daily slots and active medication schedules. |
| Privacy | Bot only discusses the linked user's own account/data. No one else's data is accessible via chat. |

### 2.4 Health records

| Capability | Behaviour |
|---|---|
| Medication list | "What medicines am I on?" lists active medications with strength, dose, frequency, and duration. |
| Medication update | Edit dose/frequency/name via chat (validated, with confirmation summary). |
| Delete medication | Requires explicit confirmation (`DELETE <medicine>` → `YES`). Uses the same soft-delete/supersede-safe path as the web app so reminder history is preserved. |
| Lab reports | If lab report records exist for the user, list them and provide safe web links (signed-in required); no raw file sharing in chat beyond the user's own records. |
| Health timeline | `TIMELINE` returns a short recent summary of prescriptions/medications/events with a link to the full web timeline. |
| Interaction check | "Can I take these together?" / automatic check after prescription OCR uses existing interaction rules; shows severity, source, and a clear "confirm with doctor/pharmacist" disclaimer. |
| Appointments | List upcoming appointments; add an appointment (date/time, title, location/notes) with confirmation; cancel an appointment with confirmation. |
| Health metrics | Optional final-version read-only summary of recent logged health metrics (e.g. BP/sugar) and link to web to add new entries. |

### 2.5 Sharing & passport

| Capability | Behaviour |
|---|---|
| Create share link | "Share my passport with Dr. Mehta for 24 hours" creates a time-limited Health Passport share link using the existing share logic; returns the link and expiry. Sensitive action requires confirmation. |
| List/revoke shares | `SHARES` lists active shares; `REVOKE <id or recipient>` revokes one after confirmation. |
| Link safety | Links are unguessable, scoped, expiring, and revocable. Bot never shares links with any other number. |

### 2.6 Assistant & navigation

| Capability | Behaviour |
|---|---|
| Free-form questions | Gemini tool-calling handles natural language (English, Hindi, Hinglish) mapped to allowlisted server tools. |
| Help | `HELP` lists supported commands and examples. |
| Web deep links | Bot includes relevant Carefolio page links (`/patient`, `/patient/reminders`, `/patient/settings`, etc.) for actions that are better done visually. |
| Safety guardrails | Medical emergency messages get emergency guidance; dosing changes beyond recorded prescription ask the user to consult their clinician; bot does not diagnose. |
| Unrecognised input | Falls back to a short numbered help menu instead of guessing. |

### 2.7 Message handling & reliability

| Capability | Behaviour |
|---|---|
| Signature verification | Every webhook request is verified with Meta's `X-Hub-Signature-256` using the app secret. |
| Webhook verification | `GET /api/whatsapp/webhook` responds to Meta's `hub.challenge`. |
| Idempotency | `wa_message_id` unique constraint prevents duplicate processing on Meta retries. |
| Fast acknowledgement | Webhook returns `200` quickly; processing happens via `after()` / DB job flow. |
| Delivery status | Outbound message statuses (`sent`, `delivered`, `read`, `failed`) are stored for diagnostics. |
| Rate limiting | Per-phone inbound rate limits, link-code attempt limits, image upload limits. |
| Logging & audit | Link/unlink, prescription confirmations, medication changes, share link creation/revocation are written to `audit_logs`. Conversation content stored minimally and with retention limits. |

### 2.8 Web app integration

| Capability | Behaviour |
|---|---|
| Settings card | New "WhatsApp" card in `/patient/settings`: connection status, link code generation, connected number, disconnect, supported command hints. |
| Linked from data | WhatsApp-created prescriptions are normal `prescriptions` rows, so dashboard/reminders/timeline/passport all work unchanged. |
| Source traceability | Prescriptions created via WhatsApp carry a source marker (e.g. `source_type = 'patient_reported'` plus an audit/event entry) so staff/web can see provenance without breaking existing schemas. |
| Live updates | Existing React Query refresh/polling shows changes; no custom sync required. |

---

## 3. Example Conversations

**Link account**

```
Web: Settings → Connect WhatsApp → code 482913 (valid 10 min)
User: START 482913
Bot: ✅ WhatsApp connected to your Carefolio account (Rahul).
     Send a prescription photo or type HELP to see what I can do.
```

**Upload prescription**

```
User: [photo of prescription]
Bot: 📄 Prescription received. Reading it now — I'll message you in a moment.
Bot: 🧾 I found 3 medicines:
     1. Metformin 500 mg — 1 tablet morning & night — 30 days
     2. Telmisartan 40 mg — 1 tablet morning — 30 days
     3. Atorvastatin 10 mg — 1 tablet at bedtime — 30 days
     ⚠️ Checked interactions: no major interactions found in your record.
     Reply CONFIRM to add these and create reminders, EDIT <number> <field> <value>,
     or CANCEL.
User: CONFIRM
Bot: ✅ Added 3 medicines and created reminders (08:00, 14:00, 21:00 IST).
     View them: https://cure-folioo.vercel.app/patient
```

**Dose actions**

```
User: TAKEN
Bot: ✅ Marked Metformin 500 mg (morning) as taken.

User: SNOWZE 10        (or "snooze 10")
Bot: 😴 Snoozed Telmisartan 40 mg for 10 minutes. I'll remind you again at 08:40.

User: what do I have today?
Bot: 📅 Today's medicines (Thu, 31 Dec · IST):
     • 08:00 Metformin 500 mg — Pending
     • 21:00 Atorvastatin 10 mg — Pending
```

**Free-form settings**

```
User: shift my night medicine to 10:30 pm
Bot: Update evening reminder time from 21:00 to 22:30 and rebuild active schedules?
     Reply YES to confirm or CANCEL.
User: YES
Bot: ✅ Evening reminder time changed to 22:30 (Asia/Kolkata).
     Updated 3 active medication schedule(s).
```

**Share**

```
User: share my passport with Dr Mehta for 24 hours
Bot: Create a Health Passport link for "Dr Mehta", valid 24 hours, including
     prescriptions, lab reports, and medications? Reply YES or CANCEL.
User: YES
Bot: 🔗 Link (expires 01 Jan, 10:00 IST): https://cure-folioo.vercel.app/passport/...
     Keep this link private — anyone with it can view the shared records.
```

---

## 4. Architecture

```
Patient WhatsApp (1:1)
        │
        ▼
Meta WhatsApp Cloud API
        │  webhook: text / image / button reply / status
        ▼
POST /api/whatsapp/webhook  (Next.js route on Vercel)
  • verify X-Hub-Signature-256
  • parse entry/changes/messages
  • dedupe by wa_message_id
  • respond 200 immediately
        │
        ├─ delivery status events → update whatsapp_messages
        │
        └─ inbound message → resolve identity → conversation state
                                │
              ┌─────────────────┴──────────────────┐
              ▼                                    ▼
     Deterministic router                 Gemini tool-calling agent
     (state machine + keywords)           (free-form natural language)
              │                                    │
              └─────────────────┬──────────────────┘
                                ▼
                 Shared server tools (Zod + user_id scoping)
                                │
              ┌─────────────────┼───────────────────────┐
              ▼                 ▼                       ▼
     Supabase Postgres   Existing OCR pipeline   Existing reminder/
     (new + existing)    (jobs + Gemini + cron)  settings/share logic
              │
              ▼
     Carefolio web app (existing pages + React Query)
```

**Outbound messages:** a small `lib/whatsapp/client.ts` wrapper calls Meta's Graph API (`POST /<PHONE_NUMBER_ID>/messages`) for text, buttons, and media download. Outbound sends are recorded in `whatsapp_messages` with status updates from webhooks. A lightweight outbound retry table/job handles temporary failures.

**Media flow:**
1. Webhook receives image media ID.
2. `client.downloadMedia(mediaId)` → bytes + MIME.
3. Validate size/type; run existing image sanitization.
4. Upload to private Supabase Storage bucket (existing scan bucket) using admin client.
5. Create `prescriptions` row with status pending/queued and source metadata.
6. Enqueue existing OCR job (`enqueuePrescriptionOcr`) and trigger processing with `after()` / cron recovery.
7. When OCR finishes, the completion hook enqueues a WhatsApp outbound draft summary for that prescription.

> Note: `process-prescription.ts` currently has no WhatsApp notification hook. Add a small outbox/notify step after OCR completes that looks up the prescription's WhatsApp conversation/identity and queues the draft message. Keep OCR independent of WhatsApp so failures don't break the pipeline.

---

## 5. Data Model (new migration)

New tables (RLS enabled, no direct anon/authenticated policies; service-role access only):

```
whatsapp_identities
  id uuid pk
  user_id uuid references profiles(id) on delete cascade
  phone_e164 text not null unique
  wa_id text not null
  status text check in ('active','revoked') default 'active'
  opted_in_at timestamptz
  opted_out_at timestamptz
  created_at, updated_at
  unique (user_id) where status = 'active'   -- enforced via partial unique index

whatsapp_link_codes
  id uuid pk
  user_id uuid references profiles(id) on delete cascade
  code_hash text not null
  expires_at timestamptz not null
  used_at timestamptz
  attempts int default 0
  created_at

whatsapp_conversations
  id uuid pk
  identity_id uuid references whatsapp_identities(id) on delete cascade
  state text not null default 'idle'
  context jsonb not null default '{}'
  last_inbound_at timestamptz
  updated_at

whatsapp_messages
  id uuid pk
  identity_id uuid references whatsapp_identities(id) on delete set null
  wa_message_id text unique
  direction text check in ('inbound','outbound')
  message_type text
  body text
  media_id text
  status text
  metadata jsonb
  created_at timestamptz
  -- retention job prunes body/media after configurable window (e.g. 30-90 days)

whatsapp_outbound
  id uuid pk
  identity_id uuid references whatsapp_identities(id) on delete cascade
  kind text check in ('text','buttons')
  payload jsonb not null
  status text default 'queued' check in ('queued','sent','failed','dead')
  attempts int default 0
  next_attempt_at timestamptz default now()
  related_prescription_id uuid
  related_reminder_instance_id uuid
  created_at, updated_at
```

Also:
- Add `whatsapp` to any `reminder_deliveries.channel` check constraint only if/when outbound reminders are enabled (not v1).
- Optionally add `metadata jsonb` or use `source_type` on `prescriptions` if not already sufficient; do not break existing constraints. Confirm schema before migration.
- Indexes: `whatsapp_identities(phone_e164)`, `whatsapp_messages(wa_message_id)`, `whatsapp_outbound(status, next_attempt_at)`.

Existing tables reused: `profiles`, `patient_profiles`, `prescriptions`, `medications`, `reminder_schedules`, `reminder_instances`, `reminder_deliveries`, `reminder_intake_events`, `jobs`, `drug_catalog`, `drug_ingredients`, `drug_ingredient_map`, `interaction_rules`, `audit_logs`, passport shares.

---

## 6. API Routes & Code Layout

### New routes

```
apps/web/src/app/api/whatsapp/webhook/route.ts
  GET  — Meta webhook verification (hub.mode, hub.verify_token, hub.challenge)
  POST — inbound messages, button replies, delivery statuses

apps/web/src/app/api/patient/whatsapp/link-code/route.ts
  POST — session-authenticated; generate 6-digit link code (rate-limited)

apps/web/src/app/api/patient/whatsapp/route.ts
  GET    — connection status for current user
  DELETE — disconnect / revoke identity
```

### New library files

```
apps/web/src/lib/whatsapp/
  client.ts        # Graph API: sendText, sendButtons, downloadMedia, markRead
  signature.ts     # HMAC-SHA256 verification of X-Hub-Signature-256
  parser.ts        # Normalize webhook payloads (messages + statuses)
  outbound.ts      # Queue/send/retry outbound messages, status updates
  identity.ts      # Link code hashing/validation, lookup by phone, opt-in/out
  router.ts        # State machine + deterministic commands
  agent.ts         # Gemini function-calling loop (existing @google/genai)
  tools.ts         # Shared, user-scoped domain tools (Zod validated)
  copy.ts          # User-facing message templates/formatting
```

### Refactors to existing code

- Extract the Gemini tool implementations currently in `apps/web/src/app/api/patient/assistant/route.ts` into `lib/patient/assistant-tools.ts` (user-id scoped) so both the web assistant and WhatsApp agent call the same functions.
- Extract shared "update reminder times / timezone and rebuild schedules" logic from `app/api/patient/settings/route.ts` into a server helper reused by the WhatsApp router/tools.
- Extract the prescription draft confirmation logic from `app/api/prescriptions/[id]/draft/route.ts` into a server helper callable with a user id.
- Add WhatsApp source notification hook after OCR success in `lib/ocr/queue.ts` / `process-prescription.ts`.
- Add `WhatsAppConnectCard` to `apps/web/src/app/(patient)/patient/settings/page.tsx`.

### Environment variables (server-only)

```
WHATSAPP_ACCESS_TOKEN=
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_BUSINESS_ACCOUNT_ID=
WHATSAPP_APP_SECRET=
WHATSAPP_VERIFY_TOKEN=
WHATSAPP_GRAPH_VERSION=v22.0
WHATSAPP_BUSINESS_NUMBER=        # display/wa.me link only
```

Never expose these with `NEXT_PUBLIC_`. Use existing `createSupabaseAdminClient` only server-side.

---

## 7. Conversation Router & Agent Design

### Routing order

1. **Opt-out keywords** (`STOP`, `UNSUBSCRIBE`) → disable WhatsApp messaging for that identity.
2. **Link code** (`START <code>`) → link flow (allowed even when unlinked).
3. **Unlinked number** → generic linking instructions only.
4. **Active conversation state** (e.g. `awaiting_prescription_confirm`, `awaiting_edit_field`, `awaiting_share_confirm`) → state handler.
5. **Deterministic commands** (`HELP`, `TODAY`, `TAKEN`, `SNOOZE <n>`, `SKIP`, `SCHEDULE`, `MEDS`, `APPOINTMENTS`, `SHARES`, `CONFIRM`, `CANCEL`, etc.) → handler.
6. **Free-form text** → Gemini function-calling agent with allowlisted tools.
7. **Unrecognised** → help menu.

### Gemini agent tool allowlist (v1 + final)

Read tools:
- `get_today_medications` / `get_medication_list`
- `get_reminder_schedule`
- `get_upcoming_appointments`
- `list_share_links`
- `check_medication_interactions`
- `get_timeline_summary`
- `get_health_metrics_summary`

Write tools (with explicit confirmation for sensitive/destructive ones):
- `mark_dose_taken`
- `snooze_reminder`
- `skip_dose`
- `update_reminder_times` (mirrors assistant tool)
- `set_timezone`
- `update_medication` / `delete_medication`
- `create_appointment` / `cancel_appointment`
- `create_passport_share_link` (mirrors assistant tool)
- `revoke_share_link`
- `start_prescription_upload` (prompts for photo; actual media handled by webhook handler)
- `confirm_prescription_draft` / `cancel_prescription_draft`

Rules:
- Every tool validates with Zod and is scoped to the linked `user_id`.
- LLM never touches the DB directly and cannot invent new tools.
- Sensitive tools require a confirmation turn stored in conversation state.
- Conversation history sent to the model is trimmed; PHI kept minimal.
- Existing disclaimer behavior from the web assistant is preserved.

---

## 8. Free-Tier Constraints & Cost Guardrails

| Resource | Free-tier approach |
|---|---|
| WhatsApp Cloud API | Meta test number is free for development and can message up to 5 verified recipient numbers. User-initiated chats and replies within the 24-hour customer service window are free/service-priced on Cloud API; **no business-initiated templates in v1**. |
| Meta business verification | Free; required for a production number. Apply early. |
| Vercel | Existing Hobby plan; new routes are serverless functions. |
| Supabase | Existing free project; small new tables + message retention pruning. |
| Gemini | Existing API key / free-tier quota; cap tool-loop iterations and token usage. |
| Hosting workers | None — no separate worker, Redis, or LangGraph service. All processing in Next.js route/after() + existing cron recovery. |
| Storage | Existing private bucket; enforce image size limits and retention. |

**Cost guardrails:**
- Only react to inbound messages; never broadcast to users on WhatsApp.
- Keep outbound messages minimal and template-free (free-form inside the 24h window).
- Prune `whatsapp_messages.body`/media references on a schedule (e.g. cron job) to keep DB lean.
- Limit Gemini context to last N turns and max tool steps per message (e.g. 4).
- If/when WhatsApp reminders are desired later, they require approved templates and per-message Meta pricing — explicitly out of scope for the free v1.

---

## 9. Security, Privacy & Safety

- **Webhook security:** verify `X-Hub-Signature-256` HMAC-SHA256 against raw request body using `WHATSAPP_APP_SECRET`; reject invalid signatures; dedupe by `wa_message_id`.
- **Auth model:** WhatsApp phone is matched to a verified linked identity; all data access is scoped by that user id. Unlinked numbers get zero data access.
- **Link codes:** stored hashed, 10-minute expiry, single-use, max attempts, rate-limited per user/IP; never logged in plaintext.
- **Media handling:** download immediately (Meta URLs expire), verify MIME and size, sanitize images, store only in private bucket; signed URLs only where needed.
- **PHI minimization:** avoid putting sensitive medicine details in logs; trim conversation context; configurable retention for WhatsApp message bodies.
- **Audit:** link/unlink, prescription confirms, medication changes, share link create/revoke, opt-out events in `audit_logs`.
- **RLS:** new tables have RLS enabled with no permissive policies for anon/authenticated; all access via service role after auth checks.
- **Prompt injection:** treat all message text as untrusted; tools are allowlisted and argument-validated; no arbitrary URL fetch, SQL, or file access from the model.
- **Rate limits:** inbound messages per number, link attempts, image uploads, outbound sends.
- **Clinical safety:** interaction output is decision support with source and severity; no diagnosis; rx-required medicines are only recorded, not dispensed; advise clinician/pharmacist for changes.
- **DPDP / privacy:** add WhatsApp processing to the privacy policy; record consent/opt-in; support disconnect and data deletion requests. Do not send health details to unlinked users.
- **Opt-out:** `STOP` honored immediately; only `START` re-enables.

---

## 10. Implementation Phases & Acceptance Criteria

### Phase 0 — Meta setup & webhook echo (Day 1–2)

- [ ] Meta developer app + WhatsApp product + test number configured
- [ ] Webhook URL set with verify token; `GET` challenge works in production deployment
- [ ] `WHATSAPP_*` env vars added to Vercel (and `.env.local` locally)
- [ ] `POST` webhook verifies signature, logs parsed text message, replies with echo via Graph API
- [ ] Inbound message dedupe + outbound message logging in place

**Done when:** sending "hi" from a verified test phone gets an echo reply from the deployed app, and invalid signatures are rejected.

### Phase 1 — Identity, linking, DB migration (Day 3–5)

- [ ] Migration for `whatsapp_*` tables + RLS + indexes
- [ ] `POST /api/patient/whatsapp/link-code`, `GET/DELETE /api/patient/whatsapp`
- [ ] Settings "WhatsApp" card: connect, show code + `wa.me` link, connected status, disconnect
- [ ] `START <code>` links number; unlinked numbers get instructions; `STOP`/`START` opt-out handling
- [ ] Health/help text and tests

**Done when:** linking from Settings succeeds end-to-end, status persists, disconnect revokes access.

### Phase 2 — Deterministic commands & assistant tools (Day 6–9)

- [ ] Extract shared user-scoped assistant tools from `/api/patient/assistant`
- [ ] Commands: `HELP`, `TODAY`, `TAKEN`, `SNOOZE <n>`, `SKIP`, `SCHEDULE`, `MEDS`
- [ ] Conversation state table + state handlers
- [ ] Audit logging for mutations
- [ ] Gemini tool-calling router for free-form text with allowlisted tools
- [ ] Confirmation turns for sensitive actions

**Done when:** `TODAY`, `TAKEN`, `SNOOZE`, "move my evening reminder to 9pm", and "share my passport with Dr Mehta for 24h" all work from WhatsApp and reflect on the website.

### Phase 3 — Prescription upload → OCR → confirm → web update (Day 10–14)

- [ ] Download media from Meta, validate/sanitize, store in private bucket
- [ ] Create prescription record + enqueue existing OCR job + `after()` processing
- [ ] OCR completion hook queues WhatsApp draft summary
- [ ] `CONFIRM` / `EDIT` / `CANCEL` handling using shared draft-confirm helper
- [ ] Low-confidence/retake flow and terminal failure messaging
- [ ] Tests with real sample prescriptions

**Done when:** a prescription photo sent on WhatsApp appears as a confirmed prescription with medications and reminder schedules on the website after replying `CONFIRM`.

### Phase 4 — Final polish, hardening, deployment (Day 15–18)

- [ ] Rate limiting, retention pruning cron, error handling, monitoring/logging
- [ ] Remaining tools: appointments, medication edit/delete, share revoke, timeline, interaction questions
- [ ] Unit/integration tests; typecheck, lint, test, build
- [ ] Privacy policy/consent copy; ops runbook for Meta token/template/number issues
- [ ] Production number setup + business verification (if not already done)
- [ ] Commit/push and verify Vercel deployment

**Done when:** all listed capabilities work on the deployed production app, tests/build pass, and the Settings card shows accurate connection state.

---

## 11. Testing Plan

- **Unit:** signature verification, payload parsing, link-code hashing/expiry, command parsing, confirmation-state transitions, timezone/time updates.
- **Integration (mocked Graph API):** webhook → router → tool → DB; outbound send queue; media download → OCR enqueue; OCR complete → draft notification.
- **E2E/manual with Meta test number:** link flow, prescription photo, confirm/edit/cancel, dose commands, settings changes, share link creation, disconnect/opt-out.
- **Security:** invalid signature rejection, replay/duplicate message IDs, unlinked number gets no data, cross-user scoping.
- **Regression:** existing web assistant, settings, reminders, OCR, dashboard still pass prior tests.

Run from `apps/web`: `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd run test`, `npm.cmd run build`.

---

## 12. Deployment & Operations Runbook

1. Create Meta app → add WhatsApp product → get test number + temporary/permanent token.
2. Add env vars to Vercel Production/Preview and local `.env.local`.
3. Deploy; configure webhook callback URL `https://<production-domain>/api/whatsapp/webhook` and verify token; subscribe to `messages` field.
4. Add recipient test numbers to the Meta test number allowlist.
5. For production: add dedicated phone number, complete business verification, generate permanent System User token, update env vars, switch webhook.
6. Monitor: webhook error logs, outbound failures table, Graph API errors, OCR job status. Re-auth/rotate token if expired.

---

## 13. Future Extensions (post-v1)

- WhatsApp group chats via Meta Groups API (requires Official Business Account, 8 participants max, no interactive messages in groups)
- Business-initiated WhatsApp reminders via approved templates (Meta per-message pricing)
- Family member linking and caregiver access controls
- Prescription image quality guidance/voice-note transcription
- Pharmacy price comparison / local chemist order slips (separate project)
- Clinician/staff WhatsApp workflows with role-based access
- Rich WhatsApp Flows for forms (if required and available)

---

## 14. Definition of Done (final version)

A linked patient can, from a 1:1 WhatsApp chat alone:
1. Link and unlink their account safely.
2. Send a prescription photo, review OCR results, confirm/edit/cancel, and see medications + reminders on the website.
3. Mark doses taken, snooze, skip, and view today's medicines.
4. Change reminder times/timezone and see updated schedules on the website.
5. Manage medications and appointments, check interactions, and create/revoke Health Passport share links.
6. Receive clear help, privacy-safe error messages, and opt out at any time.

All of it runs on the existing Next.js + Supabase + Gemini stack with no paid orchestration services, passes typecheck/lint/tests/build, is deployed via `origin/main`, and is documented here for future maintenance.
