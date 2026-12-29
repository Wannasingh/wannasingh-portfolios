import { cn } from "@/lib/utils";

/** A page with a reading panel on the left and a canvas on the right (stacked on mobile). */
export function SplitLayout({
  aside,
  children,
  className,
}: Readonly<{ aside: React.ReactNode; children: React.ReactNode; className?: string }>) {
  return (
    <div className={cn("flex flex-1 flex-col lg:flex-row", className)}>
      <aside className="w-full shrink-0 space-y-6 border-b border-border px-6 pb-8 pt-10 text-[13px] lg:sticky lg:top-0 lg:h-[calc(100svh-2.75rem)] lg:w-80 lg:overflow-y-auto lg:border-b-0 lg:border-r">
        {aside}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
