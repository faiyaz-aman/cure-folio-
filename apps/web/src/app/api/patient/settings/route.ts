import { NextResponse } from "next/server";
import { z } from "zod";
import {
  PatientSettingsError,
  updatePatientSettings,
} from "@/lib/patient/settings-service";
import {
  normalizeReminderPreferences,
  reminderPreferencesSchema,
} from "@/lib/reminders/frequency";
import { ianaTimezoneSchema } from "@/lib/schemas/domain";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const settingsSchema = z.object({
  timezone: ianaTimezoneSchema,
  reminderPreferences: reminderPreferencesSchema.optional(),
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

  const { data: profile } = await supabase
    .from("profiles")
    .select("timezone, full_name, reminder_preferences")
    .eq("id", user.id)
    .maybeSingle();

  return NextResponse.json({
    timezone: profile?.timezone ?? "UTC",
    fullName: profile?.full_name ?? "",
    reminderPreferences: normalizeReminderPreferences(
      profile?.reminder_preferences,
    ),
  });
}

export async function PATCH(request: Request) {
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = settingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid settings." },
      { status: 400 },
    );
  }

  try {
    const result = await updatePatientSettings(
      user.id,
      {
        timezone: parsed.data.timezone,
        reminderPreferences: parsed.data.reminderPreferences,
      },
      { channel: "web" },
    );
    return NextResponse.json({
      saved: true,
      timezone: result.timezone,
      reminderPreferences: result.reminderPreferences,
      updatedSchedules: result.updatedSchedules,
    });
  } catch (err) {
    if (err instanceof PatientSettingsError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.status },
      );
    }
    return NextResponse.json(
      { error: "Could not update settings." },
      { status: 500 },
    );
  }
}
