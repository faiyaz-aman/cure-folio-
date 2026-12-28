import { FileText } from "lucide-react";
import { cn } from "@/lib/cn";

export function BrandMark({
  label = "Carefolio",
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-primary text-on-primary shadow-card">
        <FileText aria-hidden="true" className="h-4 w-4" />
      </span>
      <span className="text-[15px] font-bold leading-[22px] tracking-[-0.01em] text-on-surface">
        {label}
      </span>
    </span>
  );
}
