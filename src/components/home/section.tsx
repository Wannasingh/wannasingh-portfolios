import { cn } from "@/lib/utils";

/** A dashed rule, then a quiet three-column header (label · middle · right) above its rows. */
export function Section({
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
      <div className="mb-3 grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_6.5rem] gap-4 text-[13px] text-foreground">
        <span>{columns[0]}</span>
        <span>{columns[1]}</span>
        <span className="text-right">{columns[2]}</span>
      </div>
      {children}
    </section>
  );
}

/** One table row in the Section grid. */
export function Row({
  cells,
  className,
}: Readonly<{ cells: [React.ReactNode, React.ReactNode, React.ReactNode]; className?: string }>) {
  return (
    <div className={cn("grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_6.5rem] gap-4 py-[3px] text-[13px] text-muted-foreground", className)}>
      <span className="truncate">{cells[0]}</span>
      <span className="truncate">{cells[1]}</span>
      <span className="text-right tabular-nums">{cells[2]}</span>
    </div>
  );
}
