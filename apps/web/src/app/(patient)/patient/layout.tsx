import type { ReactNode } from "react";
import { PatientShell } from "@/components/layout/PatientShell";
import { requirePatientPortalAccess } from "@/lib/auth/guards";

export default async function PatientLayout({ children }: { children: ReactNode }) {
  await requirePatientPortalAccess();
  return <PatientShell>{children}</PatientShell>;
}
