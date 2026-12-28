"use client";

import type { Route } from "next";
import { useParams } from "next/navigation";
import { LivePrescriptionReview } from "@/components/review/LivePrescriptionReview";

export default function PatientPrescriptionReviewPage() {
  const params = useParams<{ id: string }>();

  return (
    <LivePrescriptionReview
      id={params.id}
      mode="patient"
      backHref={"/patient/prescriptions" as Route}
    />
  );
}
