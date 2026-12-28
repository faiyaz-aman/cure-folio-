import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  HelpCircle,
  Loader2,
  ShieldCheck,
  UserPen,
} from "lucide-react";
import { cn } from "@/lib/cn";

export type StatusTone =
  | "neutral"
  | "info"
  | "verified"
  | "warning"
  | "danger"
  | "queued"
  | "processing"
  | "patient_reported";

const toneConfig: Record<
  StatusTone,
  { className: string; Icon: typeof Clock }
> = {
  neutral: {
    className:
      "bg-status-neutral-bg text-status-neutral-fg border-outline",
    Icon: HelpCircle,
  },
  queued: {
    className:
      "bg-status-neutral-bg text-status-neutral-fg border-outline",
    Icon: Clock,
  },
  processing: {
    className:
      "bg-accent-mint text-primary border-outline",
    Icon: Loader2,
  },
  info: {
    className:
      "bg-accent-mint text-on-accent-mint border-outline",
    Icon: CheckCircle2,
  },
  verified: {
    className:
      "bg-accent-mint text-on-accent-mint border-outline",
    Icon: ShieldCheck,
  },
  patient_reported: {
    className:
      "bg-surface-muted text-on-surface border-outline-strong",
    Icon: UserPen,
  },
  warning: {
    className:
      "bg-warning-container text-on-warning-container border-warning-outline",
    Icon: AlertTriangle,
  },
  danger: {
    className:
      "bg-danger-container text-on-danger-container border-danger-outline",
    Icon: AlertCircle,
  },
};

export interface StatusBadgeProps {
  tone: StatusTone;
  label: string;
  className?: string;
  role?: "status" | undefined;
}

/**
 * Semantic status pill always pairing an icon with explicit text label (WCAG 2.2 AA).
 */
export function StatusBadge({ tone, label, className, role }: StatusBadgeProps) {
  const { className: toneClass, Icon } = toneConfig[tone];
  const isSpinning = tone === "processing";

  return (
    <span
      role={role}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[6px] border px-2 py-0.5 text-[12px] font-semibold leading-4 tracking-[0.02em]",
        toneClass,
        className,
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn("h-3.5 w-3.5 shrink-0", isSpinning && "animate-spin")}
      />
      <span>{label}</span>
    </span>
  );
}
