import {
  AlertCircle,
  AlertTriangle,
  FileQuestion,
  Inbox,
  ShieldAlert,
} from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export interface CardProps {
  children: ReactNode;
  className?: string;
}

export function Card({ children, className }: CardProps) {
  return (
    <div
      className={cn(
        "rounded-[14px] border border-outline bg-surface-card shadow-card",
        className,
      )}
    >
      {children}
    </div>
  );
}

export interface AlertBannerProps {
  tone: "warning" | "danger" | "info";
  title: string;
  description: string;
  meta?: string;
  action?: ReactNode;
  className?: string;
}

export function AlertBanner({
  tone,
  title,
  description,
  meta,
  action,
  className,
}: AlertBannerProps) {
  const styles = {
    warning: {
      container:
        "border-warning-outline bg-warning-container text-on-warning-container",
      icon: "text-warning",
      Icon: AlertTriangle,
    },
    danger: {
      container:
        "border-danger-outline bg-danger-container text-on-danger-container",
      icon: "text-danger",
      Icon: AlertCircle,
    },
    info: {
      container: "border-outline bg-accent-mint text-on-accent-mint",
      icon: "text-primary",
      Icon: FileQuestion,
    },
  }[tone];

  const Icon = styles.Icon;

  return (
    <div
      role="alert"
      className={cn(
        "rounded-[14px] border p-4 shadow-card",
        styles.container,
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <Icon
          aria-hidden="true"
          className={cn("mt-0.5 h-5 w-5 shrink-0", styles.icon)}
        />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-[15px] font-semibold leading-[22px]">{title}</p>
          <p className="text-[14px] leading-[20px]">{description}</p>
          {(meta || action) && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-current/15 pt-2.5">
              {meta ? (
                <span className="tabular-nums text-[12px] font-medium leading-4">
                  {meta}
                </span>
              ) : (
                <span />
              )}
              {action}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export interface StatePanelProps {
  variant: "empty" | "error" | "denied";
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}

/**
 * Reusable empty, error, and permission-denied (403) state panels per docs/master-prompt.md.
 */
export function StatePanel({
  variant,
  title,
  description,
  action,
  className,
}: StatePanelProps) {
  const config = {
    empty: {
      iconBg: "bg-accent-mint text-primary",
      border: "border-outline",
      Icon: Inbox,
    },
    error: {
      iconBg: "bg-danger-container text-danger",
      border: "border-danger-outline",
      Icon: AlertCircle,
    },
    denied: {
      iconBg: "bg-danger-container text-danger",
      border: "border-danger-outline",
      Icon: ShieldAlert,
    },
  }[variant];

  const Icon = config.Icon;

  return (
    <section
      role={variant === "empty" ? "status" : "alert"}
      className={cn(
        "rounded-[14px] border bg-surface-card p-8 text-center shadow-card",
        config.border,
        className,
      )}
    >
      <div className="mx-auto max-w-md space-y-3">
        <span
          className={cn(
            "mx-auto inline-flex h-11 w-11 items-center justify-center rounded-[10px]",
            config.iconBg,
          )}
        >
          <Icon aria-hidden="true" className="h-5 w-5" />
        </span>
        <h2 className="text-[18px] font-semibold leading-[26px] text-on-surface">
          {title}
        </h2>
        <p className="text-[14px] leading-[20px] text-on-surface-muted">
          {description}
        </p>
        {action && <div className="pt-2">{action}</div>}
      </div>
    </section>
  );
}

export function SkeletonRow({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "h-14 w-full animate-pulse rounded-[10px] border border-outline bg-surface-muted",
        className,
      )}
    />
  );
}

/**
 * Announces asynchronous status updates (OCR transitions, booking conflicts, saves)
 * to assistive technologies without stealing focus.
 */
export function LiveRegion({
  message,
  politeness = "polite",
}: {
  message: string;
  politeness?: "polite" | "assertive";
}) {
  return (
    <div
      role={politeness === "assertive" ? "alert" : "status"}
      aria-live={politeness}
      aria-atomic="true"
      className="sr-only"
    >
      {message}
    </div>
  );
}
