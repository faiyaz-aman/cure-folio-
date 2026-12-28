"use client";

import { createBrowserClient } from "@supabase/ssr";
import { getPublicSupabaseEnv } from "./env";

/**
 * Browser Supabase client scoped to the signed-in user (anon key + JWT).
 * PostgreSQL Row-Level Security ALWAYS applies.
 * Returns null if Supabase env vars are not configured yet.
 */
export function createSupabaseBrowserClient() {
  const env = getPublicSupabaseEnv();
  if (!env) return null;
  return createBrowserClient(env.url, env.anonKey);
}
