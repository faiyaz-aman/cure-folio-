import "server-only";

import { Type, type Schema } from "@google/genai";
import { z } from "zod";
import { createGeminiClient, isGeminiConfigured } from "@/lib/ai/gemini-client";

export const GEMINI_OCR_MODEL = "gemini-2.5-flash";

export type ConfidenceTier =
  | "auto_verified"
  | "needs_review"
  | "manual_check_required";

/**
 * Confidence tier rules:
 * - 100% (1.0): `auto_verified` — human intervention not required
 * - < 50% (< 0.50): `manual_check_required` — human must manually check
 * - 50%..99%: `needs_review` — review before confirming
 */
export function classifyConfidenceTier(
  confidence: number,
  flaggedFieldsCount: number,
): ConfidenceTier {
  if (confidence >= 1.0 && flaggedFieldsCount === 0) {
    return "auto_verified";
  }
  if (confidence < 0.5) {
    return "manual_check_required";
  }
  return "needs_review";
}

export const geminiHeaderSchema = z.object({
  hospital_name: z.string().trim().nullable(),
  doctor_name: z.string().trim().nullable(),
  patient_name: z.string().trim().nullable(),
  patient_id: z.string().trim().nullable(),
  prescription_date: z.string().trim().nullable(),
  prerequisites: z.array(z.string().trim()).default([]),
});

export const geminiMedicationSchema = z.object({
  medication_name: z.string().trim().nullable(),
  strength_value: z.string().trim().nullable(),
  strength_unit: z.string().trim().nullable(),
  dose_value: z.string().trim().nullable(),
  dose_unit: z.string().trim().nullable(),
  route: z.string().trim().nullable(),
  frequency: z.string().trim().nullable(),
  duration_text: z.string().trim().nullable(),
  original_directions: z.string().trim().nullable(),
  is_prn: z.boolean(),
  flagged_fields: z.array(z.string()),
  confidence: z.number().min(0).max(1),
});

export const geminiOcrResponseSchema = z.object({
  readable: z.boolean(),
  scan_type: z.enum(["printed", "handwritten", "unknown"]),
  raw_text: z.string(),
  failure_reason: z.string().nullable().optional(),
  header: geminiHeaderSchema.default({
    hospital_name: null,
    doctor_name: null,
    patient_name: null,
    patient_id: null,
    prescription_date: null,
    prerequisites: [],
  }),
  medications: z.array(geminiMedicationSchema),
});

export type GeminiOcrHeader = z.infer<typeof geminiHeaderSchema>;
export type GeminiOcrMedication = z.infer<typeof geminiMedicationSchema>;
export type GeminiOcrResponse = z.infer<typeof geminiOcrResponseSchema>;

const RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    readable: {
      type: Type.BOOLEAN,
      description: "True if prescription text is legible; false if blank, blurry, or unreadable.",
    },
    scan_type: {
      type: Type.STRING,
      enum: ["printed", "handwritten", "unknown"],
    },
    raw_text: {
      type: Type.STRING,
      description: "Verbatim prescription text extracted from the image.",
    },
    failure_reason: {
      type: Type.STRING,
      nullable: true,
      description: "Short reason if readable is false; otherwise null.",
    },
    header: {
      type: Type.OBJECT,
      description: "Prescription header metadata & clinical prerequisites stored separately from medicines.",
      properties: {
        hospital_name: { type: Type.STRING, nullable: true },
        doctor_name: { type: Type.STRING, nullable: true },
        patient_name: { type: Type.STRING, nullable: true },
        patient_id: { type: Type.STRING, nullable: true },
        prescription_date: { type: Type.STRING, nullable: true },
        prerequisites: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "Pre-requisites, lab tests, allergies, fasting notes, or special instructions other than medicines.",
        },
      },
      required: [
        "hospital_name",
        "doctor_name",
        "patient_name",
        "patient_id",
        "prescription_date",
        "prerequisites",
      ],
    },
    medications: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          medication_name: { type: Type.STRING, nullable: true },
          strength_value: { type: Type.STRING, nullable: true },
          strength_unit: { type: Type.STRING, nullable: true },
          dose_value: { type: Type.STRING, nullable: true },
          dose_unit: { type: Type.STRING, nullable: true },
          route: { type: Type.STRING, nullable: true },
          frequency: { type: Type.STRING, nullable: true },
          duration_text: { type: Type.STRING, nullable: true },
          original_directions: { type: Type.STRING, nullable: true },
          is_prn: { type: Type.BOOLEAN },
          flagged_fields: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          confidence: {
            type: Type.NUMBER,
            description: "Extraction confidence from 0.0 to 1.0 (1.0 = 100% certain, <0.5 = requires manual human check).",
          },
        },
        required: [
          "medication_name",
          "strength_value",
          "strength_unit",
          "dose_value",
          "dose_unit",
          "route",
          "frequency",
          "duration_text",
          "original_directions",
          "is_prn",
          "flagged_fields",
          "confidence",
        ],
      },
    },
  },
  required: ["readable", "scan_type", "raw_text", "header", "medications"],
};

const SYSTEM_PROMPT = `You are a clinical prescription transcription parser. Extract the prescription HEADER/PREREQUISITES separately from the MEDICATIONS into structured JSON.

PART A — HEADER & PREREQUISITES (stored separately from medicines):
- Extract hospital_name (clinic/hospital name), doctor_name (prescriber name), patient_name, patient_id (MRN/UHID/OPD ID if present), prescription_date, and prerequisites (e.g., lab tests advised, fasting instructions, allergy notes, vitals, follow-up prerequisites).
- Return null for any header field not visible on the prescription.

PART B — MEDICATIONS (strict clinical safety rules):
1. Keep STRENGTH strictly separate from PRESCRIBED DOSE:
   - Example: "Tab. Augmentin 625 mg 1-0-1 x 5 days" -> strength_value: "625", strength_unit: "mg", dose_value: "1", dose_unit: "tablet".
2. Interpret standard & Indian prescription shorthand accurately while preserving original_directions verbatim:
   - "Tab." / "T." -> dose_unit: "tablet", route: "oral"
   - "Cap." / "C." -> dose_unit: "capsule", route: "oral"
   - "Syr." -> dose_unit: "ml", route: "oral"
   - "1-0-1" or "BD" -> frequency: "twice daily"
   - "1-1-1" or "TDS" -> frequency: "three times daily"
   - "1-0-0" or "OD" -> frequency: "once daily"
   - "0-0-1" or "HS" -> frequency: "at bedtime"
   - "x 5 days" / "for 5d" -> duration_text: "5 days"
   - "SOS" / "PRN" / "as needed" -> is_prn: true, frequency: "as needed (PRN)"
3. NEVER invent, guess, or silently auto-correct unclear/illegible fields:
   - Return null for any illegible, missing, or ambiguous field and add its key ("medication_name", "strength", "dose", "route", "frequency", "duration") to flagged_fields.
   - Set confidence to 1.0 ONLY when every field for that medication is 100% legible and unambiguous. Set confidence < 0.50 when handwriting or text is unclear/blurry and needs manual checking.
4. If the image is blank, not a prescription, or completely illegible, set readable: false and medications: [].`;

/**
 * Post-processes Gemini OCR output to guarantee missing/unclear fields are flagged
 * and PRN safety invariants are preserved.
 */
export function normalizeGeminiOcrOutput(raw: GeminiOcrResponse): GeminiOcrResponse {
  const normalizedMeds = raw.medications.map((med) => {
    const flags = new Set(med.flagged_fields);
    if (!med.medication_name) flags.add("medication_name");
    if (!med.strength_value) flags.add("strength");
    if (!med.dose_value) flags.add("dose");
    if (!med.route) flags.add("route");
    if (!med.frequency && !med.is_prn) flags.add("frequency");

    const flagged_fields = Array.from(flags).sort();
    // Never allow 1.0 confidence if any field is flagged
    const confidence =
      flagged_fields.length > 0 ? Math.min(med.confidence, 0.89) : med.confidence;

    return {
      ...med,
      confidence,
      frequency: med.is_prn ? med.frequency || "as needed (PRN)" : med.frequency,
      flagged_fields,
    };
  });

  return {
    ...raw,
    header: {
      ...raw.header,
      prerequisites: (raw.header.prerequisites ?? []).filter((p) => p.length > 0),
    },
    medications: normalizedMeds,
  };
}

export class GeminiOcrError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "GeminiOcrError";
  }
}

export async function extractPrescriptionWithGemini(
  imageBuffer: Buffer,
  mimeType: "image/jpeg" | "image/png",
): Promise<GeminiOcrResponse> {
  if (!isGeminiConfigured()) {
    throw new GeminiOcrError(
      "GEMINI_API_KEY_MISSING",
      "Gemini is not configured on the server (set GEMINI_API_KEY or GEMINI_USE_VERTEX_AI + GOOGLE_CLOUD_PROJECT).",
    );
  }

  const ai = createGeminiClient();

  let responseText: string | undefined;
  try {
    const response = await ai.models.generateContent({
      model: GEMINI_OCR_MODEL,
      contents: [
        {
          inlineData: {
            mimeType,
            data: imageBuffer.toString("base64"),
          },
        },
        SYSTEM_PROMPT,
      ],
      config: {
        responseMimeType: "application/json",
        responseSchema: RESPONSE_SCHEMA,
        temperature: 0.1,
      },
    });
    responseText = response.text;
  } catch (err) {
    throw new GeminiOcrError(
      "GEMINI_API_ERROR",
      err instanceof Error ? err.message : "Gemini OCR request failed.",
    );
  }

  if (!responseText) {
    throw new GeminiOcrError("GEMINI_EMPTY_RESPONSE", "Gemini returned an empty response.");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(responseText);
  } catch {
    throw new GeminiOcrError("GEMINI_INVALID_JSON", "Gemini returned invalid JSON.");
  }

  const validated = geminiOcrResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new GeminiOcrError("GEMINI_SCHEMA_MISMATCH", "Gemini output did not match schema.");
  }

  return normalizeGeminiOcrOutput(validated.data);
}
