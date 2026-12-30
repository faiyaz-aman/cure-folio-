"use client";

import {
  Bell,
  Calendar,
  FileText,
  FolderClock,
  HelpCircle,
  Home,
  LogOut,
  Settings,
  Shield,
  Stethoscope,
} from "lucide-react";
import type { Route } from "next";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { PatientAssistantWidget } from "@/components/assistant/PatientAssistantWidget";
import { ReminderNotificationPoller } from "@/components/reminders/ReminderNotificationPoller";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseEnvConfigured } from "@/lib/supabase/env";
import { AppShell, type NavItem } from "./AppShell";

function breadcrumbForPatientPath(pathname: string): string {
  if (pathname === "/patient" || pathname === "/") return "Overview";
  if (pathname.endsWith("/review")) return "Review prescription";
  if (pathname.endsWith("/new")) return "Scan prescription";
  if (pathname.startsWith("/patient/prescriptions")) return "Prescriptions";
  if (pathname.startsWith("/patient/passport")) return "Health Passport";
  if (pathname.startsWith("/patient/timeline")) return "Timeline";
  if (pathname.startsWith("/patient/interactions")) return "Medication Safety";
  if (pathname.startsWith("/patient/reminders")) return "Reminders";
  if (pathname.startsWith("/patient/appointments")) return "Appointments";
  if (pathname.startsWith("/patient/settings")) return "Settings";
  if (pathname.startsWith("/patient/help")) return "Help";
  return "Patient Portal";
}

export interface PatientShellProps {
  breadcrumbLabel?: string;
  headerRight?: ReactNode;
  pendingReviewCount?: number;
  hasInteractionAlert?: boolean;
  children: ReactNode;
}

/**
 * Persistent Patient Portal shell mounted once in `(patient)/patient/layout.tsx`.
 * Sidebar and top bar stay mounted across all patient route transitions.
 */
export function PatientShell({
  breadcrumbLabel,
  headerRight,
  pendingReviewCount = 0,
  hasInteractionAlert = false,
  children,
}: PatientShellProps) {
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
    {
      id: "overview",
      label: "Overview",
      icon: Home,
      href: "/patient" as Route,
      active: pathname === "/" || pathname === "/patient",
    },
    {
      id: "prescriptions",
      label: "Prescriptions",
      icon: FileText,
      href: "/patient/prescriptions" as Route,
      badgeCount: pendingReviewCount,
      active: pathname.startsWith("/patient/prescriptions"),
    },
    {
      id: "passport",
      label: "Health Passport",
      icon: Shield,
      href: "/patient/passport" as Route,
      active: pathname.startsWith("/patient/passport"),
    },
    {
      id: "timeline",
      label: "Timeline",
      icon: FolderClock,
      href: "/patient/timeline" as Route,
      active: pathname.startsWith("/patient/timeline"),
    },
    {
      id: "safety",
      label: "Medication Safety",
      icon: Shield,
      href: "/patient/interactions" as Route,
      hasWarningDot: hasInteractionAlert,
      active: pathname.startsWith("/patient/interactions"),
    },
    {
      id: "reminders",
      label: "Reminders",
      icon: Bell,
      href: "/patient/reminders" as Route,
      active: pathname.startsWith("/patient/reminders"),
    },
    {
      id: "appointments",
      label: "Appointments",
      icon: Calendar,
      href: "/patient/appointments" as Route,
      active: pathname.startsWith("/patient/appointments"),
    },
  ];

  const utilityItems: NavItem[] = [
    ...(!supabaseReady
      ? [
          {
            id: "staff-portal",
            label: "Staff portal",
            icon: Stethoscope,
            href: "/staff" as Route,
          },
        ]
      : []),
    {
      id: "settings",
      label: "Settings",
      icon: Settings,
      href: "/patient/settings" as Route,
      active: pathname.startsWith("/patient/settings"),
    },
    {
      id: "help",
      label: "Help",
      icon: HelpCircle,
      href: "/patient/help" as Route,
      active: pathname.startsWith("/patient/help"),
    },
    {
      id: "sign-out",
      label: "Sign out",
      icon: LogOut,
      onSelect: handleSignOut,
    },
  ];

  return (
    <AppShell
      breadcrumbLabel={breadcrumbLabel ?? breadcrumbForPatientPath(pathname)}
      navItems={navItems}
      utilityItems={utilityItems}
      mobilePrimaryIds={["overview", "prescriptions", "appointments"]}
      headerRight={headerRight}
    >
      <ReminderNotificationPoller />
      <PatientAssistantWidget />
      {children}
    </AppShell>
  );
}
