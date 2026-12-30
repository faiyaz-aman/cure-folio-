"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  FileText,
  FlaskConical,
  Link2,
  Pill,
  ShieldCheck,
  ShieldOff,
  Upload,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Button, Card, StatusBadge } from "@/components/ui";
import { cn } from "@/lib/cn";
import { ALLOWED_UPLOAD_MIME_TYPES, MAX_UPLOAD_BYTES } from "@/lib/schemas/domain";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";

interface LabResultRow {
  test_name: string;
  value: string | null;
  unit: string | null;
  reference_range: string | null;
  flag: "normal" | "high" | "low" | "abnormal" | "unknown";
}

interface LabReportRow {
  id: string;
  report_title: string | null;
  lab_name: string | null;
  doctor_name: string | null;
  report_date: string | null;
  summary: string | null;
  results: LabResultRow[];
  flagged_fields: string[];
  status: "processing" | "needs_review" | "verified" | "failed";
  verified_at: string | null;
  created_at: string;
}

interface PrescriptionRow {
  id: string;
  reference_code: string | null;
  scan_type: string | null;
  status: string;
  verification_state?: string;
  hospital_name: string | null;
  doctor_name: string | null;
  prescription_date: string | null;
  verified_medicine_names: string[] | null;
  created_at: string;
}

interface MedicationRow {
  id: string;
  prescription_id: string | null;
  medication_name: string | null;
  strength_value: string | null;
  strength_unit: string | null;
  dose_value: string | null;
  dose_unit: string | null;
  frequency: string | null;
  duration_text: string | null;
  patient_verified_at: string | null;
  verification_state: string;
  created_at: string;
}

interface ShareAccessLog {
  id: string;
  accessed_at: string;
  viewer_hint: string | null;
  ip_prefix: string | null;
}

interface PassportShareRow {
  id: string;
  share_token: string;
  recipient_label: string | null;
  selected_prescriptions: string[];
  selected_lab_reports: string[];
  selected_medications: string[];
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
  accessLogs: ShareAccessLog[];
}

interface PassportResponse {
  prescriptions: PrescriptionRow[];
  labReports: LabReportRow[];
  medications: MedicationRow[];
  shares: PassportShareRow[];
}

type CategoryFilter = "all" | "prescription" | "lab" | "medication";

export default function PatientPassportPage() {
  const supabaseReady = isSupabaseEnvConfigured();
  const queryClient = useQueryClient();

  const [filter, setFilter] = useState<CategoryFilter>("all");
  const [selectedRx, setSelectedRx] = useState<Set<string>>(new Set());
  const [selectedLabs, setSelectedLabs] = useState<Set<string>>(new Set());
  const [selectedMeds, setSelectedMeds] = useState<Set<string>>(new Set());

  const [recipientLabel, setRecipientLabel] = useState("");
  const [expiresInHours, setExpiresInHours] = useState(24);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedLogShareId, setExpandedLogShareId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [labUploading, setLabUploading] = useState(false);
  const [labError, setLabError] = useState<string | null>(null);
  const [editingLab, setEditingLab] = useState<LabReportRow | null>(null);

  const passportQuery = useQuery<PassportResponse>({
    queryKey: ["patient-passport"],
    enabled: supabaseReady,
    queryFn: async () => {
      const res = await fetch("/api/patient/passport", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load Health Passport.");
      setNowMs(Date.now());
      return (await res.json()) as PassportResponse;
    },
  });

  const verifyLabMutation = useMutation({
    mutationFn: async (lab: LabReportRow) => {
      const res = await fetch(`/api/patient/lab-reports/${lab.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportTitle: lab.report_title || "Lab Report",
          labName: lab.lab_name,
          doctorName: lab.doctor_name,
          reportDate: lab.report_date,
          summary: lab.summary,
          results: lab.results,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? "Verification failed.");
      }
      return res.json();
    },
    onSuccess: () => {
      setEditingLab(null);
      void queryClient.invalidateQueries({ queryKey: ["patient-passport"] });
    },
  });

  const createShareMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/patient/passport/shares", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipientLabel: recipientLabel.trim() || undefined,
          expiresInHours,
          selectedPrescriptions: Array.from(selectedRx),
          selectedLabReports: Array.from(selectedLabs),
          selectedMedications: Array.from(selectedMeds),
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? "Failed to create sharing link.");
      }
      return (await res.json()) as { share: PassportShareRow; shareUrl: string };
    },
    onSuccess: () => {
      setRecipientLabel("");
      setSelectedRx(new Set());
      setSelectedLabs(new Set());
      setSelectedMeds(new Set());
      void queryClient.invalidateQueries({ queryKey: ["patient-passport"] });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: async (shareId: string) => {
      const res = await fetch(`/api/patient/passport/shares/${shareId}/revoke`, {
        method: "PATCH",
      });
      if (!res.ok) throw new Error("Failed to revoke link.");
      return res.json();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["patient-passport"] });
    },
  });

  const handleLabUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setLabError(null);

    if (!(ALLOWED_UPLOAD_MIME_TYPES as readonly string[]).includes(file.type)) {
      setLabError("Only JPEG and PNG lab report images are supported.");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setLabError("File exceeds 10 MB limit.");
      return;
    }

    setLabUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/patient/lab-reports", {
        method: "POST",
        body: fd,
      });
      const json = (await res.json()) as { labReport?: LabReportRow; error?: string };
      if (!res.ok || !json.labReport) {
        setLabError(json.error ?? "Lab report extraction failed.");
      } else {
        setEditingLab(json.labReport);
        void queryClient.invalidateQueries({ queryKey: ["patient-passport"] });
      }
    } catch {
      setLabError("Network error uploading lab report.");
    } finally {
      setLabUploading(false);
    }
  };

  const timelineItems = useMemo(() => {
    const data = passportQuery.data;
    if (!data) return [];

    const rxItems = data.prescriptions.map((p) => ({
      kind: "prescription" as const,
      id: p.id,
      sortAt: p.created_at,
      title: p.reference_code || "Prescription",
      subtitle: [p.hospital_name, p.doctor_name, p.prescription_date]
        .filter(Boolean)
        .join(" · ") || `${p.scan_type || "Scanned"} prescription`,
      detail:
        p.verified_medicine_names && p.verified_medicine_names.length > 0
          ? `Medicines: ${p.verified_medicine_names.join(", ")}`
          : `Status: ${p.status}`,
      verified: p.status === "approved" || p.verification_state === "clinician_verified",
      reviewHref: `/patient/prescriptions/${p.id}/review` as Route,
      raw: p,
    }));

    const labItems = data.labReports.map((l) => ({
      kind: "lab" as const,
      id: l.id,
      sortAt: l.created_at,
      title: l.report_title || "Lab Report",
      subtitle: [l.lab_name, l.doctor_name, l.report_date]
        .filter(Boolean)
        .join(" · ") || "Uploaded lab report",
      detail:
        l.summary ||
        `${l.results.length} parameter(s) extracted`,
      verified: l.status === "verified",
      raw: l,
    }));

    const medItems = data.medications.map((m) => ({
      kind: "medication" as const,
      id: m.id,
      sortAt: m.created_at,
      title: [m.medication_name, m.strength_value, m.strength_unit]
        .filter(Boolean)
        .join(" ") || "Medication",
      subtitle: [
        m.dose_value ? `Take ${m.dose_value} ${m.dose_unit ?? ""}`.trim() : null,
        m.frequency,
        m.duration_text,
      ]
        .filter(Boolean)
        .join(" · ") || "Dosage details",
      detail: m.patient_verified_at
        ? "Verified by patient"
        : "Pending verification",
      verified: Boolean(m.patient_verified_at) || m.verification_state === "clinician_verified",
      raw: m,
    }));

    return [...rxItems, ...labItems, ...medItems]
      .filter((item) => filter === "all" || item.kind === filter)
      .sort((a, b) => b.sortAt.localeCompare(a.sortAt));
  }, [passportQuery.data, filter]);

  const toggleSelection = (kind: "prescription" | "lab" | "medication", id: string) => {
    const setter =
      kind === "prescription"
        ? setSelectedRx
        : kind === "lab"
          ? setSelectedLabs
          : setSelectedMeds;
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const totalSelected = selectedRx.size + selectedLabs.size + selectedMeds.size;

  const copyShareUrl = async (share: PassportShareRow) => {
    const fullUrl = `${window.location.origin}/passport/${share.share_token}`;
    await navigator.clipboard.writeText(fullUrl).catch(() => null);
    setCopiedId(share.id);
    window.setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-[22px] font-semibold leading-[30px] text-on-surface">
            Health Passport
          </h1>
          <p className="text-[14px] text-on-surface-muted">
            Upload prescriptions & lab reports, verify Gemini extractions, and share selected records via time-limited links.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={"/patient/prescriptions/new" as Route}
            className="inline-flex items-center gap-2 rounded-[8px] border border-outline bg-surface-card px-3 py-2 text-[13px] font-medium text-on-surface hover:bg-surface"
          >
            <FileText aria-hidden="true" className="h-4 w-4 text-primary" />
            <span>Upload Prescription</span>
          </Link>

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-[8px] bg-primary px-3 py-2 text-[13px] font-medium text-on-primary hover:opacity-95">
            <Upload aria-hidden="true" className="h-4 w-4" />
            <span>{labUploading ? "Extracting lab report…" : "Upload Lab Report"}</span>
            <input
              type="file"
              accept="image/jpeg,image/png"
              className="hidden"
              disabled={labUploading || !supabaseReady}
              onChange={(e) => void handleLabUpload(e)}
            />
          </label>
        </div>
      </div>

      {labError && (
        <Card className="border-danger-outline bg-danger-container p-3 text-[13px] text-on-danger-container">
          {labError}
        </Card>
      )}

      {/* Inline Lab Report Verification Modal/Card */}
      {editingLab && (
        <Card className="border-primary/40 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[16px] font-semibold text-on-surface">
                Verify Extracted Lab Report
              </h2>
              <p className="text-[12px] text-on-surface-muted">
                Review Gemini&apos;s extracted parameters before saving to your Health Passport.
              </p>
            </div>
            <StatusBadge tone="warning" label="Needs verification" />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              type="text"
              value={editingLab.report_title ?? ""}
              onChange={(e) =>
                setEditingLab({ ...editingLab, report_title: e.target.value })
              }
              placeholder="Report title (e.g. CBC)"
              className="rounded-[8px] border border-outline bg-surface-card px-3 py-2 text-[13px]"
            />
            <input
              type="text"
              value={editingLab.lab_name ?? ""}
              onChange={(e) =>
                setEditingLab({ ...editingLab, lab_name: e.target.value })
              }
              placeholder="Laboratory name"
              className="rounded-[8px] border border-outline bg-surface-card px-3 py-2 text-[13px]"
            />
            <input
              type="text"
              value={editingLab.doctor_name ?? ""}
              onChange={(e) =>
                setEditingLab({ ...editingLab, doctor_name: e.target.value })
              }
              placeholder="Referring doctor"
              className="rounded-[8px] border border-outline bg-surface-card px-3 py-2 text-[13px]"
            />
            <input
              type="text"
              value={editingLab.report_date ?? ""}
              onChange={(e) =>
                setEditingLab({ ...editingLab, report_date: e.target.value })
              }
              placeholder="Report date"
              className="rounded-[8px] border border-outline bg-surface-card px-3 py-2 text-[13px]"
            />
          </div>

          {editingLab.results.length > 0 && (
            <div className="overflow-x-auto rounded-[8px] border border-outline">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-surface text-[12px] text-on-surface-muted">
                  <tr>
                    <th className="px-3 py-2">Test</th>
                    <th className="px-3 py-2">Value</th>
                    <th className="px-3 py-2">Unit</th>
                    <th className="px-3 py-2">Ref Range</th>
                    <th className="px-3 py-2">Flag</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline">
                  {editingLab.results.map((r, i) => (
                    <tr key={`${r.test_name}-${i}`}>
                      <td className="px-3 py-1.5 font-medium">{r.test_name}</td>
                      <td className="px-3 py-1.5">
                        <input
                          type="text"
                          value={r.value ?? ""}
                          onChange={(e) => {
                            const next = [...editingLab.results];
                            next[i] = { ...r, value: e.target.value };
                            setEditingLab({ ...editingLab, results: next });
                          }}
                          className="w-24 rounded border border-outline px-2 py-1 text-[12px]"
                        />
                      </td>
                      <td className="px-3 py-1.5 text-on-surface-muted">{r.unit ?? "—"}</td>
                      <td className="px-3 py-1.5 text-on-surface-muted">
                        {r.reference_range ?? "—"}
                      </td>
                      <td className="px-3 py-1.5">
                        <select
                          value={r.flag}
                          onChange={(e) => {
                            const next = [...editingLab.results];
                            next[i] = {
                              ...r,
                              flag: e.target.value as LabResultRow["flag"],
                            };
                            setEditingLab({ ...editingLab, results: next });
                          }}
                          className="rounded border border-outline px-2 py-1 text-[12px]"
                        >
                          <option value="normal">normal</option>
                          <option value="high">high</option>
                          <option value="low">low</option>
                          <option value="abnormal">abnormal</option>
                          <option value="unknown">unknown</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex items-center gap-2">
            <Button
              variant="primary"
              disabled={verifyLabMutation.isPending}
              onClick={() => verifyLabMutation.mutate(editingLab)}
            >
              <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
              <span>
                {verifyLabMutation.isPending
                  ? "Saving…"
                  : "Verify & save to Health Passport"}
              </span>
            </Button>
            <Button variant="secondary" onClick={() => setEditingLab(null)}>
              Cancel
            </Button>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Chronological Health Passport Records */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1 rounded-[999px] border border-outline bg-surface p-1">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "prescription", label: "Prescriptions" },
                  { id: "lab", label: "Lab Reports" },
                  { id: "medication", label: "Medications" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={cn(
                    "rounded-[999px] px-3 py-1 text-[12px] font-medium transition-colors",
                    filter === tab.id
                      ? "bg-primary text-on-primary"
                      : "text-on-surface-muted hover:text-on-surface",
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <span className="text-[12px] text-on-surface-muted">
              Check records to include in a doctor share link
            </span>
          </div>

          <Card className="divide-y divide-outline overflow-hidden">
            {passportQuery.isLoading ? (
              <div className="p-6 text-[13px] text-on-surface-muted">
                Loading your Health Passport…
              </div>
            ) : timelineItems.length === 0 ? (
              <div className="p-8 text-center text-[14px] text-on-surface-muted">
                No records yet. Upload a prescription or lab report to build your Health Passport.
              </div>
            ) : (
              timelineItems.map((item) => {
                const isSelected =
                  item.kind === "prescription"
                    ? selectedRx.has(item.id)
                    : item.kind === "lab"
                      ? selectedLabs.has(item.id)
                      : selectedMeds.has(item.id);
                const Icon =
                  item.kind === "prescription"
                    ? FileText
                    : item.kind === "lab"
                      ? FlaskConical
                      : Pill;

                return (
                  <div
                    key={`${item.kind}-${item.id}`}
                    className="flex items-start justify-between gap-3 p-4 hover:bg-surface/50"
                  >
                    <label className="flex items-start gap-3 min-w-0 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelection(item.kind, item.id)}
                        className="mt-1 h-4 w-4 rounded border-outline-strong text-primary"
                      />
                      <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-accent-mint text-primary">
                        <Icon aria-hidden="true" className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-[14px] font-semibold text-on-surface">
                          {item.title}
                        </p>
                        <p className="text-[12px] text-on-surface-muted">
                          {item.subtitle}
                        </p>
                        <p className="text-[12px] text-on-surface">{item.detail}</p>
                      </div>
                    </label>

                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <StatusBadge
                        tone={item.verified ? "verified" : "warning"}
                        label={item.verified ? "Verified" : "Needs review"}
                      />
                      <span className="text-[11px] tabular-nums text-on-surface-muted">
                        {new Date(item.sortAt).toLocaleDateString("en-US", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}
                      </span>
                      {item.kind === "lab" && !item.verified && (
                        <button
                          type="button"
                          onClick={() => setEditingLab(item.raw as LabReportRow)}
                          className="text-[12px] font-medium text-primary hover:underline"
                        >
                          Verify report
                        </button>
                      )}
                      {item.kind === "prescription" && !item.verified && "reviewHref" in item && (
                        <Link
                          href={item.reviewHref}
                          className="text-[12px] font-medium text-primary hover:underline"
                        >
                          Review scan
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </Card>
        </div>

        {/* Consent-Based Sharing & Access History */}
        <div className="lg:col-span-5 space-y-5">
          <Card className="p-5 space-y-4">
            <div className="flex items-center gap-2">
              <ShieldCheck aria-hidden="true" className="h-4 w-4 text-primary" />
              <h2 className="text-[15px] font-semibold text-on-surface">
                Share with visiting doctor
              </h2>
            </div>
            <p className="text-[12px] text-on-surface-muted">
              Selected records: <strong className="text-on-surface">{totalSelected}</strong>. Only checked records will be visible on the generated link.
            </p>

            <div className="space-y-3">
              <input
                type="text"
                value={recipientLabel}
                onChange={(e) => setRecipientLabel(e.target.value)}
                placeholder="Doctor / Clinic name (e.g. Dr. Mehta · Cardiology)"
                className="w-full rounded-[8px] border border-outline bg-surface-card px-3 py-2 text-[13px]"
              />
              <div className="flex items-center gap-2">
                <Clock aria-hidden="true" className="h-4 w-4 text-on-surface-muted" />
                <select
                  value={expiresInHours}
                  onChange={(e) => setExpiresInHours(Number(e.target.value))}
                  className="flex-1 rounded-[8px] border border-outline bg-surface-card px-3 py-2 text-[13px]"
                >
                  <option value={1}>Expires in 1 hour</option>
                  <option value={24}>Expires in 24 hours</option>
                  <option value={168}>Expires in 7 days</option>
                  <option value={720}>Expires in 30 days</option>
                </select>
              </div>
              <Button
                variant="primary"
                className="w-full"
                disabled={totalSelected === 0 || createShareMutation.isPending}
                onClick={() => createShareMutation.mutate()}
              >
                <Link2 aria-hidden="true" className="h-4 w-4" />
                <span>
                  {createShareMutation.isPending
                    ? "Generating link…"
                    : "Generate time-limited link"}
                </span>
              </Button>
              {createShareMutation.isError && (
                <p className="text-[12px] text-danger">
                  {(createShareMutation.error as Error).message}
                </p>
              )}
            </div>
          </Card>

          {/* Share Links & Access History */}
          <Card className="p-5 space-y-4">
            <h2 className="text-[15px] font-semibold text-on-surface">
              Share links & access history
            </h2>

            {(passportQuery.data?.shares ?? []).length === 0 ? (
              <p className="text-[13px] text-on-surface-muted">
                No sharing links created yet.
              </p>
            ) : (
              <ul className="space-y-3">
                {passportQuery.data?.shares.map((share) => {
                  const isRevoked = Boolean(share.revoked_at);
                  const isExpired = new Date(share.expires_at).getTime() <= nowMs;
                  const statusLabel = isRevoked
                    ? "Revoked"
                    : isExpired
                      ? "Expired"
                      : "Active";
                  const statusTone = isRevoked
                    ? "danger"
                    : isExpired
                      ? "neutral"
                      : "verified";
                  const recordCount =
                    share.selected_prescriptions.length +
                    share.selected_lab_reports.length +
                    share.selected_medications.length;

                  return (
                    <li
                      key={share.id}
                      className="rounded-[10px] border border-outline bg-surface p-3 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-semibold text-on-surface">
                            {share.recipient_label || "Visiting clinician"}
                          </p>
                          <p className="text-[11px] text-on-surface-muted">
                            {recordCount} record(s) · Expires{" "}
                            {new Date(share.expires_at).toLocaleString()}
                          </p>
                        </div>
                        <StatusBadge tone={statusTone} label={statusLabel} />
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {!isRevoked && !isExpired && (
                          <>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => void copyShareUrl(share)}
                            >
                              <Copy aria-hidden="true" className="h-3.5 w-3.5" />
                              <span>
                                {copiedId === share.id ? "Copied!" : "Copy link"}
                              </span>
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => revokeMutation.mutate(share.id)}
                            >
                              <ShieldOff aria-hidden="true" className="h-3.5 w-3.5" />
                              <span>Revoke</span>
                            </Button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedLogShareId(
                              expandedLogShareId === share.id ? null : share.id,
                            )
                          }
                          className="inline-flex items-center gap-1 text-[12px] font-medium text-primary hover:underline"
                        >
                          <Eye aria-hidden="true" className="h-3.5 w-3.5" />
                          <span>
                            Access history ({share.accessLogs.length})
                          </span>
                        </button>
                      </div>

                      {expandedLogShareId === share.id && (
                        <div className="mt-2 rounded-[8px] border border-outline bg-surface-card p-2.5 space-y-1.5">
                          {share.accessLogs.length === 0 ? (
                            <p className="text-[11px] text-on-surface-muted">
                              Not opened yet.
                            </p>
                          ) : (
                            share.accessLogs.map((log) => (
                              <div
                                key={log.id}
                                className="flex items-center justify-between text-[11px] text-on-surface-muted"
                              >
                                <span>
                                  {log.viewer_hint || "Browser"}
                                  {log.ip_prefix ? ` (${log.ip_prefix})` : ""}
                                </span>
                                <span className="tabular-nums">
                                  {new Date(log.accessed_at).toLocaleString()}
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
