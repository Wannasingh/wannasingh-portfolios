import { cn } from "@/lib/utils";

/** Opening of an inner page: a small label, then one large sentence. */
export function PageHeader({
  label,
  title,
  children,
  className,
}: Readonly<{ label: string; title: React.ReactNode; children?: React.ReactNode; className?: string }>) {
  return (
    <header className={cn("pb-14 pt-16 sm:pt-24", className)}>
      <p className="mb-4 font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground">{label}</p>
      <h1 className="max-w-xl text-[22px] font-normal leading-[1.35] tracking-[-0.01em] text-foreground sm:text-[26px]">
        {title}
      </h1>
      {children && <div className="mt-5 max-w-xl text-[13px] leading-relaxed text-muted-foreground">{children}</div>}
    </header>
  );
}

/** Narrow centred column used by every inner page. */
export function PageColumn({ children, className }: Readonly<{ children: React.ReactNode; className?: string }>) {
  return <div className={cn("mx-auto w-full max-w-2xl px-6 pb-24 text-[13px]", className)}>{children}</div>;
}

/** Small label/value table used in sidebar panels. */
export function FactList({ items }: Readonly<{ items: Array<[string, React.ReactNode]> }>) {
  return (
    <dl className="grid grid-cols-[5.5rem_1fr] gap-y-1.5 text-[12px]">
      {items.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="font-mono uppercase tracking-wider text-muted-foreground/70">{label}</dt>
          <dd className="min-w-0 truncate text-sidebar-foreground/90">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function PageLoading() {
  return (
    <PageColumn>
      <div className="space-y-3 pt-24">
        <div className="h-6 w-2/3 animate-pulse rounded bg-muted" />
        <div className="h-6 w-1/2 animate-pulse rounded bg-muted" />
        <div className="mt-10 h-px w-full bg-border" />
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-4 w-full animate-pulse rounded bg-muted/60" />
        ))}
      </div>
    </PageColumn>
  );
}
