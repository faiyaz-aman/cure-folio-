-- =============================================================================
-- Migration 009: Patient self-verification invariants under RLS
--
-- Policy intent (reconciled with migration 005):
-- - Patients MAY edit their own OCR drafts, save them as `patient_reported`,
--   and self-activate reminders for non-PRN medications.
-- - Patients MUST NOT be able to mark themselves `clinician_verified`, set
--   `source_type = 'clinician_verified'`, or assign a `verified_by` clinician.
-- - Clinician-verified rows are only writable by authorized clinicians.
-- =============================================================================

DROP POLICY IF EXISTS medications_update_patient_draft ON public.medications;
CREATE POLICY medications_update_patient_draft ON public.medications
  FOR UPDATE TO authenticated
  USING (
    public.is_patient_owner(patient_id)
    AND verification_state <> 'clinician_verified'
  )
  WITH CHECK (
    public.is_patient_owner(patient_id)
    AND active_for_reminders = (NOT is_prn)
    AND verification_state = 'unverified'
    AND source_type IN ('ocr_draft', 'patient_reported')
    AND verified_by IS NULL
  );

DROP POLICY IF EXISTS prescriptions_update_patient_verified ON public.prescriptions;
CREATE POLICY prescriptions_update_patient_verified ON public.prescriptions
  FOR UPDATE TO authenticated
  USING (
    public.is_patient_owner(patient_id)
    AND verification_state <> 'clinician_verified'
  )
  WITH CHECK (
    public.is_patient_owner(patient_id)
    AND verification_state <> 'clinician_verified'
    AND source_type IN ('ocr_draft', 'patient_reported')
  );
