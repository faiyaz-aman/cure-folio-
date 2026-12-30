-- Migration 007: Health Passport (Lab Reports, Consent-based Share Links & Access Logs)

CREATE TABLE IF NOT EXISTS public.lab_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  mime_type text NOT NULL,
  report_title text,
  lab_name text,
  doctor_name text,
  patient_name_on_report text,
  report_date text,
  summary text,
  results jsonb NOT NULL DEFAULT '[]'::jsonb,
  flagged_fields jsonb NOT NULL DEFAULT '[]'::jsonb,
  raw_ocr_text text,
  status text NOT NULL DEFAULT 'needs_review' CHECK (status IN ('processing', 'needs_review', 'verified', 'failed')),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.passport_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  share_token text NOT NULL UNIQUE,
  recipient_label text,
  selected_prescriptions uuid[] NOT NULL DEFAULT '{}'::uuid[],
  selected_lab_reports uuid[] NOT NULL DEFAULT '{}'::uuid[],
  selected_medications uuid[] NOT NULL DEFAULT '{}'::uuid[],
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.passport_share_access_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  share_id uuid NOT NULL REFERENCES public.passport_shares(id) ON DELETE CASCADE,
  accessed_at timestamptz NOT NULL DEFAULT now(),
  viewer_hint text,
  ip_prefix text
);

ALTER TABLE public.lab_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.passport_shares ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.passport_share_access_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS lab_reports_patient_owner ON public.lab_reports;
CREATE POLICY lab_reports_patient_owner ON public.lab_reports
  FOR ALL
  USING (public.is_patient_owner(patient_id))
  WITH CHECK (public.is_patient_owner(patient_id));

DROP POLICY IF EXISTS passport_shares_owner ON public.passport_shares;
CREATE POLICY passport_shares_owner ON public.passport_shares
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS passport_share_logs_owner ON public.passport_share_access_logs;
CREATE POLICY passport_share_logs_owner ON public.passport_share_access_logs
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.passport_shares s
      WHERE s.id = share_id AND s.user_id = auth.uid()
    )
  );

CREATE INDEX IF NOT EXISTS idx_lab_reports_patient_created
  ON public.lab_reports (patient_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_passport_shares_user_created
  ON public.passport_shares (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_passport_share_logs_share_time
  ON public.passport_share_access_logs (share_id, accessed_at DESC);
