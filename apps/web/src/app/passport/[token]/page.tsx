"use client";

import { useQuery } from "@tanstack/react-query";
import { FileText, FlaskConical, Pill, ShieldAlert, ShieldCheck } from "lucide-react";
import { useParams } from "next/navigation";
import { Card, StatusBadge } from "@/components/ui";

interface SharedPassportData {
  patientName: string;
  recipientLabel: string | null;
  expiresAt: string;
  createdAt: string;
  prescriptions: Array<{
    id: string;
    reference_code: string | null;
    hospital_name: string | null;
    doctor_name: string | null;
    prescription_date: string | null;
    prerequisites: string[] | null;
    verified_medicine_names: string[] | null;
    created_at: string;
  }>;
  labReports: Array<{
    id: string;
    report_title: string | null;
    lab_name: string | null;
    doctor_name: string | null;
    report_date: string | null;
    summary: string | null;
    results: Array<{
      test_name: string;
      value: string | null;
      unit: string | null;
      reference_range: string | null;
      flag: string;
    }>;
    status: string;
    created_at: string;
  }>;
  medications: Array<{
    id: string;
    medication_name: string | null;
    strength_value: string | null;
    strength_unit: string | null;
    dose_value: string | null;
    dose_unit: string | null;
    route: string | null;
    frequency: string | null;
    duration_text: string | null;
    original_directions: string | null;
  }>;
}

export default function SharedPassportDoctorPage() {
  const params = useParams<{ token: string }>();
  const token = params.token;

  const query = useQuery<{ passport: SharedPassportData }>({
    queryKey: ["shared-passport", token],
    retry: false,
    queryFn: async () => {
      const res = await fetch(`/api/passport/${encodeURIComponent(token)}`, {
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        passport?: SharedPassportData;
        error?: string;
      };
      if (!res.ok || !json.passport) {
        throw new Error(json.error ?? "Sharing link is unavailable.");
      }
      return { passport: json.passport };
    },
  });

  if (query.isLoading) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-12 text-center text-[14px] text-on-surface-muted">
        Loading shared Health Passport…
      </main>
    );
  }

  if (query.isError || !query.data) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16">
        <Card className="p-6 text-center space-y-3">
          <ShieldAlert aria-hidden="true" className="mx-auto h-8 w-8 text-danger" />
          <h1 className="text-[18px] font-semibold text-on-surface">
            Health Passport Unavailable
          </h1>
          <p className="text-[14px] text-on-surface-muted">
            {query.error instanceof Error
              ? query.error.message
              : "This link may have expired or been revoked by the patient."}
          </p>
        </Card>
      </main>
    );
  }

  const p = query.data.passport;

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <Card className="p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck aria-hidden="true" className="h-5 w-5 text-primary" />
            <h1 className="text-[20px] font-semibold text-on-surface">
              Shared Health Passport · {p.patientName}
            </h1>
          </div>
          <p className="text-[13px] text-on-surface-muted">
            Shared for: {p.recipientLabel || "Visiting clinician"} · Expires{" "}
            {new Date(p.expiresAt).toLocaleString()}
          </p>
        </div>
        <StatusBadge tone="verified" label="Patient-consented view" />
      </Card>

      {p.prescriptions.length > 0 && (
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-[16px] font-semibold text-on-surface">
            <FileText aria-hidden="true" className="h-4 w-4 text-primary" />
            <span>Prescriptions ({p.prescriptions.length})</span>
          </h2>
          <div className="grid gap-3">
            {p.prescriptions.map((rx) => (
              <Card key={rx.id} className="p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-on-surface">
                    {rx.reference_code || "Prescription"}
                  </span>
                  <span className="text-[12px] text-on-surface-muted">
                    {rx.prescription_date || new Date(rx.created_at).toLocaleDateString()}
                  </span>
                </div>
                <p className="text-[13px] text-on-surface-muted">
                  {[rx.hospital_name, rx.doctor_name].filter(Boolean).join(" · ") ||
                    "Clinic details not specified"}
                </p>
                {rx.verified_medicine_names && rx.verified_medicine_names.length > 0 && (
                  <p className="text-[13px] text-on-surface">
                    <strong>Verified medicines:</strong>{" "}
                    {rx.verified_medicine_names.join(", ")}
                  </p>
                )}
                {rx.prerequisites && rx.prerequisites.length > 0 && (
                  <p className="text-[12px] text-on-surface-muted">
                    <strong>Prerequisites / notes:</strong>{" "}
                    {rx.prerequisites.join("; ")}
                  </p>
                )}
              </Card>
            ))}
          </div>
        </section>
      )}

      {p.medications.length > 0 && (
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-[16px] font-semibold text-on-surface">
            <Pill aria-hidden="true" className="h-4 w-4 text-primary" />
            <span>Medications ({p.medications.length})</span>
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {p.medications.map((m) => (
              <Card key={m.id} className="p-4 space-y-1">
                <p className="font-semibold text-on-surface">
                  {[m.medication_name, m.strength_value, m.strength_unit]
                    .filter(Boolean)
                    .join(" ")}
                </p>
                <p className="text-[13px] text-on-surface-muted">
                  {[
                    m.dose_value ? `Take ${m.dose_value} ${m.dose_unit ?? ""}`.trim() : null,
                    m.route,
                    m.frequency,
                    m.duration_text,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {m.original_directions && (
                  <p className="text-[12px] text-on-surface-muted">
                    Directions: {m.original_directions}
                  </p>
                )}
              </Card>
            ))}
          </div>
        </section>
      )}

      {p.labReports.length > 0 && (
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-[16px] font-semibold text-on-surface">
            <FlaskConical aria-hidden="true" className="h-4 w-4 text-primary" />
            <span>Lab Reports ({p.labReports.length})</span>
          </h2>
          <div className="grid gap-4">
            {p.labReports.map((lab) => (
              <Card key={lab.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-on-surface">
                      {lab.report_title || "Lab Report"}
                    </h3>
                    <p className="text-[12px] text-on-surface-muted">
                      {[lab.lab_name, lab.doctor_name, lab.report_date]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <StatusBadge
                    tone={lab.status === "verified" ? "verified" : "warning"}
                    label={lab.status === "verified" ? "Verified" : "Unverified"}
                  />
                </div>
                {lab.summary && (
                  <p className="text-[13px] text-on-surface">{lab.summary}</p>
                )}
                {lab.results.length > 0 && (
                  <div className="overflow-x-auto rounded-[8px] border border-outline">
                    <table className="w-full text-left text-[13px]">
                      <thead className="bg-surface text-[12px] text-on-surface-muted">
                        <tr>
                          <th className="px-3 py-2">Test</th>
                          <th className="px-3 py-2">Result</th>
                          <th className="px-3 py-2">Reference</th>
                          <th className="px-3 py-2">Flag</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-outline">
                        {lab.results.map((r, idx) => (
                          <tr key={`${r.test_name}-${idx}`}>
                            <td className="px-3 py-1.5 font-medium">{r.test_name}</td>
                            <td className="px-3 py-1.5 tabular-nums">
                              {[r.value, r.unit].filter(Boolean).join(" ") || "—"}
                            </td>
                            <td className="px-3 py-1.5 text-on-surface-muted">
                              {r.reference_range || "—"}
                            </td>
                            <td className="px-3 py-1.5 capitalize">{r.flag}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
