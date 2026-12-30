import { NextResponse } from "next/server";
import {
  dispatchDueReminders,
  expandActiveReminderSchedules,
} from "@/lib/reminders/dispatcher";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const REMINDER_LOOKBACK_MINUTES = 15;

/**
 * Claims and dispatches due reminders ONLY for the signed-in patient's active
 * schedules, returning recently sent reminders so the browser can display an
 * in-app banner and (fallback) Web Notification. Global dispatch remains the
 * cron endpoint's responsibility.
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

  // Return recently delivered reminders for browser notification + in-app
  // banner display. reminder_instances has no sent_at column; delivery
  // timestamps live on reminder_deliveries.
  const now = new Date();
  const nowIso = now.toISOString();
  const windowStart = new Date(
    now.getTime() - REMINDER_LOOKBACK_MINUTES * 60_000,
  ).toISOString();

  const { data: recentDeliveries } = await admin
    .from("reminder_deliveries")
    .select("reminder_instance_id, channel, delivered_at")
    .eq("patient_id", patient.id)
    .gte("delivered_at", windowStart)
    .order("delivered_at", { ascending: false })
    .limit(100);

  const channelsByInstance = new Map<string, Set<string>>();
  for (const delivery of recentDeliveries ?? []) {
    const instanceId = delivery.reminder_instance_id as string;
    if (!instanceId) continue;
    const set = channelsByInstance.get(instanceId) ?? new Set<string>();
    set.add(String(delivery.channel ?? ""));
    channelsByInstance.set(instanceId, set);
  }

  const instanceIds = Array.from(channelsByInstance.keys());
  const { data: rows } =
    instanceIds.length > 0
      ? await admin
          .from("reminder_instances")
          .select(
            "id, due_at, local_occurrence_key, reminder_schedules!inner(status, timezone, local_times, medications(medication_name, dose_value, dose_unit, strength_value, strength_unit, is_active, prescription_id))",
          )
          .in("id", instanceIds)
      : { data: [] as Array<Record<string, unknown>> };

  const reminders = (rows ?? [])
    .filter((row) => {
      const dueMs = new Date(String(row.due_at ?? "")).getTime();
      if (!Number.isFinite(dueMs)) return false;
      // Ignore stale/backfilled occurrences whose due time is no longer recent.
      if (dueMs < now.getTime() - REMINDER_LOOKBACK_MINUTES * 60_000) return false;
      if (dueMs > now.getTime() + 60_000) return false;

      const schedRaw = row.reminder_schedules;
      const sched = (Array.isArray(schedRaw) ? schedRaw[0] : schedRaw) as
        | {
            status?: string;
            local_times?: unknown;
            medications?: unknown;
          }
        | null
        | undefined;
      if (!sched || sched.status !== "active") return false;

      const medRaw = sched.medications;
      const med = (Array.isArray(medRaw) ? medRaw[0] : medRaw) as
        | { is_active?: boolean; prescription_id?: string | null }
        | null
        | undefined;
      if (med && (med.is_active === false || !med.prescription_id)) return false;

      // Ignore historical occurrences whose time was replaced when settings changed.
      const occurrenceKey = String(row.local_occurrence_key ?? "");
      const occurrenceTime = occurrenceKey.split("T")[1]?.slice(0, 5) ?? "";
      const localTimes = Array.isArray(sched.local_times)
        ? (sched.local_times as unknown[])
        : [];
      return localTimes.some(
        (time) =>
          typeof time === "string" && time.slice(0, 5) === occurrenceTime,
      );
    })
    .sort(
      (a, b) =>
        new Date(String(a.due_at)).getTime() - new Date(String(b.due_at)).getTime(),
    )
    .map((row) => {
      const schedRaw = row.reminder_schedules;
      const sched = (Array.isArray(schedRaw) ? schedRaw[0] : schedRaw) as
        | { medications?: unknown }
        | null
        | undefined;
      const medRaw = sched?.medications;
      const med = (Array.isArray(medRaw) ? medRaw[0] : medRaw) as
        | {
            medication_name?: string;
            dose_value?: string | null;
            dose_unit?: string | null;
            strength_value?: string | null;
            strength_unit?: string | null;
          }
        | null
        | undefined;

      const name = med?.medication_name ?? "Medication";
      const strength = [med?.strength_value, med?.strength_unit]
        .filter(Boolean)
        .join(" ");
      const dose = [med?.dose_value, med?.dose_unit].filter(Boolean).join(" ");
      const channels =
        channelsByInstance.get(String(row.id)) ?? new Set<string>();

      return {
        id: String(row.id),
        dueAt: String(row.due_at),
        title: `Time for ${name}${strength ? ` (${strength})` : ""}`,
        body: dose ? `Take ${dose}` : "Scheduled medication reminder",
        webPushDelivered: channels.has("web_push"),
      };
    });

  return NextResponse.json({ reminders, serverTime: nowIso });
}
