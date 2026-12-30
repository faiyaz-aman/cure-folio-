import { NextResponse } from "next/server";
import {
  dispatchDueReminders,
  expandActiveReminderSchedules,
} from "@/lib/reminders/dispatcher";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Claims and dispatches due reminders ONLY for the signed-in patient's active
 * schedules, returning recently sent reminders so the browser can display a
 * Web Notification. Global dispatch remains the cron endpoint's responsibility.
 */
export async function POST() {
  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();
  if (!supabase || !admin) {
    return NextResponse.json({ reminders: [] });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data: patient } = await admin
    .from("patient_profiles")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!patient?.id) {
    return NextResponse.json({ reminders: [] });
  }

  // Scoped top-up + dispatch for this patient only
  await expandActiveReminderSchedules(7, patient.id).catch(() => null);
  await dispatchDueReminders(50, { patientId: patient.id }).catch(() => null);

  // Return reminders delivered within the last 5 minutes for browser notification display.
  // reminder_instances has no sent_at column; delivery timestamps live on reminder_deliveries.
  const windowStart = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const { data: recentDeliveries } = await admin
    .from("reminder_deliveries")
    .select("reminder_instance_id, delivered_at")
    .eq("patient_id", patient.id)
    .eq("channel", "in_app")
    .gte("delivered_at", windowStart)
    .order("delivered_at", { ascending: false })
    .limit(10);

  const instanceIds = Array.from(
    new Set(
      (recentDeliveries ?? []).map((d) => d.reminder_instance_id as string),
    ),
  );

  const { data: rows } =
    instanceIds.length > 0
      ? await admin
          .from("reminder_instances")
          .select(
            "id, due_at, reminder_schedules(medications(medication_name, dose_value, dose_unit, strength_value, strength_unit))",
          )
          .in("id", instanceIds)
      : { data: [] as Array<Record<string, unknown>> };

  const reminders = (rows ?? []).map((row) => {
    const sched = Array.isArray(row.reminder_schedules)
      ? row.reminder_schedules[0]
      : row.reminder_schedules;
    const medRaw = sched && "medications" in sched ? sched.medications : null;
    const med = (Array.isArray(medRaw) ? medRaw[0] : medRaw) as {
      medication_name?: string;
      dose_value?: string | null;
      dose_unit?: string | null;
      strength_value?: string | null;
      strength_unit?: string | null;
    } | null;

    const name = med?.medication_name ?? "Medication";
    const strength = [med?.strength_value, med?.strength_unit].filter(Boolean).join(" ");
    const dose = [med?.dose_value, med?.dose_unit].filter(Boolean).join(" ");

    return {
      id: row.id as string,
      dueAt: row.due_at as string,
      title: `Time for ${name}${strength ? ` (${strength})` : ""}`,
      body: dose ? `Take ${dose}` : "Scheduled medication reminder",
    };
  });

  return NextResponse.json({ reminders });
}
