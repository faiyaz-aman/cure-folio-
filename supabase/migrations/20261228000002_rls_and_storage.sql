-- =============================================================================
-- Carefolio Migration 002: SECURITY DEFINER Helpers, RLS & Private Storage
-- Every helper uses a FIXED search_path to prevent recursive policy expressions
-- and search_path hijacking.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. SECURITY DEFINER Authorization Helpers (fixed search_path)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_org_member(p_org_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.org_memberships m
    WHERE m.org_id = p_org_id
      AND m.user_id = auth.uid()
      AND m.active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.has_org_role(p_org_id uuid, p_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.org_memberships m
    WHERE m.org_id = p_org_id
      AND m.user_id = auth.uid()
      AND m.active = true
      AND m.role = ANY (p_roles)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_patient_owner(p_patient_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.patient_profiles pp
    WHERE pp.id = p_patient_id
      AND pp.user_id = auth.uid()
  );
$$;

-- Clinical read access: patient owner OR authorized clinician in same org.
-- Schedulers are ALWAYS denied (returns false).
CREATE OR REPLACE FUNCTION public.can_view_patient_clinical(p_patient_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    public.is_patient_owner(p_patient_id)
    OR EXISTS (
      SELECT 1
      FROM public.patient_authorizations pa
      JOIN public.org_memberships m
        ON m.org_id = pa.org_id
       AND m.user_id = auth.uid()
       AND m.active = true
       AND m.role = 'clinician'
      WHERE pa.patient_id = p_patient_id
        AND pa.scope = 'clinical'
        AND pa.revoked_at IS NULL
        AND (pa.clinician_user_id IS NULL OR pa.clinician_user_id = auth.uid())
    );
$$;

CREATE OR REPLACE FUNCTION public.can_review_patient_in_org(p_patient_id uuid, p_org_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.patient_authorizations pa
    JOIN public.org_memberships m
      ON m.org_id = pa.org_id
     AND m.user_id = auth.uid()
     AND m.active = true
     AND m.role = 'clinician'
    WHERE pa.patient_id = p_patient_id
      AND pa.org_id = p_org_id
      AND pa.scope = 'clinical'
      AND pa.revoked_at IS NULL
      AND (pa.clinician_user_id IS NULL OR pa.clinician_user_id = auth.uid())
  );
$$;

CREATE OR REPLACE FUNCTION public.can_manage_patient_schedule(p_patient_id uuid, p_org_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    public.is_patient_owner(p_patient_id)
    OR (
      public.has_org_role(p_org_id, ARRAY['scheduler', 'clinician', 'org_admin'])
      AND EXISTS (
        SELECT 1
        FROM public.patient_authorizations pa
        WHERE pa.patient_id = p_patient_id
          AND pa.org_id = p_org_id
          AND pa.scope IN ('schedule', 'clinical')
          AND pa.revoked_at IS NULL
      )
    );
$$;

-- Restrict execute permissions cleanly
REVOKE ALL ON FUNCTION public.is_org_member(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.has_org_role(uuid, text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_patient_owner(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_view_patient_clinical(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_review_patient_in_org(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_manage_patient_schedule(uuid, uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.is_org_member(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_org_role(uuid, text[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_patient_owner(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_view_patient_clinical(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_review_patient_in_org(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_manage_patient_schedule(uuid, uuid) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Enable RLS on ALL public tables
-- -----------------------------------------------------------------------------
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_authorizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.drug_ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.drug_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.drug_ingredient_map ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prescriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ocr_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reminder_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reminder_instances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reminder_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reminder_intake_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interaction_rule_sets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interaction_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interaction_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Organizations
CREATE POLICY orgs_select_member_or_patient ON public.organizations
  FOR SELECT TO authenticated
  USING (
    public.is_org_member(id)
    OR EXISTS (
      SELECT 1 FROM public.patient_profiles pp
      WHERE pp.user_id = auth.uid() AND pp.home_org_id = organizations.id
    )
  );

-- Profiles
CREATE POLICY profiles_select_self ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid());

CREATE POLICY profiles_update_self ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- Org memberships
CREATE POLICY memberships_select_self_or_admin ON public.org_memberships
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_org_role(org_id, ARRAY['org_admin'])
  );

CREATE POLICY memberships_manage_admin ON public.org_memberships
  FOR ALL TO authenticated
  USING (public.has_org_role(org_id, ARRAY['org_admin']))
  WITH CHECK (public.has_org_role(org_id, ARRAY['org_admin']));

-- Patient profiles
CREATE POLICY patient_profiles_select_owner_or_staff ON public.patient_profiles
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.can_view_patient_clinical(id)
    OR (
      home_org_id IS NOT NULL
      AND public.has_org_role(home_org_id, ARRAY['scheduler', 'org_admin'])
    )
  );

-- Patient authorizations
CREATE POLICY patient_auth_select_owner_or_admin ON public.patient_authorizations
  FOR SELECT TO authenticated
  USING (
    public.is_patient_owner(patient_id)
    OR public.has_org_role(org_id, ARRAY['org_admin'])
    OR clinician_user_id = auth.uid()
  );

CREATE POLICY patient_auth_manage_owner_or_admin ON public.patient_authorizations
  FOR ALL TO authenticated
  USING (
    public.is_patient_owner(patient_id)
    OR public.has_org_role(org_id, ARRAY['org_admin'])
  )
  WITH CHECK (
    public.is_patient_owner(patient_id)
    OR public.has_org_role(org_id, ARRAY['org_admin'])
  );

-- Reference drug catalog & demo rule sets (read-only to authenticated users)
CREATE POLICY drug_ingredients_read ON public.drug_ingredients
  FOR SELECT TO authenticated USING (true);
CREATE POLICY drug_catalog_read ON public.drug_catalog
  FOR SELECT TO authenticated USING (true);
CREATE POLICY drug_ingredient_map_read ON public.drug_ingredient_map
  FOR SELECT TO authenticated USING (true);
CREATE POLICY interaction_rule_sets_read ON public.interaction_rule_sets
  FOR SELECT TO authenticated USING (true);
CREATE POLICY interaction_rules_read ON public.interaction_rules
  FOR SELECT TO authenticated USING (true);

-- Prescriptions (SCHEDULER STRICTLY DENIED!)
CREATE POLICY prescriptions_select_clinical ON public.prescriptions
  FOR SELECT TO authenticated
  USING (
    public.is_patient_owner(patient_id)
    OR public.can_review_patient_in_org(patient_id, org_id)
  );

CREATE POLICY prescriptions_insert_patient_owner ON public.prescriptions
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_patient_owner(patient_id)
    AND uploaded_by = auth.uid()
    AND verification_state = 'unverified'
    AND source_type IN ('ocr_draft', 'patient_reported')
    AND status = 'queued'
  );

CREATE POLICY prescriptions_update_clinician ON public.prescriptions
  FOR UPDATE TO authenticated
  USING (public.can_review_patient_in_org(patient_id, org_id))
  WITH CHECK (public.can_review_patient_in_org(patient_id, org_id));

-- OCR results (SCHEDULER STRICTLY DENIED!)
CREATE POLICY ocr_results_select_clinical ON public.ocr_results
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.prescriptions p
      WHERE p.id = ocr_results.prescription_id
        AND (
          public.is_patient_owner(p.patient_id)
          OR public.can_review_patient_in_org(p.patient_id, p.org_id)
        )
    )
  );

-- Medications (SCHEDULER STRICTLY DENIED!)
CREATE POLICY medications_select_clinical ON public.medications
  FOR SELECT TO authenticated
  USING (
    public.is_patient_owner(patient_id)
    OR public.can_review_patient_in_org(patient_id, org_id)
  );

CREATE POLICY medications_insert_patient_reported ON public.medications
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_patient_owner(patient_id)
    AND source_type = 'patient_reported'
    AND verification_state = 'unverified'
    AND active_for_reminders = false
  );

CREATE POLICY medications_update_patient_draft ON public.medications
  FOR UPDATE TO authenticated
  USING (
    public.is_patient_owner(patient_id)
    AND verification_state = 'unverified'
  )
  WITH CHECK (
    public.is_patient_owner(patient_id)
    AND source_type IN ('ocr_draft', 'patient_reported')
    AND verification_state = 'unverified'
    AND active_for_reminders = false
  );

CREATE POLICY medications_manage_clinician ON public.medications
  FOR ALL TO authenticated
  USING (public.can_review_patient_in_org(patient_id, org_id))
  WITH CHECK (public.can_review_patient_in_org(patient_id, org_id));

-- Appointments (authorized patient + same-org scheduler/clinician/org_admin)
CREATE POLICY appointments_select_scoped ON public.appointments
  FOR SELECT TO authenticated
  USING (public.can_manage_patient_schedule(patient_id, org_id));

CREATE POLICY appointments_insert_scoped ON public.appointments
  FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_patient_schedule(patient_id, org_id));

CREATE POLICY appointments_update_scoped ON public.appointments
  FOR UPDATE TO authenticated
  USING (public.can_manage_patient_schedule(patient_id, org_id))
  WITH CHECK (public.can_manage_patient_schedule(patient_id, org_id));

-- Reminders (clinical scope — scheduler denied on medication reminders)
CREATE POLICY reminder_schedules_select ON public.reminder_schedules
  FOR SELECT TO authenticated
  USING (
    public.is_patient_owner(patient_id)
    OR (
      medication_id IS NOT NULL
      AND public.can_review_patient_in_org(patient_id, org_id)
    )
    OR (
      appointment_id IS NOT NULL
      AND public.can_manage_patient_schedule(patient_id, org_id)
    )
  );

CREATE POLICY reminder_instances_select ON public.reminder_instances
  FOR SELECT TO authenticated
  USING (
    public.is_patient_owner(patient_id)
    OR public.can_review_patient_in_org(patient_id, org_id)
  );

CREATE POLICY reminder_deliveries_select ON public.reminder_deliveries
  FOR SELECT TO authenticated
  USING (
    public.is_patient_owner(patient_id)
    OR public.can_review_patient_in_org(patient_id, org_id)
  );

CREATE POLICY reminder_intake_manage_patient ON public.reminder_intake_events
  FOR ALL TO authenticated
  USING (public.is_patient_owner(patient_id))
  WITH CHECK (public.is_patient_owner(patient_id));

CREATE POLICY push_subscriptions_self ON public.push_subscriptions
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Interaction checks (SCHEDULER STRICTLY DENIED!)
CREATE POLICY interaction_checks_select_clinical ON public.interaction_checks
  FOR SELECT TO authenticated
  USING (
    public.is_patient_owner(patient_id)
    OR public.can_review_patient_in_org(patient_id, org_id)
  );

-- Jobs table: NO direct client access (server / service_role worker only)
-- (With RLS enabled and no policies for anon/authenticated, direct access is denied by default.)

-- Audit logs: Org admin read-only within their org (append-only via trigger + server writes)
CREATE POLICY audit_logs_select_org_admin ON public.audit_logs
  FOR SELECT TO authenticated
  USING (org_id IS NOT NULL AND public.has_org_role(org_id, ARRAY['org_admin']));

-- -----------------------------------------------------------------------------
-- 3. Private Storage Bucket: prescription-scans (direct client reads DENIED)
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'prescription-scans',
  'prescription-scans',
  false,
  10485760,
  ARRAY['image/jpeg', 'image/png']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png'];

-- Explicitly deny all direct client SELECT/INSERT/UPDATE/DELETE on prescription-scans.
-- Uploads and short-lived signed URLs MUST go through server-side Route Handlers
-- after authorization checks and audit logging (service_role bypasses storage RLS).
CREATE POLICY deny_direct_client_scan_reads ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id <> 'prescription-scans');
