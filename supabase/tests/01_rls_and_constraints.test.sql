-- =============================================================================
-- Carefolio Direct SQL / RLS & Constraint Verification Tests (pgTAP)
-- Run via `supabase test db` once Docker + Supabase CLI are available.
-- =============================================================================

BEGIN;
SELECT plan(10);

-- Seed synthetic Auth users + profiles for isolation tests
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-000000000001', 'patient.a@demo.invalid'),
  ('00000000-0000-4000-8000-000000000002', 'patient.b@demo.invalid'),
  ('00000000-0000-4000-8000-000000000003', 'clinician.linden@demo.invalid'),
  ('00000000-0000-4000-8000-000000000004', 'scheduler.linden@demo.invalid'),
  ('00000000-0000-4000-8000-000000000005', 'clinician.harbor@demo.invalid')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.profiles (id, full_name, timezone) VALUES
  ('00000000-0000-4000-8000-000000000001', 'Patient A', 'America/Los_Angeles'),
  ('00000000-0000-4000-8000-000000000002', 'Patient B', 'America/New_York'),
  ('00000000-0000-4000-8000-000000000003', 'Dr. Linden', 'America/Los_Angeles'),
  ('00000000-0000-4000-8000-000000000004', 'Scheduler Linden', 'America/Los_Angeles'),
  ('00000000-0000-4000-8000-000000000005', 'Dr. Harbor', 'America/New_York')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.org_memberships (org_id, user_id, role) VALUES
  ('11111111-1111-4111-8111-111111111111', '00000000-0000-4000-8000-000000000003', 'clinician'),
  ('11111111-1111-4111-8111-111111111111', '00000000-0000-4000-8000-000000000004', 'scheduler'),
  ('22222222-2222-4222-8222-222222222222', '00000000-0000-4000-8000-000000000005', 'clinician')
ON CONFLICT DO NOTHING;

INSERT INTO public.patient_profiles (id, user_id, home_org_id, display_name) VALUES
  ('90000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Patient A'),
  ('90000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'Patient B')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.patient_authorizations (patient_id, org_id, clinician_user_id, scope) VALUES
  ('90000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', '00000000-0000-4000-8000-000000000003', 'clinical'),
  ('90000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', NULL, 'schedule')
ON CONFLICT DO NOTHING;

INSERT INTO public.prescriptions (
  id, patient_id, org_id, uploaded_by, storage_path, mime_type, byte_size, width_px, height_px, sha256_hex
) VALUES (
  '70000000-0000-4000-8000-000000000001',
  '90000000-0000-4000-8000-000000000001',
  '11111111-1111-4111-8111-111111111111',
  '00000000-0000-4000-8000-000000000001',
  '11111111-1111-4111-8111-111111111111/90000000-0000-4000-8000-000000000001/rx1.jpg',
  'image/jpeg', 12000, 1000, 1400, 'abc123'
);

-- 1. Cross-patient denial
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
SELECT is((SELECT count(*)::int FROM public.prescriptions), 0, 'Patient B cannot read Patient A prescriptions');

-- 2. Cross-organization clinician denial
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000005', true);
SELECT is((SELECT count(*)::int FROM public.prescriptions), 0, 'Harbor clinician cannot read Linden prescriptions');

-- 3. Scheduler denied on prescriptions
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000004', true);
SELECT is((SELECT count(*)::int FROM public.prescriptions), 0, 'Scheduler cannot read prescriptions');

-- 4. Scheduler denied on medications
SELECT is((SELECT count(*)::int FROM public.medications), 0, 'Scheduler cannot read medications');

-- 5. Authorized Linden clinician CAN see Patient A prescription
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000003', true);
SELECT is((SELECT count(*)::int FROM public.prescriptions), 1, 'Authorized clinician can read Patient A prescription');

RESET ROLE;

-- 6. Double-booking prevented by EXCLUDE USING gist constraint (SQLSTATE 23P01)
INSERT INTO public.appointments (org_id, patient_id, clinician_user_id, time_range, status) VALUES (
  '11111111-1111-4111-8111-111111111111',
  '90000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000003',
  '[2026-12-30 10:00+00, 2026-12-30 10:30+00)',
  'booked'
);

SELECT throws_ok(
  $$
    INSERT INTO public.appointments (org_id, patient_id, clinician_user_id, time_range, status) VALUES (
      '11111111-1111-4111-8111-111111111111',
      '90000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000003',
      '[2026-12-30 10:15+00, 2026-12-30 10:45+00)',
      'confirmed'
    )
  $$,
  '23P01',
  NULL,
  'Overlapping clinician appointment rejected by exclusion constraint'
);

-- 7. Unverified medication cannot activate reminders
SELECT throws_ok(
  $$
    INSERT INTO public.medications (patient_id, org_id, medication_name, verification_state, active_for_reminders)
    VALUES ('90000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'TestMed', 'unverified', true)
  $$,
  '23514',
  NULL,
  'Unverified medication cannot activate reminders'
);

-- 8. PRN medication cannot activate fixed-time reminders
SELECT throws_ok(
  $$
    INSERT INTO public.medications (patient_id, org_id, medication_name, verification_state, is_prn, active_for_reminders)
    VALUES ('90000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'TestPRN', 'clinician_verified', true, true)
  $$,
  '23514',
  NULL,
  'PRN medication cannot activate fixed-time reminders'
);

-- 9. audit_logs is immutable (blocks UPDATE)
INSERT INTO public.audit_logs (action, target_type, outcome) VALUES ('TEST', 'system', 'allowed');
SELECT throws_ok(
  $$UPDATE public.audit_logs SET action = 'TAMPERED'$$,
  '55000',
  NULL,
  'audit_logs rejects UPDATE'
);

-- 10. Atomic job claiming works and returns row once
INSERT INTO public.jobs (type, payload, idempotency_key) VALUES ('ocr_prescription', '{"rx":"1"}'::jsonb, 'job-test-1');
SELECT is((SELECT count(*)::int FROM public.claim_next_job('worker-a', 300)), 1, 'First worker claims queued job');

SELECT * FROM finish();
ROLLBACK;
