import "server-only";

import { createClient } from "@supabase/supabase-js";
import { getPublicSupabaseEnv } from "./env";

/**
 * SERVER-ONLY service-role client.
 * Guarded by `import "server-only"` so Next.js fails the build if ever imported client-side.
 *
 * Strictly restricted to:
 * - Uploading validated/EXIF-stripped scan bytes to private Storage AFTER an RLS authz check
 * - Minting short-lived signed URLs AFTER an RLS authz check
 * - Writing immutable audit_logs entries
 * - Enqueuing worker jobs AFTER server-side validation
 */
export function createSupabaseAdminClient() {
  const env = getPublicSupabaseEnv();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!env || !serviceKey) return null;

  return createClient(env.url, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export type SupabaseAdminClient = NonNullable<
  ReturnType<typeof createSupabaseAdminClient>
>;
