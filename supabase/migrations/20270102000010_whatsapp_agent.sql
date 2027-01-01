-- =============================================================================
-- Carefolio Migration 010: WhatsApp 1:1 Agent
-- Adds service-role-only tables for WhatsApp identity linking, conversation
-- state, message logging, and a durable outbound queue.
-- =============================================================================

-- Provenance metadata for prescriptions (e.g. WhatsApp uploads). Does not
-- alter existing source_type checks.
ALTER TABLE public.prescriptions
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Track skipped doses explicitly (reminder_instances.status stays constrained).
ALTER TABLE public.reminder_instances
  ADD COLUMN IF NOT EXISTS skipped_at timestamptz;

-- -----------------------------------------------------------------------------
-- 1. Linked WhatsApp identities
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.whatsapp_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  phone_e164 text NOT NULL,
  wa_id text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  opted_in_at timestamptz,
  opted_out_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_whatsapp_identities_active_user
  ON public.whatsapp_identities (user_id)
  WHERE status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS uq_whatsapp_identities_active_phone
  ON public.whatsapp_identities (phone_e164)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_whatsapp_identities_phone
  ON public.whatsapp_identities (phone_e164);

CREATE TRIGGER trg_whatsapp_identities_updated_at
  BEFORE UPDATE ON public.whatsapp_identities
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- -----------------------------------------------------------------------------
-- 2. One-time link codes (hashed, 10 minute expiry, single use)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.whatsapp_link_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_link_codes_hash
  ON public.whatsapp_link_codes (code_hash);
CREATE INDEX IF NOT EXISTS idx_whatsapp_link_codes_user_created
  ON public.whatsapp_link_codes (user_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 3. Conversation state (one active conversation per identity)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.whatsapp_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identity_id uuid NOT NULL UNIQUE REFERENCES public.whatsapp_identities(id) ON DELETE CASCADE,
  state text NOT NULL DEFAULT 'idle',
  context jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_inbound_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_whatsapp_conversations_updated_at
  BEFORE UPDATE ON public.whatsapp_conversations
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- -----------------------------------------------------------------------------
-- 4. Message log (inbound/outbound, status updated by delivery webhooks)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.whatsapp_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identity_id uuid REFERENCES public.whatsapp_identities(id) ON DELETE SET NULL,
  wa_message_id text NOT NULL UNIQUE,
  direction text NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  message_type text,
  body text,
  media_id text,
  status text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_identity_created
  ON public.whatsapp_messages (identity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_created
  ON public.whatsapp_messages (created_at);

-- -----------------------------------------------------------------------------
-- 5. Durable outbound queue with retries
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.whatsapp_outbound (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identity_id uuid NOT NULL REFERENCES public.whatsapp_identities(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('text', 'buttons')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'sent', 'failed', 'dead')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  related_prescription_id uuid REFERENCES public.prescriptions(id) ON DELETE SET NULL,
  related_reminder_instance_id uuid REFERENCES public.reminder_instances(id) ON DELETE SET NULL,
  dedupe_key text UNIQUE,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_outbound_due
  ON public.whatsapp_outbound (status, next_attempt_at);

CREATE TRIGGER trg_whatsapp_outbound_updated_at
  BEFORE UPDATE ON public.whatsapp_outbound
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- -----------------------------------------------------------------------------
-- 6. Lock down all new tables: RLS enabled, no anon/authenticated access.
--    All access goes through service-role code after application auth checks.
-- -----------------------------------------------------------------------------
ALTER TABLE public.whatsapp_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_link_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_outbound ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.whatsapp_identities FROM anon, authenticated;
REVOKE ALL ON TABLE public.whatsapp_link_codes FROM anon, authenticated;
REVOKE ALL ON TABLE public.whatsapp_conversations FROM anon, authenticated;
REVOKE ALL ON TABLE public.whatsapp_messages FROM anon, authenticated;
REVOKE ALL ON TABLE public.whatsapp_outbound FROM anon, authenticated;

GRANT ALL ON TABLE public.whatsapp_identities TO service_role;
GRANT ALL ON TABLE public.whatsapp_link_codes TO service_role;
GRANT ALL ON TABLE public.whatsapp_conversations TO service_role;
GRANT ALL ON TABLE public.whatsapp_messages TO service_role;
GRANT ALL ON TABLE public.whatsapp_outbound TO service_role;
