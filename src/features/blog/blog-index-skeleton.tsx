// /blog while the route loads (PF-27): the real header, then the carousel and feed skeletons
// the page itself shows while fetching, so the switch to content does not move anything.

import { PageColumn } from "@/components/layout/page";
import { LoadingState } from "@/components/ui/states";
import { BlogIndexHeader } from "@/features/blog/blog-index-header";
import { PostFeedItemSkeleton } from "@/features/blog/post-feed-item";
import { PostHeroSkeleton } from "@/features/blog/post-hero";
import { Skeleton } from "@/components/ui/skeleton";

export function BlogIndexSkeleton() {
  return (
    <PageColumn className="max-w-3xl">
      <BlogIndexHeader />
      <LoadingState label="Loading posts">
        <div className="mb-14">
          <PostHeroSkeleton />
        </div>
        <div className="-mx-6 flex flex-col gap-4 border-y border-dashed border-border px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-2">
            <Skeleton className="h-6 w-12 rounded-full" />
            <Skeleton className="h-6 w-20 rounded-full" />
            <Skeleton className="h-6 w-16 rounded-full" />
          </div>
          <Skeleton className="h-7 w-full sm:w-56" />
        </div>
        <ul className="divide-y divide-dashed divide-border">
          {Array.from({ length: 3 }, (_, i) => (
            <li key={i}>
              <PostFeedItemSkeleton />
            </li>
          ))}
        </ul>
      </LoadingState>
    </PageColumn>
  );
}
