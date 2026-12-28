"use client";

import { useQuery } from "@tanstack/react-query";
import { Card, SkeletonRow, StatePanel, StatusBadge } from "@/components/ui";
import { SYNTHETIC_AUDIT_LOGS } from "@/lib/portal/synthetic-data";
import type { AuditLogRow } from "@/lib/portal/types";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";

export default function StaffAuditPage() {
  const supabaseReady = isSupabaseEnvConfigured();

  const query = useQuery<AuditLogRow[]>({
    queryKey: ["staff-audit-logs", supabaseReady],
    queryFn: async () => {
      if (!supabaseReady) return SYNTHETIC_AUDIT_LOGS;
      const res = await fetch("/api/staff/audit", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        throw new Error("FORBIDDEN");
      }
      if (!res.ok) throw new Error("Failed to load audit logs.");
      const json = (await res.json()) as {
        auditLogs: Array<{
          id: string;
          actor_user_id: string | null;
          actor_role: string | null;
          action: string;
          target_type: string;
          target_id: string | null;
          outcome: "allowed" | "denied";
          created_at: string;
        }>;
      };
      return (json.auditLogs ?? []).map((a) => ({
        id: a.id,
        timestampLabel: new Date(a.created_at).toLocaleString("en-US"),
        actorLabel: a.actor_user_id ? a.actor_user_id.slice(0, 8) : "system",
        role: a.actor_role ?? "user",
        action: a.action,
        target: `${a.target_type}:${a.target_id ?? "-"}`,
        outcome: a.outcome,
        orgName: "Org",
      }));
    },
  });

  const logs = query.data ?? [];
  return (
      <div className="space-y-6">
        <div className="space-y-1">
          <h1 className="text-[20px] font-semibold text-on-surface">
            Audit log (immutable)
          </h1>
          <p className="text-[14px] text-on-surface-muted">
            Tracks access, signed-URL minting, edits, approvals, and authorization grants without logging scan text or PHI.
          </p>
        </div>

        {query.isPending ? (
          <div className="space-y-3" aria-busy="true">
            <SkeletonRow />
            <SkeletonRow />
          </div>
        ) : query.isError ? (
          <StatePanel
            variant="denied"
            title="Org admin access required"
            description="Only organization admins can view audit logs."
          />
        ) : (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead className="border-b border-outline bg-surface-muted">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-on-surface-muted">
                      Timestamp
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-on-surface-muted">
                      Actor / Role
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-on-surface-muted">
                      Action
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-on-surface-muted">
                      Target
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-on-surface-muted">
                      Outcome
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline">
                  {logs.map((log) => (
                    <tr key={log.id} className="hover:bg-surface/60">
                      <td className="tabular-nums whitespace-nowrap px-4 py-3 text-[12px] text-on-surface-muted">
                        {log.timestampLabel}
                      </td>
                      <td className="px-4 py-3 text-[13px] text-on-surface">
                        {log.actorLabel}{" "}
                        <span className="text-on-surface-muted">({log.role})</span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[12px] text-on-surface">
                        {log.action}
                      </td>
                      <td className="px-4 py-3 font-mono text-[12px] text-on-surface-muted">
                        {log.target}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge
                          tone={log.outcome === "allowed" ? "verified" : "danger"}
                          label={log.outcome === "allowed" ? "Allowed" : "Denied"}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>
  );
}
