import { cn } from "@/lib/utils";

export type DescriptionItem = [label: string, value: React.ReactNode];

/**
 * Label/value pairs on a two-column grid.
 * - compact: tight rows (sidebar facts)
 * - ruled: a hairline between rows, mono values (selected item details)
 * - prose: wide labels with paragraph values (project problem/solution/impact)
 */
export function DescriptionList({
  items,
  variant = "compact",
  className,
}: Readonly<{ items: DescriptionItem[]; variant?: "compact" | "ruled" | "prose"; className?: string }>) {
  const visible = items.filter(([, value]) => value !== null && value !== undefined && value !== "" && value !== false);
  return (
    <dl
      className={cn(
        "grid text-[12px]",
        variant === "compact" && "grid-cols-[5.5rem_1fr] gap-y-1.5",
        variant === "ruled" && "grid-cols-[6.5rem_1fr]",
        variant === "prose" && "grid-cols-[6.5rem_1fr] gap-x-4 gap-y-3 text-[13px]",
        className,
      )}
    >
      {visible.map(([label, value]) => (
        <div key={label} className="contents">
          <dt
            className={cn(
              "font-mono text-[10px] uppercase tracking-wider text-muted-foreground/75",
              variant === "compact" && "pt-px",
              variant === "ruled" && "border-t border-border py-2",
              variant === "prose" && "pt-0.5 text-[11px]",
            )}
          >
            {label}
          </dt>
          <dd
            className={cn(
              "min-w-0",
              variant === "compact" && "overflow-x-clip text-ellipsis whitespace-nowrap text-foreground/90",
              variant === "ruled" && "border-t border-border py-2 font-mono text-[11px] uppercase tracking-wide text-foreground",
              variant === "prose" && "leading-relaxed text-muted-foreground",
            )}
          >
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
