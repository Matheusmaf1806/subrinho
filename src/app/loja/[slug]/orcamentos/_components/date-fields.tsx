"use client";

/** Datas com o rótulo em cima, no mesmo desenho dos outros campos do formulário. */
import type { ComponentProps } from "react";
import { DateInput, DateRange } from "@/components/date-picker";
import { cn } from "@/components/ui";

const lab = "text-[13px] font-medium text-muted";

export function DateField({ label, wrap, ...p }: ComponentProps<typeof DateInput> & { label: string; wrap?: string }) {
  return (
    <div className={cn("min-w-0", wrap)}>
      <span className={cn(lab, "mb-2 block")}>{label}</span>
      <DateInput {...p} label={label} />
    </div>
  );
}

export function DateRangeField({ className, ...p }: ComponentProps<typeof DateRange> & { className?: string }) {
  return (
    <div className={cn("grid grid-cols-2 gap-x-3 gap-y-2 sm:gap-x-4 [&>button]:max-sm:!px-3", className)}>
      {p.labels.map((l) => (
        <span key={l} className={lab}>
          {l}
        </span>
      ))}
      <DateRange {...p} />
    </div>
  );
}
