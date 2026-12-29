// Shape of PostPage's Article (header, media, body) while the post loads (PF-27).

import { Skeleton } from "@/components/ui/skeleton";
import { SkeletonText } from "@/components/ui/skeletons";

export function PostPageSkeleton() {
  return (
    <div>
      <header className="pb-10 pt-12 sm:pt-16">
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <Skeleton className="h-2.5 w-24" />
          <Skeleton className="h-2.5 w-20" />
          <Skeleton className="h-2.5 w-14" />
        </div>
        <Skeleton className="h-7 w-11/12 sm:h-8" />
        <Skeleton className="mt-2 h-7 w-2/3 sm:h-8" />
        <Skeleton className="mt-4 h-4 w-full" />
        <Skeleton className="mt-2 h-4 w-4/5" />
        <div className="mt-8 flex items-center gap-3">
          <Skeleton className="h-8 w-8 rounded-full" />
          <div className="space-y-1.5">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-2.5 w-20" />
          </div>
        </div>
      </header>
      <Skeleton className="mb-10 aspect-video w-full rounded-sm" />
      <SkeletonText lines={5} />
      <SkeletonText lines={4} className="mt-8" />
      <SkeletonText lines={3} className="mt-8" />
    </div>
  );
}
