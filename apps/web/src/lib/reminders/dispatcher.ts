import "server-only";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const GENERIC_LOCKSCREEN_TEXT = "You have a Carefolio reminder";

/**
 * Compute UTC timestamp for a local date (YYYY-MM-DD) + time (HH:MM) in an IANA time zone.
 * Handles DST transitions deterministically using Intl.DateTimeFormat.
 */
export function computeDueUtcForLocalTime(
  localDateStr: string,
  localTimeStr: string,
  timeZone: string,
): Date {
  const [y, m, d] = localDateStr.split("-").map(Number);
  const [hh, mm] = localTimeStr.split(":").map(Number);
  const utcGuess = Date.UTC(y!, m! - 1, d!, hh!, mm!, 0);

  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  const getOffsetMs = (ts: number) => {
    const parts = fmt.formatToParts(new Date(ts));
    const map: Record<string, number> = {};
    for (const p of parts) {
      if (p.type !== "literal") map[p.type] = Number(p.value);
    }
    const asUtc = Date.UTC(
      map.year!,
      map.month! - 1,
      map.day!,
      map.hour === 24 ? 0 : map.hour!,
      map.minute!,
      0,
    );
    return asUtc - ts;
  };

  const offset1 = getOffsetMs(utcGuess);
  const candidate = utcGuess - offset1;
  const offset2 = getOffsetMs(candidate);
  return new Date(utcGuess - offset2);
}

/**
 * Expands an active reminder_schedule into idempotent UTC reminder_instances
 * for the next `horizonDays` days. Replaces the deleted Python worker's expand_reminders job.
 */
export async function expandReminderSchedule(
  scheduleId: string,
  horizonDays = 7,
): Promise<number> {
  const admin = createSupabaseAdminClient();
  if (!admin) return 0;

  const { data: sched } = await admin
    .from("reminder_schedules")
    .select("id, patient_id, org_id, timezone, local_times, starts_on, ends_on, status")
    .eq("id", scheduleId)
    .maybeSingle();

  if (!sched || sched.status !== "active" || !Array.isArray(sched.local_times)) {
    return 0;
  }

  const start = new Date(`${sched.starts_on}T00:00:00Z`);
  const endLimit = sched.ends_on ? new Date(`${sched.ends_on}T00:00:00Z`) : null;
  const rows: Array<{
    schedule_id: string;
    patient_id: string;
    org_id: string;
    local_occurrence_key: string;
    due_at: string;
    status: "pending";
  }> = [];

  for (let i = 0; i < horizonDays; i++) {
    const day = new Date(start.getTime() + i * 86_400_000);
    if (endLimit && day > endLimit) break;
    const dayStr = day.toISOString().slice(0, 10);

    for (const rawTime of sched.local_times as string[]) {
      const hhmm = rawTime.slice(0, 5);
      const dueUtc = computeDueUtcForLocalTime(dayStr, hhmm, sched.timezone);
      const occKey = `${dayStr}T${hhmm}:00`;

      rows.push({
        schedule_id: sched.id,
        patient_id: sched.patient_id,
        org_id: sched.org_id,
        local_occurrence_key: occKey,
        due_at: dueUtc.toISOString(),
        status: "pending",
      });
    }
  }

  if (rows.length === 0) return 0;

  const { error } = await admin
    .from("reminder_instances")
    .upsert(rows, { onConflict: "schedule_id,local_occurrence_key", ignoreDuplicates: true });

  return error ? 0 : rows.length;
}

/**
 * Claims due pending reminders and writes immutable, deduplicated delivery records.
 * Designed to be invoked by `/api/cron/reminders` (Vercel Cron or Supabase pg_cron).
 */
export async function dispatchDueReminders(batchSize = 50): Promise<{
  claimed: number;
  delivered: number;
}> {
  const admin = createSupabaseAdminClient();
  if (!admin) return { claimed: 0, delivered: 0 };

  const nowIso = new Date().toISOString();
  const { data: dueRows, error } = await admin
    .from("reminder_instances")
    .select("id, patient_id, org_id")
    .eq("status", "pending")
    .lte("due_at", nowIso)
    .order("due_at", { ascending: true })
    .limit(batchSize);

  if (error || !dueRows || dueRows.length === 0) {
    return { claimed: 0, delivered: 0 };
  }

  let delivered = 0;

  for (const row of dueRows) {
    // Optimistic atomic claim: only transition if still pending
    const { data: claimedRow } = await admin
      .from("reminder_instances")
      .update({
        status: "claimed",
        claimed_at: nowIso,
        worker_id: "nextjs-cron",
      })
      .eq("id", row.id)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();

    if (!claimedRow) continue;

    const { error: delErr } = await admin.from("reminder_deliveries").upsert(
      {
        reminder_instance_id: row.id,
        patient_id: row.patient_id,
        org_id: row.org_id,
        channel: "in_app",
        payload_summary: GENERIC_LOCKSCREEN_TEXT,
        idempotency_key: `in_app:${row.id}`,
      },
      { onConflict: "reminder_instance_id,channel", ignoreDuplicates: true },
    );

    if (!delErr) delivered += 1;

    await admin
      .from("reminder_instances")
      .update({ status: "sent", claim_expires_at: null })
      .eq("id", row.id);
  }

  return { claimed: dueRows.length, delivered };
}
