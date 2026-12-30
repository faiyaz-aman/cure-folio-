import "server-only";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type ViewerRole = "staff" | "patient";

export interface ViewerContext {
  configured: boolean;
  userId: string | null;
  role: ViewerRole | null;
}

/**
 * Resolves the signed-in viewer's portal role from the database (never trusts
 * client-supplied role claims). When Supabase env is not configured the app
 * runs in synthetic preview mode and role guards are skipped.
 */
export async function resolveViewer(): Promise<ViewerContext> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { configured: false, userId: null, role: null };

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { configured: true, userId: null, role: null };

  const { data: membership } = await supabase
    .from("org_memberships")
    .select("role")
    .eq("user_id", user.id)
    .eq("active", true)
    .limit(1)
    .maybeSingle();

  if (membership) {
    return { configured: true, userId: user.id, role: "staff" };
  }

  const { data: patient } = await supabase
    .from("patient_profiles")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (patient) {
    return { configured: true, userId: user.id, role: "patient" };
  }

  return { configured: true, userId: user.id, role: null };
}

/** Server-side guard for the clinic staff portal layout. */
export async function requireStaffPortalAccess(): Promise<void> {
  const viewer = await resolveViewer();
  if (!viewer.configured) return;
  if (!viewer.userId) redirect("/login");
  if (viewer.role !== "staff") redirect("/patient");
}

/** Server-side guard for the patient portal layout. */
export async function requirePatientPortalAccess(): Promise<void> {
  const viewer = await resolveViewer();
  if (!viewer.configured) return;
  if (!viewer.userId) redirect("/login");
  if (viewer.role !== "patient") redirect("/staff");
}
