import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const intakeSchema = z.object({
  reminderInstanceId: z.string().uuid(),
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

  const [{ data: deliveries, error: delErr }, { data: intakeEvents }] =
    await Promise.all([
      supabase
        .from("reminder_deliveries")
        .select("id, reminder_instance_id, channel, payload_summary, delivered_at")
        .order("delivered_at", { ascending: false })
        .limit(50),
      supabase
        .from("reminder_intake_events")
        .select("id, reminder_instance_id, recorded_at")
        .order("recorded_at", { ascending: false })
        .limit(50),
    ]);

  if (delErr) {
    return NextResponse.json({ error: delErr.message }, { status: 403 });
  }

  return NextResponse.json({
    deliveries: deliveries ?? [],
    intakeEvents: intakeEvents ?? [],
  });
}

/**
 * Records an optional patient-confirmed intake ("Mark as taken") separately from
 * immutable reminder_deliveries.
 */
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

  const parsed = intakeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid reminderInstanceId." },
      { status: 400 },
    );
  }

  const { data: patient } = await supabase
    .from("patient_profiles")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!patient) {
    return NextResponse.json({ error: "Patient profile not found." }, { status: 403 });
  }

  const { data, error } = await supabase
    .from("reminder_intake_events")
    .upsert(
      {
        reminder_instance_id: parsed.data.reminderInstanceId,
        patient_id: patient.id,
      },
      { onConflict: "reminder_instance_id,patient_id" },
    )
    .select("id, recorded_at")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }

  return NextResponse.json({ intakeEvent: data }, { status: 201 });
}
