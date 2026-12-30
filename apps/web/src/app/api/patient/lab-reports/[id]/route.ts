import { NextResponse } from "next/server";
import { z } from "zod";
import { labTestResultSchema } from "@/lib/ocr/gemini-lab";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const verifyLabSchema = z.object({
  reportTitle: z.string().trim().min(1, "Report title is required."),
  labName: z.string().trim().nullable().optional(),
  doctorName: z.string().trim().nullable().optional(),
  reportDate: z.string().trim().nullable().optional(),
  summary: z.string().trim().nullable().optional(),
  results: z.array(labTestResultSchema).default([]),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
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

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = verifyLabSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid lab report payload." },
      { status: 400 },
    );
  }

  const { data: updated, error } = await supabase
    .from("lab_reports")
    .update({
      report_title: parsed.data.reportTitle,
      lab_name: parsed.data.labName ?? null,
      doctor_name: parsed.data.doctorName ?? null,
      report_date: parsed.data.reportDate ?? null,
      summary: parsed.data.summary ?? null,
      results: parsed.data.results,
      flagged_fields: [],
      status: "verified",
      verified_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select("*")
    .maybeSingle();

  if (error || !updated) {
    return NextResponse.json(
      { error: error?.message ?? "Lab report not found or forbidden." },
      { status: 403 },
    );
  }

  return NextResponse.json({ labReport: updated });
}
