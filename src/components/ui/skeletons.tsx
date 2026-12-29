// Generic skeleton shapes built only from the shadcn Skeleton (PF-27). Each one mirrors the
// spacing of the component it stands in for, so nothing moves when the content arrives.
// Domain-specific skeletons (posts, comments, profiles) live next to their feature.

import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const WIDTHS = ["w-full", "w-11/12", "w-4/5", "w-full", "w-3/4", "w-5/6"];

/** Lines of body text; the last one is shorter, like a real paragraph. */
export function SkeletonText({ lines = 3, className }: Readonly<{ lines?: number; className?: string }>) {
  return (
    <div className={cn("space-y-2.5", className)}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cn("h-3.5", i === lines - 1 && lines > 1 ? "w-2/3" : WIDTHS[i % WIDTHS.length])} />
      ))}
    </div>
  );
}

/** Same box as layout/page PageHeader: overline, one-line title, subtitle. */
export function SkeletonHeader({ className }: Readonly<{ className?: string }>) {
  return (
    <div className={cn("pb-14 pt-16 sm:pt-24", className)}>
      <Skeleton className="mb-4 h-2.5 w-20" />
      <Skeleton className="h-7 w-3/4 max-w-xl sm:h-8" />
      <Skeleton className="mt-2 h-3.5 w-1/2" />
    </div>
  );
}

/** Same grid as ui/field Field + FieldActions: label column, underlined control, actions. */
export function SkeletonFields({ count = 2, tall = [], className }: Readonly<{
  count?: number;
  /** Indexes of fields that are multi-line (textarea). */
  tall?: number[];
  className?: string;
}>) {
  return (
    <div className={cn("space-y-5", className)}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="grid gap-1 sm:grid-cols-[6.5rem_1fr] sm:items-start sm:gap-4">
          <Skeleton className="h-2.5 w-14 sm:mt-3.5" />
          <Skeleton className={cn("w-full", tall.includes(i) ? "h-24" : "h-9")} />
        </div>
      ))}
      <div className="grid gap-4 pt-2 sm:grid-cols-[6.5rem_1fr]">
        <span />
        <Skeleton className="h-9 w-28" />
      </div>
    </div>
  );
}

/** Rows of a data table: a header row then `rows` body rows of `cols` cells. */
export function SkeletonTable({ rows = 6, cols = 4, className }: Readonly<{
  rows?: number;
  cols?: number;
  className?: string;
}>) {
  const grid = { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` };
  return (
    <div className={cn("w-full overflow-hidden rounded-md border border-border", className)}>
      <div className="grid gap-4 border-b border-border bg-muted/40 px-4 py-3" style={grid}>
        {Array.from({ length: cols }, (_, c) => (
          <Skeleton key={c} className="h-3 w-2/3" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="grid items-center gap-4 border-b border-border px-4 py-3.5 last:border-0" style={grid}>
          {Array.from({ length: cols }, (_, c) => (
            <Skeleton key={c} className={cn("h-3.5", c === 0 ? "w-4/5" : c === cols - 1 ? "w-1/3" : "w-3/5")} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** A content page we know nothing about yet (route guards): header and two paragraphs. */
export function SkeletonPage({ className }: Readonly<{ className?: string }>) {
  return (
    <div className={cn("mx-auto w-full max-w-2xl px-6 pb-24", className)}>
      <SkeletonHeader />
      <SkeletonText lines={4} />
      <SkeletonText lines={3} className="mt-8" />
    </div>
  );
}
