// Shape of the /u/<username> page (header, then the reposts list) while it loads (PF-27).

import { Skeleton } from "@/components/ui/skeleton";
import { PostFeedItemSkeleton } from "@/features/blog/post-feed-item";

export function UserProfileSkeleton() {
  return (
    <div>
      <div className="flex items-center gap-5 pb-10 pt-12 sm:pt-16">
        <Skeleton className="h-16 w-16 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="h-6 w-44" />
          <Skeleton className="h-3 w-64 max-w-full" />
        </div>
      </div>
      <div className="flex items-center gap-2 border-b border-dashed border-border pb-3">
        <Skeleton className="h-3.5 w-3.5" />
        <Skeleton className="h-2.5 w-20" />
      </div>
      <PostFeedItemSkeleton />
      <PostFeedItemSkeleton />
    </div>
  );
}
