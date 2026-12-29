// Shape of the post editor form (header, fields, media, Markdown area, footer) while it loads (PF-27).

import { Skeleton } from "@/components/ui/skeleton";
import { SkeletonFields } from "@/components/ui/skeletons";

export function PostEditorSkeleton() {
  return (
    <div className="pb-10 pt-10">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Skeleton className="h-6 w-28" />
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
        <Skeleton className="h-2.5 w-32" />
      </div>
      <SkeletonFields count={5} tall={[1]} className="[&>div:last-child]:hidden" />
      <Skeleton className="mt-6 h-28 w-full rounded-sm" />
      <Skeleton className="mt-6 h-8 w-48" />
      <Skeleton className="mt-2 h-80 w-full rounded-sm" />
      <div className="mt-8 flex items-center justify-between border-y border-dashed border-border py-3">
        <Skeleton className="h-3 w-16" />
        <div className="flex gap-4">
          <Skeleton className="h-8 w-24" />
          <Skeleton className="h-8 w-24" />
        </div>
      </div>
    </div>
  );
}
