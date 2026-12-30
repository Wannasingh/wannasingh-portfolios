import { badgeVariants } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/** A row of single-select tags. `null` is the "all" option. */
export function TagFilter<T extends string | number>({
  options,
  value,
  onChange,
  allLabel = "All",
  label,
}: Readonly<{
  options: Array<{ value: T; label: string }>;
  value: T | null;
  onChange: (value: T | null) => void;
  allLabel?: string;
  label: string;
}>) {
  const all: Array<{ value: T | null; label: string }> = [{ value: null, label: allLabel }, ...options];
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-x-1.5 gap-y-3">
      {all.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={String(option.value ?? "all")}
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={cn(
              badgeVariants({ variant: "tag" }),
              "hit-area cursor-pointer transition-colors hover:text-foreground",
              active && "border-foreground text-foreground",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
