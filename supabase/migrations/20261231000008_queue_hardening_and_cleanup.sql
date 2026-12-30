-- =============================================================================
-- Migration 008: Queue hardening, OCR job claim-by-id & provider cleanup
--
-- 1. The Postgres-backed jobs queue is used by Next.js Route Handlers for
--    prescription OCR (enqueue on upload, best-effort processing via `after()`,
--    and cron recovery). Legacy Python-worker job types are removed.
-- 2. `claim_job_by_id` lets a Route Handler claim one specific queued job for
--    post-response processing without scanning the whole queue.
-- 3. Strava was never implemented; only Google Fit is a supported provider.
-- =============================================================================

-- 1) Restrict the job queue to prescription OCR only.
DELETE FROM public.jobs WHERE type <> 'ocr_prescription';
ALTER TABLE public.jobs DROP CONSTRAINT IF EXISTS jobs_type_check;
ALTER TABLE public.jobs
  ADD CONSTRAINT jobs_type_check CHECK (type IN ('ocr_prescription'));

-- 2) Atomically claim one specific queued job (used by Next.js `after()`).
CREATE OR REPLACE FUNCTION public.claim_job_by_id(
  p_job_id uuid,
  p_worker_id text,
  p_lease_seconds integer DEFAULT 300
)
RETURNS SETOF public.jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RETURN QUERY
  UPDATE public.jobs AS j
  SET
    status = 'processing',
    attempts = j.attempts + 1,
    started_at = COALESCE(j.started_at, now()),
    claimed_at = now(),
    claim_expires_at = now() + make_interval(secs => p_lease_seconds),
    worker_id = p_worker_id,
    updated_at = now()
  WHERE j.id = p_job_id
    AND j.status = 'queued'
    AND j.run_after <= now()
  RETURNING j.*;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_job_by_id(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_job_by_id(uuid, text, integer) TO service_role;

-- 3) Remove unsupported Strava provider rows/constraints (Google Fit only).
DELETE FROM public.health_daily_metrics WHERE provider <> 'google_fit';
DELETE FROM public.health_connections WHERE provider <> 'google_fit';

ALTER TABLE public.health_connections
  DROP CONSTRAINT IF EXISTS health_connections_provider_check;
ALTER TABLE public.health_connections
  ADD CONSTRAINT health_connections_provider_check CHECK (provider IN ('google_fit'));

ALTER TABLE public.health_daily_metrics
  DROP CONSTRAINT IF EXISTS health_daily_metrics_provider_check;
ALTER TABLE public.health_daily_metrics
  ADD CONSTRAINT health_daily_metrics_provider_check CHECK (provider IN ('google_fit'));
