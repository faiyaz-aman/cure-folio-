-- =============================================================================
-- Carefolio Migration 003: Atomic Worker Protocol (FOR UPDATE SKIP LOCKED)
-- Used by the standalone CPU-only Python worker (no Celery/RabbitMQ/Redis).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.claim_next_job(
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
  WHERE j.id = (
    SELECT q.id
    FROM public.jobs AS q
    WHERE (q.status = 'queued' AND q.run_after <= now())
       OR (q.status = 'processing' AND q.claim_expires_at < now())
    ORDER BY q.run_after ASC, q.created_at ASC
    FOR UPDATE SKIP LOCKED
    LIMIT 1
  )
  RETURNING j.*;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_job(p_job_id uuid, p_worker_id text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.jobs
  SET
    status = 'succeeded',
    finished_at = now(),
    claim_expires_at = NULL,
    updated_at = now()
  WHERE id = p_job_id
    AND worker_id = p_worker_id
    AND status = 'processing';
END;
$$;

CREATE OR REPLACE FUNCTION public.fail_job(
  p_job_id uuid,
  p_worker_id text,
  p_error jsonb,
  p_retry_delay_seconds integer DEFAULT 30
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_attempts integer;
  v_max_attempts integer;
  v_next_status text;
BEGIN
  SELECT attempts, max_attempts
    INTO v_attempts, v_max_attempts
  FROM public.jobs
  WHERE id = p_job_id
    AND worker_id = p_worker_id
    AND status = 'processing'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN 'not_claimed';
  END IF;

  IF v_attempts >= v_max_attempts THEN
    v_next_status := 'dead_letter';
    UPDATE public.jobs
    SET
      status = 'dead_letter',
      error = p_error,
      finished_at = now(),
      claim_expires_at = NULL,
      updated_at = now()
    WHERE id = p_job_id;
  ELSE
    v_next_status := 'queued';
    UPDATE public.jobs
    SET
      status = 'queued',
      error = p_error,
      run_after = now() + make_interval(secs => p_retry_delay_seconds * v_attempts),
      claim_expires_at = NULL,
      updated_at = now()
    WHERE id = p_job_id;
  END IF;

  RETURN v_next_status;
END;
$$;

-- Atomically supersede pending reminder instances when a prescription/appointment changes.
CREATE OR REPLACE FUNCTION public.supersede_pending_reminders(
  p_schedule_id uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count integer;
BEGIN
  UPDATE public.reminder_instances
  SET
    status = 'superseded',
    superseded_at = now()
  WHERE schedule_id = p_schedule_id
    AND status = 'pending';

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- Worker queue functions MUST NEVER be callable by browser clients.
REVOKE ALL ON FUNCTION public.claim_next_job(text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_job(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fail_job(uuid, text, jsonb, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.supersede_pending_reminders(uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.claim_next_job(text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_job(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.fail_job(uuid, text, jsonb, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.supersede_pending_reminders(uuid) TO service_role;
