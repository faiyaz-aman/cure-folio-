-- =============================================================================
-- Carefolio Migration 001: Extensions, Core Schema & Data Integrity Constraints
-- Authoritative spec: docs/master-prompt.md & docs/IMPLEMENTATION_PLAN.md
-- Synthetic English demo MVP — no clinical validation or regulatory claim.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- -----------------------------------------------------------------------------
-- 1. Helper for updated_at timestamps
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. Organizations, Profiles, Roles & Patient Authorization Grants
-- -----------------------------------------------------------------------------
CREATE TABLE public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) > 0),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL CHECK (char_length(trim(full_name)) > 0),
  timezone text NOT NULL DEFAULT 'UTC',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.org_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('clinician', 'scheduler', 'org_admin')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, user_id, role)
);

CREATE TABLE public.patient_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  home_org_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  display_name text NOT NULL CHECK (char_length(trim(display_name)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_patient_profiles_updated_at
  BEFORE UPDATE ON public.patient_profiles
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Explicit patient <-> org/clinician authorization grants (no ambient staff access).
CREATE TABLE public.patient_authorizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  clinician_user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN ('clinical', 'schedule')),
  granted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  UNIQUE (patient_id, org_id, clinician_user_id, scope)
);

CREATE INDEX idx_patient_auth_lookup
  ON public.patient_authorizations (patient_id, org_id, scope)
  WHERE revoked_at IS NULL;

-- -----------------------------------------------------------------------------
-- 3. Local Drug Catalog & Ingredients (for fuzzy suggestions & interaction checks)
-- -----------------------------------------------------------------------------
CREATE TABLE public.drug_ingredients (
  id text PRIMARY KEY,
  name text NOT NULL UNIQUE,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.drug_catalog (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  canonical_name text NOT NULL UNIQUE,
  aliases text[] NOT NULL DEFAULT '{}',
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.drug_ingredient_map (
  drug_id uuid NOT NULL REFERENCES public.drug_catalog(id) ON DELETE CASCADE,
  ingredient_id text NOT NULL REFERENCES public.drug_ingredients(id) ON DELETE RESTRICT,
  PRIMARY KEY (drug_id, ingredient_id)
);

-- -----------------------------------------------------------------------------
-- 4. Prescriptions, Raw OCR Output & Structured Medications
-- -----------------------------------------------------------------------------
CREATE TABLE public.prescriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  uploaded_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reference_code text,
  scan_type text CHECK (scan_type IN ('printed', 'handwritten', 'unknown')) DEFAULT 'unknown',
  storage_path text NOT NULL UNIQUE,
  mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png')),
  byte_size integer NOT NULL CHECK (byte_size > 0 AND byte_size <= 10485760),
  width_px integer NOT NULL CHECK (width_px > 0 AND width_px <= 12000),
  height_px integer NOT NULL CHECK (height_px > 0 AND height_px <= 12000),
  sha256_hex text NOT NULL,
  exif_stripped boolean NOT NULL DEFAULT true CHECK (exif_stripped = true),
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'processing', 'needs_review', 'approved', 'failed')),
  source_type text NOT NULL DEFAULT 'ocr_draft'
    CHECK (source_type IN ('ocr_draft', 'patient_reported', 'clinician_verified')),
  verification_state text NOT NULL DEFAULT 'unverified'
    CHECK (verification_state IN ('unverified', 'clinician_verified')),
  verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  verified_at timestamptz,
  failure_code text,
  failure_detail jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_prescriptions_patient_created ON public.prescriptions (patient_id, created_at DESC);
CREATE INDEX idx_prescriptions_org_status ON public.prescriptions (org_id, status, created_at DESC);

CREATE TRIGGER trg_prescriptions_updated_at
  BEFORE UPDATE ON public.prescriptions
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.ocr_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prescription_id uuid NOT NULL UNIQUE REFERENCES public.prescriptions(id) ON DELETE CASCADE,
  engine_version text NOT NULL,
  raw_text text NOT NULL,
  boxes jsonb NOT NULL DEFAULT '[]'::jsonb,
  field_provenance jsonb NOT NULL DEFAULT '{}'::jsonb,
  mean_confidence numeric(4,3) CHECK (mean_confidence IS NULL OR (mean_confidence >= 0 AND mean_confidence <= 1)),
  unresolved_field_count integer NOT NULL DEFAULT 0 CHECK (unresolved_field_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.medications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  prescription_id uuid REFERENCES public.prescriptions(id) ON DELETE SET NULL,
  medication_name text,
  catalog_drug_id uuid REFERENCES public.drug_catalog(id) ON DELETE SET NULL,
  fuzzy_suggestions jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- Strength strictly separate from prescribed dose
  strength_value text,
  strength_unit text,
  dose_value text,
  dose_unit text,
  route text,
  frequency text,
  duration_text text,
  original_directions text,
  is_prn boolean NOT NULL DEFAULT false,
  flagged_fields text[] NOT NULL DEFAULT '{}',
  provenance jsonb NOT NULL DEFAULT '{}'::jsonb,
  source_type text NOT NULL DEFAULT 'ocr_draft'
    CHECK (source_type IN ('ocr_draft', 'patient_reported', 'clinician_verified')),
  verification_state text NOT NULL DEFAULT 'unverified'
    CHECK (verification_state IN ('unverified', 'clinician_verified')),
  active_for_reminders boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  author_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Hard safety invariants enforced in Postgres:
  CONSTRAINT chk_reminders_require_clinician_verified
    CHECK (NOT (active_for_reminders AND verification_state <> 'clinician_verified')),
  CONSTRAINT chk_prn_never_fixed_reminders
    CHECK (NOT (active_for_reminders AND is_prn))
);

CREATE INDEX idx_medications_patient ON public.medications (patient_id, created_at DESC);

CREATE TRIGGER trg_medications_updated_at
  BEFORE UPDATE ON public.medications
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- -----------------------------------------------------------------------------
-- 5. Appointments (Database-enforced double-booking prevention)
-- -----------------------------------------------------------------------------
CREATE TABLE public.appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  clinician_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  room_label text,
  time_range tstzrange NOT NULL,
  status text NOT NULL DEFAULT 'booked'
    CHECK (status IN ('booked', 'confirmed', 'cancelled', 'completed')),
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_appointment_nonempty_range CHECK (NOT isempty(time_range) AND lower(time_range) < upper(time_range)),
  -- Concurrent requests cannot double-book the same clinician:
  CONSTRAINT excl_no_clinician_double_booking
    EXCLUDE USING gist (
      clinician_user_id WITH =,
      time_range WITH &&
    )
    WHERE (status IN ('booked', 'confirmed'))
);

CREATE INDEX idx_appointments_org_time ON public.appointments (org_id, lower(time_range));
CREATE INDEX idx_appointments_patient_time ON public.appointments (patient_id, lower(time_range));

CREATE TRIGGER trg_appointments_updated_at
  BEFORE UPDATE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- -----------------------------------------------------------------------------
-- 6. Reminders, Immutable Deliveries & Optional Intake Log
-- -----------------------------------------------------------------------------
CREATE TABLE public.reminder_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  medication_id uuid REFERENCES public.medications(id) ON DELETE CASCADE,
  appointment_id uuid REFERENCES public.appointments(id) ON DELETE CASCADE,
  timezone text NOT NULL,
  local_times time[] NOT NULL DEFAULT '{}',
  lead_minutes integer CHECK (lead_minutes IS NULL OR lead_minutes >= 0),
  starts_on date NOT NULL DEFAULT current_date,
  ends_on date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'superseded')),
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_schedule_target CHECK (
    (medication_id IS NOT NULL AND appointment_id IS NULL) OR
    (medication_id IS NULL AND appointment_id IS NOT NULL)
  )
);

CREATE TRIGGER trg_reminder_schedules_updated_at
  BEFORE UPDATE ON public.reminder_schedules
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.reminder_instances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  schedule_id uuid NOT NULL REFERENCES public.reminder_schedules(id) ON DELETE CASCADE,
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  local_occurrence_key text NOT NULL,
  due_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'claimed', 'sent', 'superseded', 'failed')),
  claimed_at timestamptz,
  claim_expires_at timestamptz,
  worker_id text,
  superseded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (schedule_id, local_occurrence_key)
);

CREATE INDEX idx_reminder_instances_due
  ON public.reminder_instances (due_at)
  WHERE status = 'pending';

-- Immutable append-only delivery log with retry deduplication
CREATE TABLE public.reminder_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reminder_instance_id uuid NOT NULL REFERENCES public.reminder_instances(id) ON DELETE RESTRICT,
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  channel text NOT NULL CHECK (channel IN ('in_app', 'web_push')),
  payload_summary text NOT NULL DEFAULT 'You have a Carefolio reminder',
  delivered_at timestamptz NOT NULL DEFAULT now(),
  idempotency_key text NOT NULL UNIQUE,
  UNIQUE (reminder_instance_id, channel)
);

-- Separate optional patient-confirmed intake events (never mutates reminder_deliveries)
CREATE TABLE public.reminder_intake_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reminder_instance_id uuid NOT NULL REFERENCES public.reminder_instances(id) ON DELETE CASCADE,
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reminder_instance_id, patient_id)
);

CREATE TABLE public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth_secret text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 7. Versioned Interaction Rules & 3-State Evaluation Results
-- -----------------------------------------------------------------------------
CREATE TABLE public.interaction_rule_sets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version text NOT NULL UNIQUE,
  source text NOT NULL,
  is_demo boolean NOT NULL DEFAULT true,
  review_status text NOT NULL CHECK (review_status IN ('draft', 'reviewed', 'retired')),
  reviewed_at date,
  imported_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.interaction_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_set_id uuid NOT NULL REFERENCES public.interaction_rule_sets(id) ON DELETE CASCADE,
  ingredient_a_id text NOT NULL REFERENCES public.drug_ingredients(id) ON DELETE RESTRICT,
  ingredient_b_id text NOT NULL REFERENCES public.drug_ingredients(id) ON DELETE RESTRICT,
  severity text NOT NULL CHECK (severity IN ('informational', 'moderate', 'major')),
  summary text NOT NULL,
  review_status text NOT NULL CHECK (review_status IN ('draft', 'reviewed')),
  reviewed_at date,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ingredient_a_id < ingredient_b_id),
  UNIQUE (rule_set_id, ingredient_a_id, ingredient_b_id)
);

CREATE TABLE public.interaction_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  rule_set_id uuid REFERENCES public.interaction_rule_sets(id) ON DELETE SET NULL,
  status text NOT NULL CHECK (
    status IN ('potential_interaction_found', 'no_match_in_dataset', 'unable_to_check')
  ),
  confirmed_ingredient_ids text[] NOT NULL DEFAULT '{}',
  unmapped_ingredients text[] NOT NULL DEFAULT '{}',
  coverage_complete boolean NOT NULL DEFAULT false,
  is_demo boolean NOT NULL DEFAULT true,
  summary text NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 8. Worker Job Queue (PostgreSQL-backed, FOR UPDATE SKIP LOCKED)
-- -----------------------------------------------------------------------------
CREATE TABLE public.jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL CHECK (
    type IN ('ocr_prescription', 'expand_reminders', 'import_interaction_rules')
  ),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'processing', 'succeeded', 'failed', 'dead_letter')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 3 CHECK (max_attempts >= 1 AND max_attempts <= 10),
  run_after timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  claimed_at timestamptz,
  claim_expires_at timestamptz,
  worker_id text,
  finished_at timestamptz,
  error jsonb,
  idempotency_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_jobs_claimable
  ON public.jobs (run_after, created_at)
  WHERE status = 'queued';

CREATE INDEX idx_jobs_expired_lease
  ON public.jobs (claim_expires_at)
  WHERE status = 'processing';

CREATE TRIGGER trg_jobs_updated_at
  BEFORE UPDATE ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- -----------------------------------------------------------------------------
-- 9. Immutable Audit Logs (PHI-free metadata only)
-- -----------------------------------------------------------------------------
CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  actor_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role text,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text,
  outcome text NOT NULL CHECK (outcome IN ('allowed', 'denied')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_logs_org_created ON public.audit_logs (org_id, created_at DESC);

-- Prevent UPDATE/DELETE on immutable tables
CREATE OR REPLACE FUNCTION public.prevent_row_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Table % is immutable and does not allow %', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_row_mutation();

CREATE TRIGGER trg_reminder_deliveries_immutable
  BEFORE UPDATE OR DELETE ON public.reminder_deliveries
  FOR EACH ROW EXECUTE FUNCTION public.prevent_row_mutation();
