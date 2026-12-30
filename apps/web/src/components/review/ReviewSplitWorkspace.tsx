"use client";

import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  FileImage,
  ShieldCheck,
  Sparkles,
  UserPen,
} from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  AlertBanner,
  Button,
  Card,
  LiveRegion,
  StatusBadge,
} from "@/components/ui";
import { cn } from "@/lib/cn";
import type {
  PrescriptionReviewRecord,
  ReviewMedicationField,
} from "@/lib/portal/types";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";

export interface ReviewSplitWorkspaceProps {
  record: PrescriptionReviewRecord;
  mode: "patient" | "clinician";
  backHref: Route;
  signedImageUrl?: string | null;
}

/**
 * HIGHEST-POLISH SCREEN — Split-Pane Prescription Review Workspace.
 * - Desktop: side-by-side synthetic scan canvas with interactive bounding boxes + editable clinical fields.
 * - Mobile: effortless Radix Tabs toggle between Scan Image and Fields.
 * - Enforces strength ≠ prescribed dose, missing fields left blank & flagged, fuzzy matching suggests only,
 *   PRN instructions NEVER converted to fixed reminder times. Patients may save patient-reported drafts and
 *   self-activate non-PRN reminders (kept distinct from clinician verification); clinicians approve as verified.
 */
export function ReviewSplitWorkspace({
  record,
  mode,
  backHref,
  signedImageUrl,
}: ReviewSplitWorkspaceProps) {
  const router = useRouter();
  const [meds, setMeds] = useState<ReviewMedicationField[]>(record.medications);
  const [selectedBoxId, setSelectedBoxId] = useState<string>(
    record.boxes.find((b) => b.flagged)?.id ?? record.boxes[0]?.id ?? "",
  );
  const [showRawOcr, setShowRawOcr] = useState(false);
  const [mobilePane, setMobilePane] = useState<"image" | "fields">("fields");
  const [announcement, setAnnouncement] = useState("");
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const supabaseReady = isSupabaseEnvConfigured();

  const updateMed = (
    medId: string,
    patch: Partial<ReviewMedicationField>,
    clearFlag?: string,
  ) => {
    setMeds((prev) =>
      prev.map((m) => {
        if (m.id !== medId) return m;
        const flaggedFields = clearFlag
          ? m.flaggedFields.filter((f) => f !== clearFlag)
          : m.flaggedFields;
        return { ...m, ...patch, flaggedFields };
      }),
    );
    setSavedNotice(null);
  };

  const applySuggestion = (medId: string, suggestion: string) => {
    const cleanName = suggestion.replace(/\s*\([^)]*\)\s*$/, "");
    updateMed(medId, { medicationName: cleanName }, "medicationName");
    setAnnouncement(`Applied suggestion ${cleanName} to medication name.`);
  };

  const totalFlagged = meds.reduce((acc, m) => acc + m.flaggedFields.length, 0);

  const handleSavePatientDraft = async () => {
    if (supabaseReady) {
      setSaving(true);
      try {
        const res = await fetch(`/api/prescriptions/${record.id}/draft`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            medications: meds.map((m) => ({
              id: m.id,
              medicationName: m.medicationName,
              strengthValue: m.strengthValue || null,
              strengthUnit: m.strengthUnit || null,
              doseValue: m.doseValue || null,
              doseUnit: m.doseUnit || null,
              route: m.route || null,
              frequency: m.frequency || null,
              durationText: m.durationText || null,
              originalDirections: m.originalDirections || null,
              isPrn: m.isPrn,
            })),
          }),
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          setSavedNotice(err.error ?? "Failed to save draft.");
          setSaving(false);
          return;
        }
      } catch {
        setSavedNotice("Network error saving draft.");
        setSaving(false);
        return;
      }
      setSaving(false);
    }

    setMeds((prev) =>
      prev.map((m) => ({
        ...m,
        sourceType: "patient_reported",
        activeForReminders: !m.isPrn,
      })),
    );
    const activeCount = meds.filter((m) => !m.isPrn).length;
    const msg = supabaseReady
      ? `Saved ${meds.map((m) => m.medicationName).filter(Boolean).join(", ")} as patient-reported under ${record.referenceCode} and activated ${activeCount} non-PRN reminder schedule(s).`
      : "Saved patient-reported draft & scheduled reminders (preview mode — connect Supabase to persist).";
    setSavedNotice(msg);
    setAnnouncement(msg);
  };

  const handleClinicianApprove = async () => {
    if (totalFlagged > 0) {
      const msg = "Resolve all flagged fields before clinician approval.";
      setSavedNotice(msg);
      setAnnouncement(msg);
      return;
    }

    if (supabaseReady) {
      setSaving(true);
      try {
        const res = await fetch(`/api/staff/reviews/${record.id}/approve`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            medications: meds.map((m) => ({
              id: m.id,
              medicationName: m.medicationName,
              strengthValue: m.strengthValue || null,
              strengthUnit: m.strengthUnit || null,
              doseValue: m.doseValue || null,
              doseUnit: m.doseUnit || null,
              route: m.route,
              frequency: m.frequency,
              durationText: m.durationText || null,
              originalDirections: m.originalDirections || null,
              isPrn: m.isPrn,
              activateReminders: !m.isPrn,
              localTimes: ["08:00"],
            })),
          }),
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          setSavedNotice(err.error ?? "Clinician approval failed.");
          setSaving(false);
          return;
        }
      } catch {
        setSavedNotice("Network error approving prescription.");
        setSaving(false);
        return;
      }
      setSaving(false);
    }

    setMeds((prev) =>
      prev.map((m) => ({
        ...m,
        sourceType: "clinician_verified",
        verificationState: "clinician_verified",
        activeForReminders: !m.isPrn, // PRN never converted to fixed dose times
      })),
    );
    const msg = supabaseReady
      ? "Marked clinician-verified. Non-PRN medications activated for reminders; PRN entries kept without fixed dose times."
      : "Preview: Marked clinician-verified. Non-PRN medications eligible for reminders; PRN entries kept without fixed dose times.";
    setSavedNotice(msg);
    setAnnouncement(msg);
  };

  const ScanPanel = (
    <div className="space-y-4">
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline bg-surface-muted px-4 py-2.5">
          <div className="flex items-center gap-2">
            <FileImage aria-hidden="true" className="h-4 w-4 text-primary" />
            <span className="text-[13px] font-semibold text-on-surface">
              Original scan · {record.scanType}
            </span>
          </div>
          <span className="tabular-nums text-[12px] text-on-surface-muted">
            Short-lived signed URL (Phase 3)
          </span>
        </div>

        {/* Scan preview: real short-lived signed URL when available, else synthetic canvas */}
        <div className="p-4">
          {signedImageUrl ? (
            <div className="overflow-hidden rounded-[10px] border border-outline bg-surface p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={signedImageUrl}
                alt={`Uploaded prescription ${record.referenceCode}`}
                className="mx-auto max-h-[540px] w-auto rounded-[6px] object-contain"
              />
            </div>
          ) : (
            <div className="relative mx-auto aspect-[3/4] w-full max-w-md rounded-[10px] border border-outline bg-surface p-5 shadow-card">
              <div className="border-b border-outline pb-3">
                <p className="text-[13px] font-semibold text-on-surface">
                  {record.clinicLabel}
                </p>
                <p className="text-[12px] text-on-surface-muted">
                  {record.prescriberLabel} · {record.referenceCode}
                </p>
              </div>

              <div className="mt-4 space-y-5 text-[13px] italic text-on-surface-muted">
                <p>
                  1. Amoxicillin 500 mg × 14 caps
                  <br />
                  Sig: Take 1 cap twice daily for 7 days
                </p>
                <p>
                  2. Metformin 500 mg × 30 tabs
                  <br />
                  Sig: 1 tab{" "}
                  <span className="rounded-[4px] border border-warning-outline bg-warning-container px-1 text-on-warning-container not-italic font-medium">
                    once daily? / evening
                  </span>{" "}
                  · 30 days
                </p>
                <p>
                  3. Acetaminophen 500 mg × 20 tabs
                  <br />
                  Sig: 1 tab PO PRN pain
                </p>
              </div>

              {/* Interactive Bounding Box Overlay */}
              {record.boxes.map((box) => {
                const selected = selectedBoxId === box.id;
                return (
                  <button
                    key={box.id}
                    type="button"
                    onClick={() => {
                      setSelectedBoxId(box.id);
                      setAnnouncement(`Focused OCR box: ${box.label}`);
                    }}
                    aria-label={`Select OCR region: ${box.label}`}
                    style={{
                      left: `${box.x}%`,
                      top: `${box.y}%`,
                      width: `${box.w}%`,
                      height: `${box.h}%`,
                    }}
                    className={cn(
                      "absolute rounded-[6px] border-2 transition-colors",
                      box.flagged
                        ? selected
                          ? "border-warning bg-warning-container/25"
                          : "border-warning-outline bg-warning-container/10 hover:bg-warning-container/20"
                        : selected
                          ? "border-primary bg-accent-mint/20"
                          : "border-primary/40 bg-transparent hover:border-primary",
                    )}
                  >
                    <span className="sr-only">{box.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[12px] text-on-surface-muted">
            <span className="tabular-nums">
              Synthetic scan representation · Bounding boxes map 1:1 to fields
            </span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setShowRawOcr((prev) => !prev)}
            >
              <Eye aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{showRawOcr ? "Hide raw OCR" : "Show raw OCR"}</span>
            </Button>
          </div>

          {showRawOcr && (
            <pre className="mt-3 overflow-x-auto rounded-[8px] border border-outline bg-surface p-3 font-mono text-[12px] leading-5 text-on-surface">
              {record.rawOcrFullText}
            </pre>
          )}
        </div>
      </Card>
    </div>
  );

  const header = record.header;
  const hasHeaderMetadata = Boolean(
    header?.hospitalName ||
      header?.doctorName ||
      header?.patientNameOnRx ||
      header?.patientIdOnRx ||
      header?.prescriptionDate ||
      (header?.prerequisites && header.prerequisites.length > 0),
  );

  const manualCheckCount = meds.filter(
    (m) => m.confidenceTier === "manual_check_required" || (m.ocrConfidence !== undefined && m.ocrConfidence !== null && m.ocrConfidence < 0.5),
  ).length;

  const FieldsPanel = (
    <div className="space-y-4">
      {hasHeaderMetadata && (
        <Card className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-2">
            <h2 className="text-[14px] font-semibold text-on-surface">
              Prescription details &amp; prerequisites (stored separately)
            </h2>
            {record.confidenceTier === "auto_verified" ? (
              <StatusBadge tone="verified" label="100% · Auto-verified (no human intervention needed)" />
            ) : record.confidenceTier === "manual_check_required" ? (
              <StatusBadge tone="danger" label="< 50% · Manual human check required" />
            ) : record.overallConfidence !== undefined && record.overallConfidence !== null ? (
              <StatusBadge
                tone="warning"
                label={`${Math.round(record.overallConfidence * 100)}% · Needs review`}
              />
            ) : null}
          </div>

          <dl className="grid grid-cols-1 gap-3 text-[13px] sm:grid-cols-2">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-on-surface-muted">Hospital / Clinic</dt>
              <dd className="text-on-surface">{header?.hospitalName || "Not detected"}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-on-surface-muted">Doctor</dt>
              <dd className="text-on-surface">{header?.doctorName || "Not detected"}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-on-surface-muted">Patient Name / ID on Rx</dt>
              <dd className="text-on-surface">
                {[header?.patientNameOnRx, header?.patientIdOnRx].filter(Boolean).join(" · ") || "Not detected"}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-on-surface-muted">Prescription Date</dt>
              <dd className="tabular-nums text-on-surface">{header?.prescriptionDate || "Not detected"}</dd>
            </div>
          </dl>

          {header?.prerequisites && header.prerequisites.length > 0 && (
            <div className="border-t border-outline pt-2.5">
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.04em] text-on-surface-muted">
                Prerequisites &amp; clinical notes
              </p>
              <ul className="list-disc space-y-0.5 pl-4 text-[13px] text-on-surface">
                {header.prerequisites.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}

      {manualCheckCount > 0 && (
        <AlertBanner
          tone="danger"
          title={`Manual human check required (${manualCheckCount} ${manualCheckCount === 1 ? "medicine" : "medicines"} below 50% confidence)`}
          description="Confidence is below 50%. Inspect the prescription image carefully and verify the medicine name and instructions."
        />
      )}

      {totalFlagged > 0 && (
        <AlertBanner
          tone="warning"
          title={`${totalFlagged} uncertain ${totalFlagged === 1 ? "field requires" : "fields require"} review`}
          description="Missing or ambiguous clinical fields remain blank and flagged. Fuzzy matching offers suggestions only and never silently overwrites text."
        />
      )}

      {meds.map((med, idx) => {
        const isSelected = selectedBoxId === med.boxId;
        const routeFlagged = med.flaggedFields.includes("route");
        const freqFlagged = med.flaggedFields.includes("frequency");

        return (
          <Card
            key={med.id}
            className={cn(
              "overflow-hidden transition-colors",
              isSelected && "border-primary",
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline bg-surface-muted px-4 py-2.5">
              <button
                type="button"
                onClick={() => setSelectedBoxId(med.boxId)}
                className="text-left text-[14px] font-semibold text-on-surface hover:text-primary"
              >
                {idx + 1}. {med.medicationName || "Unnamed medication"}
              </button>

              <div className="flex flex-wrap items-center gap-1.5">
                {typeof med.ocrConfidence === "number" && (
                  <StatusBadge
                    tone={
                      med.confidenceTier === "auto_verified"
                        ? "verified"
                        : med.ocrConfidence < 0.5
                          ? "danger"
                          : "warning"
                    }
                    label={
                      med.confidenceTier === "auto_verified"
                        ? "100% · Auto"
                        : med.ocrConfidence < 0.5
                          ? `${Math.round(med.ocrConfidence * 100)}% · Check manually`
                          : `${Math.round(med.ocrConfidence * 100)}%`
                    }
                  />
                )}
                {med.isPrn && (
                  <StatusBadge tone="neutral" label="PRN · No fixed times" />
                )}
                <StatusBadge
                  tone={
                    med.verificationState === "clinician_verified"
                      ? "verified"
                      : med.sourceType === "patient_reported"
                        ? "patient_reported"
                        : "warning"
                  }
                  label={
                    med.verificationState === "clinician_verified"
                      ? "Clinician-verified"
                      : med.sourceType === "patient_reported"
                        ? "Patient-reported"
                        : "OCR draft"
                  }
                />
              </div>
            </div>

            <div className="space-y-4 p-4">
              {/* Medication name + Fuzzy match suggestions */}
              <div className="space-y-1.5">
                <label
                  htmlFor={`${med.id}-name`}
                  className="block text-[12px] font-semibold text-on-surface-muted"
                >
                  Medication name
                </label>
                <input
                  id={`${med.id}-name`}
                  type="text"
                  value={med.medicationName}
                  onChange={(e) =>
                    updateMed(med.id, { medicationName: e.target.value })
                  }
                  className="w-full rounded-[8px] border border-outline bg-surface-card px-3 py-2 text-[14px] text-on-surface focus:border-primary"
                />
                {med.fuzzySuggestions.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-on-surface-muted">
                      <Sparkles aria-hidden="true" className="h-3 w-3 text-primary" />
                      Suggestions:
                    </span>
                    {med.fuzzySuggestions.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => applySuggestion(med.id, s)}
                        className="rounded-[5px] border border-outline bg-surface px-2 py-0.5 text-[11px] font-medium text-on-surface hover:border-primary hover:bg-accent-mint"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Strength STRICTLY SEPARATE from Prescribed Dose */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="space-y-1">
                  <label
                    htmlFor={`${med.id}-str-val`}
                    className="block text-[12px] font-semibold text-on-surface-muted"
                  >
                    Strength
                  </label>
                  <input
                    id={`${med.id}-str-val`}
                    type="text"
                    value={med.strengthValue}
                    onChange={(e) =>
                      updateMed(med.id, { strengthValue: e.target.value })
                    }
                    className="tabular-nums w-full rounded-[8px] border border-outline bg-surface-card px-3 py-1.5 text-[14px] text-on-surface"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor={`${med.id}-str-unit`}
                    className="block text-[12px] font-semibold text-on-surface-muted"
                  >
                    Strength unit
                  </label>
                  <input
                    id={`${med.id}-str-unit`}
                    type="text"
                    value={med.strengthUnit}
                    onChange={(e) =>
                      updateMed(med.id, { strengthUnit: e.target.value })
                    }
                    className="w-full rounded-[8px] border border-outline bg-surface-card px-3 py-1.5 text-[14px] text-on-surface"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor={`${med.id}-dose-val`}
                    className="block text-[12px] font-semibold text-on-surface-muted"
                  >
                    Prescribed dose
                  </label>
                  <input
                    id={`${med.id}-dose-val`}
                    type="text"
                    value={med.doseValue}
                    onChange={(e) =>
                      updateMed(med.id, { doseValue: e.target.value })
                    }
                    className="tabular-nums w-full rounded-[8px] border border-outline bg-surface-card px-3 py-1.5 text-[14px] text-on-surface"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor={`${med.id}-dose-unit`}
                    className="block text-[12px] font-semibold text-on-surface-muted"
                  >
                    Dose unit
                  </label>
                  <input
                    id={`${med.id}-dose-unit`}
                    type="text"
                    value={med.doseUnit}
                    onChange={(e) =>
                      updateMed(med.id, { doseUnit: e.target.value })
                    }
                    className="w-full rounded-[8px] border border-outline bg-surface-card px-3 py-1.5 text-[14px] text-on-surface"
                  />
                </div>
              </div>

              {/* Route, Frequency, Duration */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div
                  className={cn(
                    "space-y-1 rounded-[8px]",
                    routeFlagged &&
                      "border border-warning-outline bg-warning-container p-2",
                  )}
                >
                  <label
                    htmlFor={`${med.id}-route`}
                    className={cn(
                      "flex items-center justify-between text-[12px] font-semibold",
                      routeFlagged
                        ? "text-on-warning-container"
                        : "text-on-surface-muted",
                    )}
                  >
                    <span>Route</span>
                    {routeFlagged && (
                      <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5 text-warning" />
                    )}
                  </label>
                  <input
                    id={`${med.id}-route`}
                    type="text"
                    placeholder="Missing — enter route"
                    value={med.route}
                    onChange={(e) =>
                      updateMed(med.id, { route: e.target.value }, "route")
                    }
                    className="w-full rounded-[6px] border border-outline bg-surface-card px-2.5 py-1.5 text-[14px] text-on-surface placeholder:text-on-surface-muted"
                  />
                </div>

                <div
                  className={cn(
                    "space-y-1 rounded-[8px]",
                    freqFlagged &&
                      "border border-warning-outline bg-warning-container p-2",
                  )}
                >
                  <label
                    htmlFor={`${med.id}-freq`}
                    className={cn(
                      "flex items-center justify-between text-[12px] font-semibold",
                      freqFlagged
                        ? "text-on-warning-container"
                        : "text-on-surface-muted",
                    )}
                  >
                    <span>Frequency</span>
                    {freqFlagged && (
                      <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5 text-warning" />
                    )}
                  </label>
                  <input
                    id={`${med.id}-freq`}
                    type="text"
                    placeholder="Uncertain — confirm"
                    value={med.frequency}
                    onChange={(e) =>
                      updateMed(
                        med.id,
                        { frequency: e.target.value },
                        "frequency",
                      )
                    }
                    className="w-full rounded-[6px] border border-outline bg-surface-card px-2.5 py-1.5 text-[14px] text-on-surface placeholder:text-on-surface-muted"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor={`${med.id}-dur`}
                    className="block text-[12px] font-semibold text-on-surface-muted"
                  >
                    Duration
                  </label>
                  <input
                    id={`${med.id}-dur`}
                    type="text"
                    value={med.durationText}
                    placeholder="Optional / ongoing"
                    onChange={(e) =>
                      updateMed(med.id, { durationText: e.target.value })
                    }
                    className="tabular-nums w-full rounded-[8px] border border-outline bg-surface-card px-3 py-1.5 text-[14px] text-on-surface placeholder:text-on-surface-muted"
                  />
                </div>
              </div>

              {/* Original directions + PRN checkbox */}
              <div className="space-y-1.5">
                <label
                  htmlFor={`${med.id}-dir`}
                  className="block text-[12px] font-semibold text-on-surface-muted"
                >
                  Original directions (verbatim)
                </label>
                <input
                  id={`${med.id}-dir`}
                  type="text"
                  value={med.originalDirections}
                  onChange={(e) =>
                    updateMed(med.id, { originalDirections: e.target.value })
                  }
                  className="w-full rounded-[8px] border border-outline bg-surface-card px-3 py-1.5 text-[13px] text-on-surface"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-outline pt-2.5 text-[12px] text-on-surface-muted">
                <label className="inline-flex items-center gap-2 font-medium text-on-surface">
                  <input
                    type="checkbox"
                    checked={med.isPrn}
                    onChange={(e) =>
                      updateMed(med.id, {
                        isPrn: e.target.checked,
                        activeForReminders: e.target.checked
                          ? false
                          : med.activeForReminders,
                      })
                    }
                    className="h-4 w-4 rounded border-outline-strong text-primary"
                  />
                  <span>As-needed (PRN) — never schedule fixed dose times</span>
                </label>
                <span className="font-mono text-[11px]">{med.provenanceNote}</span>
              </div>
            </div>
          </Card>
        );
      })}

      {/* Role-aware Action Footer */}
      <Card className="p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <p className="text-[13px] font-semibold text-on-surface">
              {mode === "clinician"
                ? "Clinician verification & reminder activation"
                : "Save patient report & activate reminders"}
            </p>
            <p className="text-[12px] text-on-surface-muted">
              {mode === "clinician"
                ? "Approving marks verified records clinician_verified and activates reminders for non-PRN items only."
                : "Saving stores verified medicines in your health record and schedules Web Notification reminders for non-PRN items using your Settings times."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {mode === "patient" ? (
              <Button variant="primary" onClick={handleSavePatientDraft} disabled={saving}>
                <UserPen aria-hidden="true" className="h-4 w-4" />
                <span>{saving ? "Saving…" : "Save & activate reminders"}</span>
              </Button>
            ) : (
              <Button
                variant="primary"
                onClick={handleClinicianApprove}
                disabled={totalFlagged > 0 || saving}
              >
                <ShieldCheck aria-hidden="true" className="h-4 w-4" />
                <span>{saving ? "Approving…" : "Approve & activate reminders"}</span>
              </Button>
            )}
          </div>
        </div>

        {savedNotice && (
          <p className="mt-3 flex items-center gap-2 rounded-[8px] border border-outline bg-accent-mint px-3 py-2 text-[13px] text-on-accent-mint">
            <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
            <span>{savedNotice}</span>
          </p>
        )}
      </Card>
    </div>
  );

  return (
    <div className="space-y-5">
      <LiveRegion message={announcement} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => router.push(backHref)}
            className="inline-flex items-center gap-1 text-[13px] font-medium text-primary hover:underline underline-offset-4"
          >
            <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
            <span>Back</span>
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[20px] font-semibold leading-[28px] text-on-surface">
              Review {record.referenceCode} · {record.patientName}
            </h1>
            <StatusBadge
              tone={totalFlagged > 0 ? "warning" : "verified"}
              label={
                totalFlagged > 0
                  ? `${totalFlagged} flagged`
                  : "Ready for approval"
              }
            />
          </div>
          <p className="text-[13px] text-on-surface-muted">
            {record.clinicLabel} · Uploaded {record.uploadedAtLabel} · Synthetic review fixture
          </p>
        </div>
      </div>

      {/* Mobile: Effortless single-instance Image ↔ Fields Toggle */}
      <div
        role="tablist"
        aria-label="Review view mode"
        className="grid w-full grid-cols-2 rounded-[10px] border border-outline bg-surface p-1 lg:hidden"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === "image"}
          onClick={() => setMobilePane("image")}
          className={cn(
            "rounded-[6px] px-3 py-1.5 text-[13px] font-medium transition-colors",
            mobilePane === "image"
              ? "bg-surface-card text-on-surface shadow-card"
              : "text-on-surface-muted hover:text-on-surface",
          )}
        >
          Scan image
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === "fields"}
          onClick={() => setMobilePane("fields")}
          className={cn(
            "rounded-[6px] px-3 py-1.5 text-[13px] font-medium transition-colors",
            mobilePane === "fields"
              ? "bg-surface-card text-on-surface shadow-card"
              : "text-on-surface-muted hover:text-on-surface",
          )}
        >
          Fields {totalFlagged > 0 ? `(${totalFlagged})` : ""}
        </button>
      </div>

      {/* Single DOM instance: side-by-side on desktop, toggled pane on mobile */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div
          className={cn(
            "lg:sticky lg:top-20 lg:col-span-5 lg:block",
            mobilePane === "image" ? "block" : "hidden",
          )}
        >
          {ScanPanel}
        </div>
        <div
          className={cn(
            "lg:col-span-7 lg:block",
            mobilePane === "fields" ? "block" : "hidden",
          )}
        >
          {FieldsPanel}
        </div>
      </div>
    </div>
  );
}
