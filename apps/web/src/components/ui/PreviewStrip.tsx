"use client";

import { Info } from "lucide-react";
import { cn } from "@/lib/cn";
import type { PortalPreviewMode } from "@/lib/portal/types";

const MODES: { value: PortalPreviewMode; label: string }[] = [
  { value: "synthetic", label: "Preview" },
  { value: "empty", label: "Empty" },
  { value: "loading", label: "Loading" },
  { value: "error", label: "Error" },
];

export interface PreviewStripProps {
  mode: PortalPreviewMode;
  onModeChange: (mode: PortalPreviewMode) => void;
  note?: string;
}

/**
 * Honest Phase 2 UI-review strip clearly marking unfinished backend integrations.
 * Never disguises synthetic fixtures as live database records.
 */
export function PreviewStrip({
  mode,
  onModeChange,
  note = "Synthetic UI preview — Supabase DB, Auth, RLS & Python worker connect in Phases 3–6.",
}: PreviewStripProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-outline bg-surface-muted px-3.5 py-2">
      <p className="flex items-center gap-2 text-[12px] leading-4 text-on-surface-muted">
        <Info aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-primary" />
        <span>{note}</span>
      </p>
      <div
        role="group"
        aria-label="Screen state preview"
        className="inline-flex rounded-[6px] border border-outline bg-surface p-0.5"
      >
        {MODES.map((m) => {
          const active = mode === m.value;
          return (
            <button
              key={m.value}
              type="button"
              aria-pressed={active}
              onClick={() => onModeChange(m.value)}
              className={cn(
                "whitespace-nowrap rounded-[5px] px-2.5 py-1 text-[12px] font-medium leading-4 transition-colors",
                active
                  ? "bg-surface-card text-on-surface shadow-card"
                  : "text-on-surface-muted hover:text-on-surface",
              )}
            >
              {m.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
