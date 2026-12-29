import Link from "next/link";
import { postHref } from "@/features/blog/category-color";
import { partLabel } from "@/features/blog/post-meta";
import type { SeriesPart, SeriesRef } from "@/lib/api/types";
import { cn } from "@/lib/utils";

/** "Series · Part 2 of 5" with every published part, the current one marked. */
export function SeriesNav({
  series,
  parts,
  currentId,
}: Readonly<{ series: SeriesRef; parts: SeriesPart[]; currentId: number }>) {
  if (parts.length === 0) return null;
  const label = partLabel(series.part_label);
  return (
    <nav aria-label={`Series: ${series.title}`} className="mb-10 rounded-sm border border-dashed border-border p-4">
      <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
        Series · {series.title}
        {series.position !== null && ` · ${label} ${series.position} of ${parts.length}`}
      </p>
      <ol className="mt-3 space-y-1.5 text-[13px]">
        {parts.map((part, i) => {
          const current = part.id === currentId;
          return (
            <li key={part.id} className="flex gap-3">
              <span className="w-16 shrink-0 font-mono text-[11px] leading-5 text-muted-foreground">
                {label} {part.position ?? i + 1}
              </span>
              {current ? (
                <span aria-current="page" className="text-foreground">
                  {part.title}
                </span>
              ) : (
                <Link href={postHref(part)} className={cn("hit-area text-muted-foreground hover:text-foreground hover:underline")}>
                  {part.title}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
