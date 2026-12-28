"use client";

import {
  ArrowLeftRight,
  Calendar,
  ClipboardList,
  FileSearch,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
  Users,
} from "lucide-react";
import type { Route } from "next";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { StatusBadge } from "@/components/ui";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";
import { AppShell, type NavItem } from "./AppShell";

export type StaffPreviewRole = "clinician" | "scheduler" | "org_admin";

function breadcrumbForStaffPath(pathname: string): string {
  if (pathname === "/staff") return "Dashboard";
  if (pathname.startsWith("/staff/reviews/")) return "Review prescription";
  if (pathname.startsWith("/staff/reviews")) return "Review queue";
  if (pathname.startsWith("/staff/schedule")) return "Schedule";
  if (pathname.startsWith("/staff/patients")) return "Patient record";
  if (pathname.startsWith("/staff/admin")) return "Org admin";
  if (pathname.startsWith("/staff/audit")) return "Audit log";
  return "Clinic";
}

export interface StaffShellProps {
  breadcrumbLabel?: string;
  activeRole?: StaffPreviewRole;
  headerRight?: ReactNode;
  children: ReactNode;
}

/**
 * Persistent role-filtered Staff Portal shell mounted once in `(staff)/staff/layout.tsx`.
 */
export function StaffShell({
  breadcrumbLabel,
  activeRole = "clinician",
  headerRight,
  children,
}: StaffShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const supabaseReady = isSupabaseEnvConfigured();

  const handleSignOut = async () => {
    const supabase = createSupabaseBrowserClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
    router.push("/login" as Route);
    router.refresh();
  };

  const navItems: NavItem[] = [
    ...(activeRole !== "scheduler"
      ? [
          {
            id: "staff-home",
            label: "Dashboard",
            icon: LayoutDashboard,
            href: "/staff" as Route,
            active: pathname === "/staff",
          },
          {
            id: "reviews",
            label: "Review queue",
            icon: ClipboardList,
            href: "/staff/reviews" as Route,
            active: pathname.startsWith("/staff/reviews"),
          },
        ]
      : []),
    {
      id: "schedule",
      label: "Schedule",
      icon: Calendar,
      href: "/staff/schedule" as Route,
      active: pathname.startsWith("/staff/schedule"),
    },
    ...(activeRole === "clinician"
      ? [
          {
            id: "patient-sample",
            label: "Patients",
            icon: Users,
            href: "/staff/patients/pat-alex" as Route,
            active: pathname.startsWith("/staff/patients"),
          },
        ]
      : []),
    ...(activeRole === "org_admin" || activeRole === "clinician"
      ? [
          {
            id: "admin",
            label: "Org admin",
            icon: ShieldCheck,
            href: "/staff/admin" as Route,
            active: pathname.startsWith("/staff/admin"),
          },
          {
            id: "audit",
            label: "Audit log",
            icon: FileSearch,
            href: "/staff/audit" as Route,
            active: pathname.startsWith("/staff/audit"),
          },
        ]
      : []),
  ];

  const utilityItems: NavItem[] = [
    ...(!supabaseReady
      ? [
          {
            id: "patient-view",
            label: "Patient portal",
            icon: ArrowLeftRight,
            href: "/patient" as Route,
          },
        ]
      : []),
    {
      id: "sign-out",
      label: "Sign out",
      icon: LogOut,
      onSelect: handleSignOut,
    },
  ];

  return (
    <AppShell
      breadcrumbLabel={`Staff · ${breadcrumbLabel ?? breadcrumbForStaffPath(pathname)}`}
      navItems={navItems}
      utilityItems={utilityItems}
      mobilePrimaryIds={
        activeRole === "scheduler"
          ? ["schedule"]
          : ["staff-home", "reviews", "schedule"]
      }
      headerRight={
        <div className="flex items-center gap-2">
          <StatusBadge
            tone={activeRole === "scheduler" ? "neutral" : "verified"}
            label={`Role: ${activeRole}`}
          />
          {headerRight}
        </div>
      }
    >
      {children}
    </AppShell>
  );
}
