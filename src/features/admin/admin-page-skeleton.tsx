// Shape of the legacy /admin pages while their data loads (PF-27): back link and title row
// with the primary action, then either a list (CRUD pages) or a form (profile, settings).

import { Skeleton } from "@/components/ui/skeleton";
import { SkeletonFields, SkeletonTable } from "@/components/ui/skeletons";

export function AdminPageSkeleton({ variant = "list" }: Readonly<{ variant?: "list" | "form" }>) {
  return (
    <div className="container mx-auto px-6 py-12">
      <div className="mb-8 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Skeleton className="h-9 w-9" />
          <Skeleton className="h-9 w-56 max-w-[50vw]" />
        </div>
        {variant === "list" && <Skeleton className="h-10 w-32" />}
      </div>
      {variant === "list" ? (
        <SkeletonTable rows={6} cols={4} />
      ) : (
        <div className="max-w-3xl rounded-md border border-border p-6">
          <SkeletonFields count={6} tall={[3]} />
        </div>
      )}
    </div>
  );
}
