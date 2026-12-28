import { Slot } from "@radix-ui/react-slot";
import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "warning";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  asChild?: boolean;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "bg-primary text-on-primary hover:bg-primary-hover border border-transparent shadow-card",
  secondary:
    "bg-surface-card text-on-surface border border-outline hover:bg-surface-muted hover:border-outline-strong",
  ghost:
    "bg-transparent text-on-surface-muted border border-transparent hover:bg-surface-muted hover:text-on-surface",
  warning:
    "bg-surface-card text-on-warning-container border border-warning-outline hover:bg-warning-container",
  danger:
    "bg-danger text-on-danger border border-transparent hover:opacity-90",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-[13px] leading-[18px] font-medium gap-1.5 rounded-[8px]",
  md: "h-9 px-4 text-[14px] leading-[20px] font-medium gap-2 rounded-[10px]",
  lg: "h-11 px-5 text-[14px] leading-[20px] font-medium gap-2 rounded-[10px]",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = "primary",
      size = "md",
      asChild = false,
      type = "button",
      ...props
    },
    ref,
  ) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        ref={ref}
        type={asChild ? undefined : type}
        className={cn(
          "inline-flex shrink-0 items-center justify-center whitespace-nowrap transition-colors duration-150 disabled:pointer-events-none disabled:opacity-50",
          variantClasses[variant],
          sizeClasses[size],
          className,
        )}
        {...props}
      />
    );
  },
);

Button.displayName = "Button";
