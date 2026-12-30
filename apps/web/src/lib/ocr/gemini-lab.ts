import "server-only";

import { Type, type Schema } from "@google/genai";
import { z } from "zod";
import { createGeminiClient, isGeminiConfigured } from "@/lib/ai/gemini-client";
import { GEMINI_OCR_MODEL, GeminiOcrError } from "./gemini";

export const labTestResultSchema = z.object({
  test_name: z.string().trim().min(1),
  value: z.string().trim().nullable(),
  unit: z.string().trim().nullable(),
  reference_range: z.string().trim().nullable(),
  flag: z.enum(["normal", "high", "low", "abnormal", "unknown"]).default("unknown"),
});

export const geminiLabReportSchema = z.object({
  readable: z.boolean(),
  raw_text: z.string(),
  failure_reason: z.string().nullable().optional(),
  report_title: z.string().trim().nullable(),
  lab_name: z.string().trim().nullable(),
  doctor_name: z.string().trim().nullable(),
  patient_name: z.string().trim().nullable(),
  report_date: z.string().trim().nullable(),
  summary: z.string().trim().nullable(),
  results: z.array(labTestResultSchema),
  flagged_fields: z.array(z.string()).default([]),
});

export type LabTestResult = z.infer<typeof labTestResultSchema>;
export type GeminiLabReportResponse = z.infer<typeof geminiLabReportSchema>;

const LAB_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    readable: { type: Type.BOOLEAN },
    raw_text: { type: Type.STRING },
    failure_reason: { type: Type.STRING, nullable: true },
    report_title: {
      type: Type.STRING,
      nullable: true,
      description: "E.g. Complete Blood Count (CBC), Lipid Profile, HbA1c",
    },
    lab_name: { type: Type.STRING, nullable: true },
    doctor_name: { type: Type.STRING, nullable: true },
    patient_name: { type: Type.STRING, nullable: true },
    report_date: { type: Type.STRING, nullable: true },
    summary: {
      type: Type.STRING,
      nullable: true,
      description: "Short objective summary of key findings on the lab report.",
    },
    results: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          test_name: { type: Type.STRING },
          value: { type: Type.STRING, nullable: true },
          unit: { type: Type.STRING, nullable: true },
          reference_range: { type: Type.STRING, nullable: true },
          flag: {
            type: Type.STRING,
            enum: ["normal", "high", "low", "abnormal", "unknown"],
          },
        },
        required: ["test_name", "value", "unit", "reference_range", "flag"],
      },
    },
    flagged_fields: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
  required: [
    "readable",
    "raw_text",
    "report_title",
    "lab_name",
    "doctor_name",
    "patient_name",
    "report_date",
    "summary",
    "results",
    "flagged_fields",
  ],
};

const LAB_SYSTEM_PROMPT = `You are a clinical lab report transcription parser. Extract lab report metadata and test results into structured JSON.
Rules:
1. Extract report_title, lab_name, doctor_name, patient_name, report_date, and a brief factual summary.
2. Extract each lab parameter into results: test_name, value, unit, reference_range, and flag ("normal", "high", "low", "abnormal", or "unknown").
3. Never invent or guess illegible values. Set null for unclear fields and list them in flagged_fields.
4. If the image is blank or unreadable, set readable: false and results: [].`;

export async function extractLabReportWithGemini(
  imageBuffer: Buffer,
  mimeType: "image/jpeg" | "image/png",
): Promise<GeminiLabReportResponse> {
  if (!isGeminiConfigured()) {
    throw new GeminiOcrError(
      "GEMINI_API_KEY_MISSING",
      "Gemini is not configured on the server (set GEMINI_API_KEY or GEMINI_USE_VERTEX_AI + GOOGLE_CLOUD_PROJECT).",
    );
  }

  const ai = createGeminiClient();
  const response = await ai.models.generateContent({
    model: GEMINI_OCR_MODEL,
    contents: [
      {
        role: "user",
        parts: [
          {
            inlineData: {
              mimeType,
              data: imageBuffer.toString("base64"),
            },
          },
          { text: "Extract all lab report details and test values from this image." },
        ],
      },
    ],
    config: {
      systemInstruction: LAB_SYSTEM_PROMPT,
      responseMimeType: "application/json",
      responseSchema: LAB_RESPONSE_SCHEMA,
      temperature: 0.1,
    },
  });

  const text = response.text;
  if (!text) {
    throw new GeminiOcrError("OCR_EMPTY_RESPONSE", "Gemini returned an empty response.");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(text);
  } catch {
    throw new GeminiOcrError("OCR_INVALID_JSON", "Gemini returned invalid JSON.");
  }

  const validated = geminiLabReportSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new GeminiOcrError("OCR_SCHEMA_MISMATCH", validated.error.message);
  }
  return validated.data;
}
