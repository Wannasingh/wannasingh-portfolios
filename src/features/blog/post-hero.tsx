import { PrefetchLink } from "@/components/ui/prefetch-link";
import { ArrowUpRight } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { postHref } from "@/features/blog/category-color";
import { PostCover } from "@/features/blog/post-cover";
import { PostKicker, PostMeta, PostMetaSkeleton } from "@/features/blog/post-meta";
import type { PostSummary } from "@/lib/api/types";

/** One featured post: a carousel slide at the top of /blog (and its admin preview). */
export function PostHero({
  post,
  priority = false,
}: Readonly<{ post: PostSummary; priority?: boolean }>) {
  return (
    <article className="group relative">
      <PostCover post={post} priority={priority} className="aspect-[16/9] w-full" />
      <div className="mt-6 sm:mt-8">
        <PostKicker post={post} label={post.featured ? "Featured" : "Latest"} />
        <h2 className="mt-3 text-[26px] font-normal leading-[1.15] tracking-[-0.02em] text-foreground sm:text-[34px]">
          <PrefetchLink
            href={postHref(post)}
            className="decoration-muted-foreground/40 underline-offset-[6px] after:absolute after:inset-0 after:content-[''] group-hover:underline"
          >
            {post.title}
          </PrefetchLink>
        </h2>
        {post.description && (
          <p className="mt-4 line-clamp-3 max-w-xl text-[14px] leading-relaxed text-muted-foreground">
            {post.description}
          </p>
        )}
        <div className="mt-6 flex items-center justify-between gap-4">
          <PostMeta post={post} />
          <span className="hidden items-center gap-1 font-mono text-[12px] text-muted-foreground transition-colors group-hover:text-foreground sm:flex">
            read <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
          </span>
        </div>
      </div>
    </article>
  );
}

export function PostHeroSkeleton() {
  return (
    <div aria-hidden>
      <Skeleton className="aspect-[16/9] w-full rounded-sm" />
      <Skeleton className="mt-8 h-3 w-48" />
      <Skeleton className="mt-4 h-8 w-11/12" />
      <Skeleton className="mt-2 h-8 w-2/3" />
      <Skeleton className="mt-5 h-3.5 w-full max-w-xl" />
      <Skeleton className="mt-2 h-3.5 w-4/5 max-w-xl" />
      <PostMetaSkeleton className="mt-6" />
    </div>
  );
}
