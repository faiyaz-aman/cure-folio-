import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const rescheduleSchema = z.object({
  startsAtIso: z.string().datetime(),
  endsAtIso: z.string().datetime(),
  roomLabel: z.string().trim().max(80).optional(),
});

async function supersedeAppointmentReminders(
  admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>,
  appointmentId: string,
) {
  const { data: schedules } = await admin
    .from("reminder_schedules")
    .select("id")
    .eq("appointment_id", appointmentId)
    .eq("status", "active");

  for (const s of schedules ?? []) {
    await admin.rpc("supersede_pending_reminders", { p_schedule_id: s.id });
    await admin
      .from("reminder_schedules")
      .update({ status: "superseded" })
      .eq("id", s.id);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();
  if (!supabase || !admin) {
    return NextResponse.json(
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = rescheduleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid reschedule payload." },
      { status: 400 },
    );
  }

  const { startsAtIso, endsAtIso, roomLabel } = parsed.data;
  if (new Date(startsAtIso) >= new Date(endsAtIso)) {
    return NextResponse.json(
      { error: "End time must be after start time." },
      { status: 400 },
    );
  }

  const { data, error } = await supabase
    .from("appointments")
    .update({
      time_range: `[${startsAtIso},${endsAtIso})`,
      ...(roomLabel !== undefined ? { room_label: roomLabel } : {}),
    })
    .eq("id", id)
    .select("id, org_id, status, time_range")
    .maybeSingle();

  if (error) {
    if (error.code === "23P01") {
      return NextResponse.json(
        {
          error: "This clinician already has an overlapping appointment for that time slot.",
          code: "DOUBLE_BOOKING_CONFLICT",
        },
        { status: 409 },
      );
    }
    return NextResponse.json({ error: error.message }, { status: 403 });
  }
  if (!data) {
    return NextResponse.json({ error: "Not found or forbidden" }, { status: 404 });
  }

  await supersedeAppointmentReminders(admin, id);

  await admin.from("audit_logs").insert({
    org_id: data.org_id,
    actor_user_id: user.id,
    action: "APPOINTMENT_RESCHEDULED",
    target_type: "appointment",
    target_id: id,
    outcome: "allowed",
  });

  return NextResponse.json({ appointment: data });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();
  if (!supabase || !admin) {
    return NextResponse.json(
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const { data, error } = await supabase
    .from("appointments")
    .update({ status: "cancelled" })
    .eq("id", id)
    .select("id, org_id, status")
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }
  if (!data) {
    return NextResponse.json({ error: "Not found or forbidden" }, { status: 404 });
  }

  await supersedeAppointmentReminders(admin, id);

  await admin.from("audit_logs").insert({
    org_id: data.org_id,
    actor_user_id: user.id,
    action: "APPOINTMENT_CANCELLED",
    target_type: "appointment",
    target_id: id,
    outcome: "allowed",
  });

  return NextResponse.json({ cancelled: true, id: data.id });
}
