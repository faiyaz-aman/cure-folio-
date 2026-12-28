import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const createAppointmentSchema = z.object({
  orgId: z.string().uuid(),
  patientId: z.string().uuid(),
  clinicianUserId: z.string().uuid(),
  roomLabel: z.string().trim().max(80).optional(),
  startsAtIso: z.string().datetime(),
  endsAtIso: z.string().datetime(),
});

export async function GET() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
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

  const { data, error } = await supabase
    .from("appointments")
    .select("id, org_id, patient_id, clinician_user_id, room_label, time_range, status, created_at")
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }

  return NextResponse.json({ appointments: data ?? [] });
}

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = createAppointmentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid appointment payload." },
      { status: 400 },
    );
  }

  const { orgId, patientId, clinicianUserId, roomLabel, startsAtIso, endsAtIso } =
    parsed.data;
  if (new Date(startsAtIso) >= new Date(endsAtIso)) {
    return NextResponse.json(
      { error: "Appointment end time must be after start time." },
      { status: 400 },
    );
  }

  const { data, error } = await supabase
    .from("appointments")
    .insert({
      org_id: orgId,
      patient_id: patientId,
      clinician_user_id: clinicianUserId,
      room_label: roomLabel ?? null,
      time_range: `[${startsAtIso},${endsAtIso})`,
      status: "booked",
      created_by: user.id,
    })
    .select("id, status, time_range")
    .single();

  if (error) {
    // PostgreSQL EXCLUDE USING gist violation -> 409 Conflict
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

  return NextResponse.json({ appointment: data }, { status: 201 });
}
