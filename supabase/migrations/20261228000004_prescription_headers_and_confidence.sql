-- =============================================================================
-- Carefolio Migration 004: Prescription Header Metadata & Confidence Tiers
-- Stores hospital name, doctor name, patient name/ID, date, and prerequisites
-- separately from extracted medications, and tracks confidence tiers:
--   - 100% (1.0): auto_verified (no human intervention required)
--   - 50%..99%:   needs_review (review recommended)
--   - < 50%:      manual_check_required (human must manually check)
-- =============================================================================

ALTER TABLE public.prescriptions
  ADD COLUMN IF NOT EXISTS hospital_name text,
  ADD COLUMN IF NOT EXISTS doctor_name text,
  ADD COLUMN IF NOT EXISTS patient_name_on_rx text,
  ADD COLUMN IF NOT EXISTS patient_id_on_rx text,
  ADD COLUMN IF NOT EXISTS prescription_date text,
  ADD COLUMN IF NOT EXISTS prerequisites text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS verified_medicine_names text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS overall_confidence numeric(4,3)
    CHECK (overall_confidence IS NULL OR (overall_confidence >= 0 AND overall_confidence <= 1)),
  ADD COLUMN IF NOT EXISTS confidence_tier text
    CHECK (confidence_tier IS NULL OR confidence_tier IN ('auto_verified', 'needs_review', 'manual_check_required'));

ALTER TABLE public.medications
  ADD COLUMN IF NOT EXISTS ocr_confidence numeric(4,3)
    CHECK (ocr_confidence IS NULL OR (ocr_confidence >= 0 AND ocr_confidence <= 1)),
  ADD COLUMN IF NOT EXISTS confidence_tier text
    CHECK (confidence_tier IS NULL OR confidence_tier IN ('auto_verified', 'needs_review', 'manual_check_required')),
  ADD COLUMN IF NOT EXISTS patient_verified_at timestamptz;
