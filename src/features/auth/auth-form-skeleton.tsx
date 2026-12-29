// Shape of the login / sign-up page (header, Google button, "or" rule, fields) while the
// session or the page loads (PF-27).

import { Skeleton } from "@/components/ui/skeleton";
import { SkeletonFields, SkeletonHeader } from "@/components/ui/skeletons";

export function AuthFormSkeleton({ fields = 2 }: Readonly<{ fields?: number }>) {
  return (
    <div className="mx-auto w-full max-w-md px-6 pb-24">
      <SkeletonHeader />
      <div className="space-y-8">
        <Skeleton className="h-10 w-full" />
        <div className="flex items-center gap-3">
          <Skeleton className="h-px flex-1" />
          <Skeleton className="h-2.5 w-6" />
          <Skeleton className="h-px flex-1" />
        </div>
        <SkeletonFields count={fields} />
        <Skeleton className="h-3.5 w-52" />
      </div>
    </div>
  );
}
