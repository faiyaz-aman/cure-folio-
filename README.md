# Carefolio

Mobile-first prescription digitization and patient record MVP with a role-scoped staff portal.

> **Demo / Safety Notice:** English-language **synthetic demo data only**. This project does **not** claim clinical validation or regulatory compliance. Never place real patient data in fixtures, logs, analytics, or service-worker caches.

## Architecture

- **Web App & Server Processing (`apps/web/`):** Next.js (App Router), TypeScript (strict), Tailwind CSS, Radix UI, TanStack Query, Zod.
  - **OCR & Parsing:** `POST /api/prescriptions` uploads + enqueues a job in Postgres (`jobs`) and returns `202`; OCR runs after the response via `@google/genai` (`gemini-2.5-flash`, or Vertex AI when `GEMINI_USE_VERTEX_AI=true`) with Structured Outputs (`responseSchema`). `GET`/`POST /api/cron/ocr` recovers stuck/queued jobs (expired leases, interrupted requests). `POST /api/prescriptions/[id]/ocr` enqueues a retry.
  - **Reminders Cron:** `GET`/`POST /api/cron/reminders` (protected by `Authorization: Bearer <CRON_SECRET>` or `x-cron-secret`) performs the rolling 7-day reminder expansion top-up and dispatches due reminders (in-app + optional generic VAPID Web Push). `GET`/`POST /api/cron/ocr` recovers stuck OCR jobs. Because Vercel Hobby accounts only allow once-per-day crons, schedule both endpoints with **Supabase Cron** (`pg_cron` + `pg_net`, free): `/api/cron/reminders` every minute and `/api/cron/ocr` every 5 minutes. On Vercel Pro you may instead add `crons` to `apps/web/vercel.json`.
  - **WhatsApp 1:1 Agent:** optional WhatsApp Cloud API integration (1:1 chats only, reactive replies, free-tier friendly, no LangGraph). Patients link their number from Settings → WhatsApp with a single-use 6-digit code (`START <code>`) and can message commands (`TODAY`, `TAKEN`, `SNOOZE 10`, `SKIP`, `MEDS`, `SCHEDULE`, `APPOINTMENTS`, `SHARES`, `LABS`, `CONFIRM`/`EDIT`/`CANCEL`, `HELP`, `STOP`) or send a prescription photo. The webhook (`GET`/`POST /api/whatsapp/webhook`) verifies Meta's HMAC signature, dedupes via `whatsapp_messages.wa_message_id`, and processes replies after returning `200`. `GET`/`POST /api/cron/whatsapp` (same cron auth) drains the outbound queue, expires/prunes WhatsApp data, and recovers OCR jobs. See `docs/WHATSAPP_AGENT.md` and `.env.example` for `WHATSAPP_*` variables, and schedule `/api/cron/whatsapp` every minute with Supabase Cron alongside the other cron endpoints.
  - **Role Guards:** `/staff` and `/patient` layouts enforce DB-backed staff vs. patient access server-side (middleware checks session presence); `/` redirects signed-in users to their role home.
- **Database / Auth / Storage (`supabase/`):** Supabase PostgreSQL, Auth, private Storage bucket (`prescription-scans`), Row-Level Security (RLS), committed SQL migrations. WhatsApp tables (`whatsapp_identities`, `whatsapp_link_codes`, `whatsapp_conversations`, `whatsapp_messages`, `whatsapp_outbound`) are RLS-enabled and accessible only with the server-side service role.

### WhatsApp Setup Notes

- Create a Meta developer app with the WhatsApp product, point the webhook at `https://<your-domain>/api/whatsapp/webhook`, and subscribe to the `messages` field using the same verify token as `WHATSAPP_VERIFY_TOKEN`.
- Fill in `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, and optionally `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_BUSINESS_NUMBER`, `WHATSAPP_GRAPH_VERSION`, `WHATSAPP_RETENTION_DAYS`, and `NEXT_PUBLIC_APP_URL`.
- The integration does not use business-initiated paid templates. Replies are only sent in response to messages from linked patients; OCR draft summaries are queued only after the patient sends a prescription image.
- WhatsApp is not a substitute for emergency care. Patients can reply `STOP` to opt out or disconnect from Settings → WhatsApp at any time.

## Local Web Commands

```powershell
cd apps/web
npm.cmd install
npm.cmd run dev          # Starts Next.js dev server at http://localhost:3000
npm.cmd run typecheck    # TypeScript strict check (tsc --noEmit)
npm.cmd run lint         # ESLint check
npm.cmd run test         # Vitest unit/component tests
npm.cmd run build        # Production build verification
```
