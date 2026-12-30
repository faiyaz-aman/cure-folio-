# Carefolio

Mobile-first prescription digitization and patient record MVP with a role-scoped staff portal.

> **Demo / Safety Notice:** English-language **synthetic demo data only**. This project does **not** claim clinical validation or regulatory compliance. Never place real patient data in fixtures, logs, analytics, or service-worker caches.

## Architecture

- **Web App & Server Processing (`apps/web/`):** Next.js (App Router), TypeScript (strict), Tailwind CSS, Radix UI, TanStack Query, Zod.
  - **OCR & Parsing:** `POST /api/prescriptions` uploads + enqueues a job in Postgres (`jobs`) and returns `202`; OCR runs after the response via `@google/genai` (`gemini-2.5-flash`, or Vertex AI when `GEMINI_USE_VERTEX_AI=true`) with Structured Outputs (`responseSchema`). `GET`/`POST /api/cron/ocr` recovers stuck/queued jobs (expired leases, interrupted requests). `POST /api/prescriptions/[id]/ocr` enqueues a retry.
  - **Reminders Cron:** `GET`/`POST /api/cron/reminders` (protected by `Authorization: Bearer <CRON_SECRET>` or `x-cron-secret`) performs the rolling 7-day reminder expansion top-up and dispatches due reminders (in-app + optional generic VAPID Web Push). `GET`/`POST /api/cron/ocr` recovers stuck OCR jobs. Because Vercel Hobby accounts only allow once-per-day crons, schedule both endpoints with **Supabase Cron** (`pg_cron` + `pg_net`, free): `/api/cron/reminders` every minute and `/api/cron/ocr` every 5 minutes. On Vercel Pro you may instead add `crons` to `apps/web/vercel.json`.
  - **Role Guards:** `/staff` and `/patient` layouts enforce DB-backed staff vs. patient access server-side (middleware checks session presence); `/` redirects signed-in users to their role home.
- **Database / Auth / Storage (`supabase/`):** Supabase PostgreSQL, Auth, private Storage bucket (`prescription-scans`), Row-Level Security (RLS), committed SQL migrations.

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
