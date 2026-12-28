"use client";

import { ArrowLeft, CheckCircle2, FileUp, ScanLine } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AlertBanner, Button, Card, LiveRegion, StatusBadge } from "@/components/ui";
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  MAX_UPLOAD_BYTES,
} from "@/lib/schemas/domain";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";

export default function ScanPrescriptionPage() {
  const router = useRouter();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileMeta, setFileMeta] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [uploading, setUploading] = useState(false);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setSubmitted(false);
    setError(null);
    setSelectedFile(null);
    setFileName(null);
    setFileMeta(null);

    if (!file) return;

    if (
      !(ALLOWED_UPLOAD_MIME_TYPES as readonly string[]).includes(file.type)
    ) {
      const msg = "Only JPEG and PNG prescription photos are allowed.";
      setError(msg);
      setAnnouncement(msg);
      return;
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      const msg = "File exceeds the 10 MB upload limit.";
      setError(msg);
      setAnnouncement(msg);
      return;
    }

    setSelectedFile(file);
    setFileName(file.name);
    setFileMeta(`${file.type} · ${(file.size / 1024).toFixed(0)} KB`);
    setAnnouncement(`Selected ${file.name} for upload.`);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile || !fileName) {
      setError("Select a JPEG or PNG prescription photo first.");
      return;
    }

    if (!isSupabaseEnvConfigured()) {
      setSubmitted(true);
      setAnnouncement(
        "Client validation passed. Configure Supabase env vars to upload to private Storage.",
      );
      return;
    }

    setUploading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      const res = await fetch("/api/prescriptions", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json()) as {
        prescription?: { id: string };
        error?: string;
      };
      if (!res.ok || !json.prescription?.id) {
        const msg = json.error ?? "Upload failed.";
        setError(msg);
        setAnnouncement(msg);
        setUploading(false);
        return;
      }
      setAnnouncement("Prescription uploaded and queued for OCR.");
      router.push(`/patient/prescriptions/${json.prescription.id}/review` as Route);
    } catch {
      setError("Network error uploading prescription.");
      setUploading(false);
    }
  };

  return (
    <>
      <LiveRegion message={announcement} />

      <div className="mx-auto max-w-2xl space-y-6">
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => router.push("/patient/prescriptions" as Route)}
            className="inline-flex items-center gap-1 text-[13px] font-medium text-primary hover:underline underline-offset-4"
          >
            <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
            <span>Back to prescriptions</span>
          </button>
          <h1 className="text-[20px] font-semibold leading-[28px] text-on-surface">
            Scan prescription
          </h1>
          <p className="text-[14px] text-on-surface-muted">
            Upload a clear JPEG or PNG photo. Server-side validation checks magic bytes, file size, and decoded pixel dimensions, strips EXIF metadata, and stores the original in a private bucket before enqueueing CPU OCR.
          </p>
        </div>

        <Card className="p-6">
          <form onSubmit={handleSubmit} className="space-y-5">
            <label
              htmlFor="rx-file"
              className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-[12px] border border-dashed border-outline-strong bg-surface p-8 text-center transition-colors hover:border-primary hover:bg-accent-mint/40"
            >
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] bg-accent-mint text-primary">
                <FileUp aria-hidden="true" className="h-5 w-5" />
              </span>
              <span className="text-[14px] font-semibold text-on-surface">
                Choose a prescription photo or take one
              </span>
              <span className="text-[12px] text-on-surface-muted">
                JPEG or PNG · Max 10 MB · EXIF stripped server-side
              </span>
              <input
                id="rx-file"
                type="file"
                accept="image/jpeg,image/png"
                capture="environment"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>

            {fileName && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-outline bg-surface-muted px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-semibold text-on-surface">
                    {fileName}
                  </p>
                  <p className="tabular-nums text-[12px] text-on-surface-muted">
                    {fileMeta} · Client check passed
                  </p>
                </div>
                <StatusBadge tone="info" label="Ready (preview)" />
              </div>
            )}

            {error && (
              <AlertBanner
                tone="danger"
                title="Upload validation failed"
                description={error}
              />
            )}

            {submitted && (
              <AlertBanner
                tone="info"
                title="Preview complete — backend pending"
                description="Private Storage upload, EXIF stripping, and PostgreSQL OCR job enqueueing will execute server-side once Phases 3–5 are wired."
                action={
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      router.push("/patient/prescriptions/rx-4092/review" as Route)
                    }
                  >
                    <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
                    <span>Open sample review screen</span>
                  </Button>
                }
              />
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-outline pt-4">
              <Button
                variant="secondary"
                onClick={() => router.push("/patient" as Route)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={uploading}>
                <ScanLine aria-hidden="true" className="h-4 w-4" />
                <span>{uploading ? "Uploading…" : "Validate & queue scan"}</span>
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </>
  );
}
