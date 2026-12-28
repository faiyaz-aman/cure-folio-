"use client";

import { useQuery } from "@tanstack/react-query";
import { Card, SkeletonRow, StatePanel, StatusBadge } from "@/components/ui";
import { SYNTHETIC_MEMBERS } from "@/lib/portal/synthetic-data";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";

interface StaffAdminResponse {
  memberships: Array<{
    id: string;
    org_id: string;
    user_id: string;
    role: string;
    active: boolean;
  }>;
  authorizations: Array<{
    id: string;
    patient_id: string;
    scope: string;
    granted_at: string;
  }>;
}

export default function StaffAdminPage() {
  const supabaseReady = isSupabaseEnvConfigured();

  const query = useQuery<StaffAdminResponse>({
    queryKey: ["staff-admin", supabaseReady],
    enabled: supabaseReady,
    queryFn: async () => {
      const res = await fetch("/api/staff/admin", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) throw new Error("FORBIDDEN");
      if (!res.ok) throw new Error("Failed to load org memberships.");
      return (await res.json()) as StaffAdminResponse;
    },
  });

  return (
      <div className="space-y-6">
        <div className="space-y-1">
          <h1 className="text-[20px] font-semibold text-on-surface">
            Organization memberships &amp; patient grants
          </h1>
          <p className="text-[14px] text-on-surface-muted">
            Scoped to your organization via Row-Level Security.
          </p>
        </div>

        {supabaseReady ? (
          query.isPending ? (
            <SkeletonRow className="h-48" />
          ) : query.isError ? (
            <StatePanel
              variant="denied"
              title="Org admin access required"
              description="Only organization admins can manage clinic memberships and patient grants."
            />
          ) : (
            <Card className="overflow-hidden">
              <div className="border-b border-outline bg-surface-muted px-5 py-3">
                <h2 className="text-[14px] font-semibold text-on-surface">
                  Memberships ({query.data?.memberships.length ?? 0})
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead className="border-b border-outline bg-surface-muted">
                    <tr>
                      <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-on-surface-muted">
                        User ID
                      </th>
                      <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-on-surface-muted">
                        Role
                      </th>
                      <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-on-surface-muted">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline">
                    {(query.data?.memberships ?? []).map((m) => (
                      <tr key={m.id}>
                        <td className="px-4 py-3 font-mono text-[12px] text-on-surface">
                          {m.user_id}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge tone="neutral" label={m.role} />
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge
                            tone={m.active ? "verified" : "danger"}
                            label={m.active ? "Active" : "Inactive"}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )
        ) : (
          <Card className="overflow-hidden">
            <div className="border-b border-outline bg-surface-muted px-5 py-3">
              <h2 className="text-[14px] font-semibold text-on-surface">
                Memberships · Linden Community Clinic (preview)
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead className="border-b border-outline bg-surface-muted">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-on-surface-muted">
                      Name
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-on-surface-muted">
                      Role
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-on-surface-muted">
                      Access scope
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-on-surface-muted">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline">
                  {SYNTHETIC_MEMBERS.map((m) => (
                    <tr key={m.id}>
                      <td className="px-4 py-3">
                        <p className="text-[14px] font-semibold text-on-surface">{m.name}</p>
                        <p className="text-[12px] text-on-surface-muted">{m.email}</p>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge tone="neutral" label={m.role} />
                      </td>
                      <td className="px-4 py-3 text-[13px] text-on-surface-muted">
                        {m.scopeSummary}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge tone="verified" label="Active" />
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
