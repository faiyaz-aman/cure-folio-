Build a working MVP called Carefolio: a mobile-first prescription digitization
and patient record app with a staff portal. Real workflows, persistent
database, authorization enforced on the server — not a landing page or mocks.

STACK
Next.js (App Router), TypeScript, Tailwind CSS, Radix UI, TanStack Query.
Supabase for Postgres, Auth, and private Storage buckets, with row-level
security. Migrations as committed SQL files via the Supabase CLI.
A separate always-on Python worker (Docker) owns everything long-running:
PaddleOCR PP-OCRv5 + OpenCV on CPU, deterministic direction parsing, local
drug-name fuzzy matching, and the reminder dispatcher. The worker pulls work
from a Postgres jobs table using FOR UPDATE SKIP LOCKED, and ticks every
minute to claim and send due reminders. No Celery, no RabbitMQ, no hosted
LLM, no paid API, no GPU. English-language synthetic demo data.

Implement the worker protocol first: a job row has type, status, attempts,
started_at, a claim timestamp, and structured error output. Claiming is
atomic, retries are bounded, and a crash mid-job must not lose or duplicate
a reminder. Never run OCR inside a Next.js Route Handler or Server Action.

1. Upload and review prescriptions
   Patients upload JPEG/PNG photos. Validate MIME type, size and decoded
   dimensions, strip EXIF, and store the original in a private bucket.
   Show queued / processing / needs review / failed states, updated without
   a manual page refresh. Extract medication name, strength, prescribed dose
   and unit, route, frequency, duration and original directions. Keep
   strength separate from dose. Preserve raw OCR text, bounding boxes and
   per-field provenance. Matching suggests, never silently corrects; missing
   clinical fields stay blank and flagged. On desktop show the source image
   beside editable fields; on mobile make toggling between image and fields
   effortless. The review screen is the most polished screen in the app.
   Distinguish patient-reported entries from clinician-verified records.
   Only an authorized clinical reviewer can activate a scanned medication
   for reminders. Route ambiguous or incomplete directions to review, and
   never convert an as-needed instruction into fixed dose times.

2. Patient timeline and staff portal
   A chronological timeline of prescriptions, active and past medications,
   reminders and upcoming visits, each showing source, date, author and
   verification state. Roles: patient, clinician, scheduler, org admin.
   Staff access scoped to their organization and authorized patients.
   Schedulers see booking data — never prescription scans or medication
   history. Enforce this in RLS policies, and test the policies directly.
   Define each helper as a security-definer function with a fixed search_path
   rather than recursive policy expressions. Next.js clients must be scoped
   to the signed-in user so RLS applies; any service-role usage stays server
   only. Scan images are served only via short-lived signed URLs issued
   after an authorization check. Log access, edits, approvals and grants.
   Appointments can be booked, rescheduled and cancelled, and two concurrent
   requests must not double-book a clinician — enforce that with a database
   constraint, not application logic.

3. Reminders and interaction warnings
   Store reminder schedules with the patient's IANA time zone and immutable
   delivery records. Supersede pending reminders when a prescription or
   appointment changes. Deduplicate sends across retries. Test daylight
   saving transitions. Lock-screen text stays generic. Optional Web Push
   via VAPID; the in-app reminder list is the reliable channel.
   Build a versioned importer for interaction rules with ingredient IDs,
   severity, source, review status and review date. Check confirmed
   ingredients only; if an ingredient can't be mapped, report incomplete
   coverage. Always distinguish "potential interaction found", "no match in
   this dataset", and "unable to check". Live warnings ship off by default;
   synthetic rules sit behind a clearly labeled demo mode. Never advise a
   patient to start, stop or change a medication.

4. Worker deployment
   One Docker Compose service for the worker, plus a documented local path
   for running it beside `next dev`. It must not require a GPU and must
   survive restarts. Keep a health endpoint and structured logs that contain
   no patient data — no names, no scan text, no image paths.

DESIGN DIRECTION
Feel like a well-designed clinic portal, not an AI dashboard. Warm white
surfaces, ink-blue text, muted teal for primary actions, amber and red
reserved for meaningful status. One readable typeface, thin dividers,
generous spacing, restrained corners. No gradients, glass effects,
decorative illustrations, hero banners, or card grids where a list would do.

Patient home leads with "Today", then the next reminder and upcoming visit,
with "Scan prescription" as the single primary action. Staff portal leads
with "Review queue" and "Schedule" as compact tables with real labels.
Design empty, loading, error and permission-denied states. Target WCAG 2.2 AA
with keyboard navigation, visible focus and announced status changes.

DELIVERY AND ACCEPTANCE
Runnable code, SQL migrations, a seed command generating synthetic records,
environment template, and clear local startup for app + worker. Automated
tests for: cross-patient and cross-organization denial, denied direct
Storage access, failed and low-confidence OCR, unresolved fields, duplicate
reminder prevention, superseded reminders after an edit, concurrent
appointment booking, and worker crash recovery.

Prove one flow end to end: synthetic scan → draft → clinician approval →
patient timeline → one delivered reminder. Provide a small labeled OCR
evaluation set and report exact field accuracy for printed and handwritten
samples separately, counting unresolved fields rather than hiding them.
Never put real patient data in fixtures, logs, analytics or service-worker
caches. Do not claim clinical validation or regulatory compliance; document
what must be reviewed before any real-patient pilot.
