-- =============================================================================
-- Carefolio Synthetic Seed Data (English-language fictional demo records ONLY)
-- Safe to run repeatedly (ON CONFLICT DO NOTHING).
-- Zero real patient data.
-- =============================================================================

-- Two organizations to verify cross-organization RLS denial
INSERT INTO public.organizations (id, name, slug)
VALUES
  ('11111111-1111-4111-8111-111111111111', 'Linden Community Clinic', 'linden-clinic'),
  ('22222222-2222-4222-8222-222222222222', 'Harborview Health Group', 'harborview-health')
ON CONFLICT (id) DO NOTHING;

-- Synthetic drug ingredients (clearly marked is_demo = true where synthetic)
INSERT INTO public.drug_ingredients (id, name, is_demo)
VALUES
  ('amoxicillin', 'Amoxicillin', false),
  ('metformin', 'Metformin', false),
  ('acetaminophen', 'Acetaminophen', false),
  ('lisinopril', 'Lisinopril', false),
  ('atorvastatin', 'Atorvastatin', false),
  ('vascuprin-demo-01', 'Vascuprin (Synthetic Demo)', true),
  ('cardiolex-demo-02', 'Cardiolex (Synthetic Demo)', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.drug_catalog (id, canonical_name, aliases, is_demo)
VALUES
  ('aaaaaaaa-0001-4000-8000-000000000001', 'Amoxicillin', ARRAY['Amox', 'Amoxil'], false),
  ('aaaaaaaa-0001-4000-8000-000000000002', 'Metformin', ARRAY['Glucophage'], false),
  ('aaaaaaaa-0001-4000-8000-000000000003', 'Acetaminophen', ARRAY['Paracetamol', 'Tylenol'], false),
  ('aaaaaaaa-0001-4000-8000-000000000004', 'Lisinopril', ARRAY[]::text[], false),
  ('aaaaaaaa-0001-4000-8000-000000000005', 'Atorvastatin', ARRAY['Lipitor'], false),
  ('aaaaaaaa-0001-4000-8000-000000000006', 'Vascuprin', ARRAY['Vascuprin Demo'], true),
  ('aaaaaaaa-0001-4000-8000-000000000007', 'Cardiolex', ARRAY['Cardiolex Demo'], true)
ON CONFLICT (canonical_name) DO NOTHING;

INSERT INTO public.drug_ingredient_map (drug_id, ingredient_id)
VALUES
  ('aaaaaaaa-0001-4000-8000-000000000001', 'amoxicillin'),
  ('aaaaaaaa-0001-4000-8000-000000000002', 'metformin'),
  ('aaaaaaaa-0001-4000-8000-000000000003', 'acetaminophen'),
  ('aaaaaaaa-0001-4000-8000-000000000004', 'lisinopril'),
  ('aaaaaaaa-0001-4000-8000-000000000005', 'atorvastatin'),
  ('aaaaaaaa-0001-4000-8000-000000000006', 'vascuprin-demo-01'),
  ('aaaaaaaa-0001-4000-8000-000000000007', 'cardiolex-demo-02')
ON CONFLICT DO NOTHING;

-- Versioned synthetic demo interaction rule set (ships OFF by default in app env)
INSERT INTO public.interaction_rule_sets (id, version, source, is_demo, review_status, reviewed_at)
VALUES (
  'bbbbbbbb-0001-4000-8000-000000000001',
  'demo-v2026.12',
  'Carefolio Synthetic Demo Dataset (not for clinical use)',
  true,
  'reviewed',
  '2026-12-27'
)
ON CONFLICT (version) DO NOTHING;

INSERT INTO public.interaction_rules (
  rule_set_id,
  ingredient_a_id,
  ingredient_b_id,
  severity,
  summary,
  review_status,
  reviewed_at
)
VALUES (
  'bbbbbbbb-0001-4000-8000-000000000001',
  'cardiolex-demo-02',
  'vascuprin-demo-01',
  'moderate',
  'Synthetic demo pair flagged for pharmacist or clinician review. Never start, stop, or change a medication based on an alert alone.',
  'reviewed',
  '2026-12-27'
)
ON CONFLICT (rule_set_id, ingredient_a_id, ingredient_b_id) DO NOTHING;
