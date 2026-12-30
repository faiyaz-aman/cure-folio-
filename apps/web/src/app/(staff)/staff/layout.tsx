import type { ReactNode } from "react";
import { StaffShell } from "@/components/layout/StaffShell";
import { requireStaffPortalAccess } from "@/lib/auth/guards";

export default async function StaffLayout({ children }: { children: ReactNode }) {
  await requireStaffPortalAccess();
  return <StaffShell>{children}</StaffShell>;
}
