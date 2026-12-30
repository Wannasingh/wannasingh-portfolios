import { cn } from "@/lib/utils";

/** Shared three-column grid: wide label · middle · narrow right-aligned value. */
export const TABLE_GRID = "grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_6.5rem] gap-4";

/** A dashed rule, then a quiet three-column header above its rows. */
export function SectionTable({
  columns,
  children,
  className,
  id,
}: Readonly<{
  columns: [string, string, string];
  children: React.ReactNode;
  className?: string;
  id?: string;
}>) {
  return (
    <section id={id} className={cn("rule-dashed py-12", className)}>
      <div className={cn(TABLE_GRID, "mb-3 text-[13px] text-foreground")}>
        <span>{columns[0]}</span>
        <span>{columns[1]}</span>
        <span className="text-right">{columns[2]}</span>
      </div>
      {children}
    </section>
  );
}

/** One row of a SectionTable, with an optional paragraph under it. */
export function SectionRow({
  cells,
  detail,
  emphasis = false,
  className,
}: Readonly<{
  cells: [React.ReactNode, React.ReactNode, React.ReactNode];
  /** Longer text shown below the row (e.g. a job description). */
  detail?: React.ReactNode;
  /** Brighter first cell, for rows that carry a detail paragraph. */
  emphasis?: boolean;
  className?: string;
}>) {
  return (
    <div className={cn(detail && "py-2", className)}>
      <div className={cn(TABLE_GRID, "py-[3px] text-[13px] text-muted-foreground")}>
        <span className={cn("truncate", emphasis && "text-foreground/90")}>{cells[0]}</span>
        <span className="truncate">{cells[1]}</span>
        <span className="text-right tabular-nums">{cells[2]}</span>
      </div>
      {detail && <p className="max-w-lg pb-1 leading-relaxed text-muted-foreground">{detail}</p>}
    </div>
  );
}

/** Plain lists laid out on the SectionTable grid, one per column. */
export function SectionLists({ lists }: Readonly<{ lists: React.ReactNode[][] }>) {
  return (
    <div className={cn(TABLE_GRID, "text-[13px] text-muted-foreground")}>
      {lists.map((items, i) => (
        <ul key={i} className="min-w-0 space-y-[3px]">
          {items.map((item, j) => (
            <li key={j} className="truncate">
              {item}
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
}
