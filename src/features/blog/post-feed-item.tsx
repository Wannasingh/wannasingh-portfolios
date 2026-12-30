import { PrefetchLink } from "@/components/ui/prefetch-link";
import { Skeleton } from "@/components/ui/skeleton";
import { postHref } from "@/features/blog/category-color";
import { PostCover } from "@/features/blog/post-cover";
import { PostKicker, PostMeta, PostMetaSkeleton } from "@/features/blog/post-meta";
import type { PostSummary } from "@/lib/api/types";

/** One post in the /blog feed: text on the left, cover on the right. */
export function PostFeedItem({ post }: Readonly<{ post: PostSummary }>) {
  return (
    <article className="group relative flex gap-5 py-7 sm:gap-8">
      <div className="min-w-0 flex-1">
        <PostKicker post={post} />
        <h3 className="mt-2.5 text-[17px] font-normal leading-snug text-foreground sm:text-[19px]">
          <PrefetchLink
            href={postHref(post)}
            className="decoration-muted-foreground/40 underline-offset-4 after:absolute after:inset-0 after:content-[''] group-hover:underline"
          >
            {post.title}
          </PrefetchLink>
        </h3>
        {post.description && (
          <p className="mt-2 line-clamp-2 leading-relaxed text-muted-foreground">
            {post.description}
          </p>
        )}
        <PostMeta post={post} className="mt-4" />
      </div>
      <PostCover
        post={post}
        className="mt-1 aspect-[4/3] w-24 shrink-0 self-start sm:w-40"
      />
    </article>
  );
}

export function PostFeedItemSkeleton() {
  return (
    <div aria-hidden className="flex gap-5 py-7 sm:gap-8">
      <div className="min-w-0 flex-1">
        <Skeleton className="h-3 w-40" />
        <Skeleton className="mt-3.5 h-5 w-5/6" />
        <Skeleton className="mt-3 h-3.5 w-full" />
        <Skeleton className="mt-2 h-3.5 w-2/3" />
        <PostMetaSkeleton className="mt-4" />
      </div>
      <Skeleton className="mt-1 aspect-[4/3] w-24 shrink-0 self-start rounded-sm sm:w-40" />
    </div>
  );
}
