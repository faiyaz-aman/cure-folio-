-- Migration 005: Patient self-activated reminders and customizable dose times

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS reminder_preferences jsonb NOT NULL
  DEFAULT '{"morning":"08:00","afternoon":"14:00","evening":"20:00","bedtime":"22:00"}'::jsonb;

-- Allow patient-verified non-PRN medications to activate reminders without clinician approval
ALTER TABLE public.medications
  DROP CONSTRAINT IF EXISTS chk_reminders_require_clinician_verified;

-- Update RLS policies so patients can save verified medicines and activate non-PRN reminders on their own prescriptions
DROP POLICY IF EXISTS medications_update_patient_draft ON public.medications;
CREATE POLICY medications_update_patient_draft ON public.medications
  FOR UPDATE
  USING (public.is_patient_owner(patient_id))
  WITH CHECK (
    public.is_patient_owner(patient_id)
    AND active_for_reminders = (NOT is_prn)
  );

DROP POLICY IF EXISTS prescriptions_update_patient_verified ON public.prescriptions;
CREATE POLICY prescriptions_update_patient_verified ON public.prescriptions
  FOR UPDATE
  USING (public.is_patient_owner(patient_id))
  WITH CHECK (public.is_patient_owner(patient_id));
