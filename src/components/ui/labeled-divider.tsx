import { cn } from "@/lib/utils";

/** A dashed rule with a short word in the middle ("or"). */
export function LabeledDivider({
  label,
  className,
}: Readonly<{ label: string; className?: string }>) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 text-[11px] uppercase tracking-[0.18em] text-muted-foreground",
        className,
      )}
    >
      <span className="h-px flex-1 border-t border-dashed border-border" />
      {label}
      <span className="h-px flex-1 border-t border-dashed border-border" />
    </div>
  );
}
