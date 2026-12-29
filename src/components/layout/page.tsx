import { Overline } from "@/components/ui/overline";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** Narrow centred reading column used by every content page. */
export function PageColumn({ children, className }: Readonly<{ children: React.ReactNode; className?: string }>) {
  return <div className={cn("mx-auto w-full max-w-2xl px-6 pb-24 text-[13px]", className)}>{children}</div>;
}

/** Opening of a page: optional overline, one large sentence, optional lede. */
export function PageHeader({
  label,
  title,
  subtitle,
  children,
  className,
}: Readonly<{
  label?: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}>) {
  return (
    <header className={cn("pb-14 pt-16 sm:pt-24", className)}>
      {label && (
        <Overline asChild className="mb-4 block tracking-[0.18em]">
          <p>{label}</p>
        </Overline>
      )}
      <h1 className="max-w-xl text-[22px] font-normal leading-[1.35] tracking-[-0.01em] text-foreground sm:text-[26px]">
        {title}
      </h1>
      {subtitle && <p className="mt-1 text-muted-foreground">{subtitle}</p>}
      {children && <div className="mt-6 max-w-xl leading-relaxed text-muted-foreground">{children}</div>}
    </header>
  );
}

/** Placeholder shaped like a page while its data loads. */
export function PageSkeleton() {
  return (
    <PageColumn>
      <div className="space-y-3 pt-24" aria-busy="true" aria-label="Loading">
        <Skeleton className="h-6 w-2/3" />
        <Skeleton className="h-6 w-1/2" />
        <div className="h-10" />
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-4 w-full opacity-60" />
        ))}
      </div>
    </PageColumn>
  );
}
