// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  classifyConfidenceTier,
  geminiOcrResponseSchema,
  normalizeGeminiOcrOutput,
} from "./gemini";

vi.mock("server-only", () => ({}));

describe("Gemini OCR structured output normalization", () => {
  it("keeps strength separate from dose and interprets Indian shorthand", () => {
    const sample = geminiOcrResponseSchema.parse({
      readable: true,
      scan_type: "handwritten",
      raw_text: "Tab. Augmentin 625 mg 1-0-1 x 5 days",
      medications: [
        {
          medication_name: "Augmentin",
          strength_value: "625",
          strength_unit: "mg",
          dose_value: "1",
          dose_unit: "tablet",
          route: "oral",
          frequency: "twice daily",
          duration_text: "5 days",
          original_directions: "1-0-1 x 5 days",
          is_prn: false,
          flagged_fields: [],
          confidence: 0.93,
        },
      ],
    });

    const normalized = normalizeGeminiOcrOutput(sample);
    const med = normalized.medications[0]!;
    expect(med.strength_value).toBe("625");
    expect(med.strength_unit).toBe("mg");
    expect(med.dose_value).toBe("1");
    expect(med.dose_unit).toBe("tablet");
    expect(med.frequency).toBe("twice daily");
    expect(med.flagged_fields).toEqual([]);
  });

  it("flags missing/unclear fields and preserves PRN without fixed times", () => {
    const sample = geminiOcrResponseSchema.parse({
      readable: true,
      scan_type: "handwritten",
      raw_text: "Tab. Paracetamol 500 mg SOS",
      medications: [
        {
          medication_name: "Paracetamol",
          strength_value: "500",
          strength_unit: "mg",
          dose_value: null,
          dose_unit: null,
          route: null,
          frequency: null,
          duration_text: null,
          original_directions: "SOS",
          is_prn: true,
          flagged_fields: [],
          confidence: 0.65,
        },
      ],
    });

    const normalized = normalizeGeminiOcrOutput(sample);
    const med = normalized.medications[0]!;
    expect(med.is_prn).toBe(true);
    expect(med.frequency).toBe("as needed (PRN)");
    expect(med.flagged_fields).toContain("dose");
    expect(med.flagged_fields).toContain("route");
  });

  it("classifies 100% as auto_verified and <50% as manual_check_required", () => {
    expect(classifyConfidenceTier(1.0, 0)).toBe("auto_verified");
    expect(classifyConfidenceTier(0.85, 0)).toBe("needs_review");
    expect(classifyConfidenceTier(0.49, 0)).toBe("manual_check_required");
    expect(classifyConfidenceTier(1.0, 1)).toBe("needs_review");
  });
});
