"use client";

import { ArrowRight } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { Button, Card, StatusBadge } from "@/components/ui";
import type { PrescriptionListItem } from "@/lib/portal/types";

function badgeForStatus(status: PrescriptionListItem["status"]) {
  switch (status) {
    case "queued":
      return { tone: "queued" as const, label: "Queued" };
    case "processing":
      return { tone: "processing" as const, label: "Processing" };
    case "needs_review":
      return { tone: "warning" as const, label: "Needs review" };
    case "approved":
      return { tone: "verified" as const, label: "Verified" };
    case "failed":
      return { tone: "danger" as const, label: "Failed" };
  }
}

export function ReviewQueueTable({
  rows,
  compact = false,
}: {
  rows: PrescriptionListItem[];
  compact?: boolean;
}) {
  const router = useRouter();

  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-4 border-b border-outline px-5 py-3.5">
        <h2 className="text-[15px] font-semibold text-on-surface">
          Review queue
        </h2>
        {compact && (
          <button
            type="button"
            onClick={() => router.push("/staff/reviews" as Route)}
            className="whitespace-nowrap text-[13px] font-medium text-primary hover:underline underline-offset-4"
          >
            View all
          </button>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead className="border-b border-outline bg-surface-muted">
            <tr>
              <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-on-surface-muted">
                Rx
              </th>
              <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-on-surface-muted">
                Patient
              </th>
              <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-on-surface-muted">
                Scan type
              </th>
              <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-on-surface-muted">
                Flagged
              </th>
              <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-on-surface-muted">
                Status
              </th>
              <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-on-surface-muted">
                Uploaded
              </th>
              <th scope="col" className="px-4 py-2.5 text-right text-[12px] font-semibold text-on-surface-muted">
                Action
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-outline">
            {rows.map((row) => {
              const badge = badgeForStatus(row.status);
              return (
                <tr key={row.id} className="hover:bg-surface/60">
                  <td className="px-4 py-3 text-[13px] font-semibold text-on-surface whitespace-nowrap">
                    {row.referenceCode}
                  </td>
                  <td className="px-4 py-3 text-[13px] text-on-surface">
                    {row.patientName}
                  </td>
                  <td className="px-4 py-3 text-[13px] text-on-surface-muted">
                    {row.scanType}
                  </td>
                  <td className="tabular-nums px-4 py-3 text-[13px] text-on-surface-muted">
                    {row.flaggedCount}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge tone={badge.tone} label={badge.label} />
                  </td>
                  <td className="tabular-nums whitespace-nowrap px-4 py-3 text-[13px] text-on-surface-muted">
                    {row.uploadedAtLabel}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        router.push(`/staff/reviews/${row.id}` as Route)
                      }
                    >
                      <span>Review</span>
                      <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
