// Shape of /account (avatar header, then the Profile / Sign-in / Password / Session tables)
// while the session loads (PF-27).

import { Skeleton } from "@/components/ui/skeleton";
import { SkeletonFields } from "@/components/ui/skeletons";
import { TABLE_GRID } from "@/components/ui/section-table";
import { cn } from "@/lib/utils";

function SectionSkeleton({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="rule-dashed py-12">
      <div className={cn(TABLE_GRID, "mb-3")}>
        <Skeleton className="h-3.5 w-20" />
        <span />
        <span />
      </div>
      {children}
    </div>
  );
}

export function AccountSkeleton() {
  return (
    <div className="mx-auto w-full max-w-2xl px-6 pb-24">
      <div className="pb-14 pt-16 sm:pt-24">
        <Skeleton className="mb-4 h-2.5 w-20" />
        <div className="flex items-center gap-4">
          <Skeleton className="h-12 w-12 shrink-0 rounded-full" />
          <div className="space-y-2">
            <Skeleton className="h-7 w-48" />
            <Skeleton className="h-3.5 w-28" />
          </div>
        </div>
        <Skeleton className="mt-6 h-3.5 w-56" />
      </div>
      <SectionSkeleton>
        <SkeletonFields count={3} tall={[2]} />
      </SectionSkeleton>
      <SectionSkeleton>
        <div className={cn(TABLE_GRID, "items-center py-3")}>
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="h-3.5 w-32" />
          <Skeleton className="ml-auto h-3.5 w-16" />
        </div>
        <div className={cn(TABLE_GRID, "items-center py-3")}>
          <Skeleton className="h-3.5 w-20" />
          <Skeleton className="h-3.5 w-40" />
          <Skeleton className="ml-auto h-3.5 w-12" />
        </div>
      </SectionSkeleton>
    </div>
  );
}
