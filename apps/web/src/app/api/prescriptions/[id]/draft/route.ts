import { NextResponse } from "next/server";
import { z } from "zod";
import {
  confirmPrescriptionDraft,
  draftMedicationInputSchema,
} from "@/lib/patient/prescription-draft-service";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const patchDraftSchema = z.object({
  confirm: z.boolean().optional().default(true),
  medications: z.array(draftMedicationInputSchema).min(1),
});

/**
 * Patient verification & direct reminder activation endpoint.
 * Shares all server logic with the WhatsApp CONFIRM flow via
 * confirmPrescriptionDraft().
 */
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

  const parsed = patchDraftSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid draft payload." },
      { status: 400 },
    );
  }

  const result = await confirmPrescriptionDraft(user.id, id, {
    confirm: parsed.data.confirm,
    medications: parsed.data.medications,
    channel: "web",
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error ?? "Could not confirm prescription." },
      { status: result.status || 400 },
    );
  }

  return NextResponse.json({
    saved: true,
    verifiedMedicineNames: result.verifiedMedicineNames,
    remindersActivated: result.remindersActivated,
    scheduledInstances: result.scheduledInstances,
  });
}
