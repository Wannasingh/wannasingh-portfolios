import { Heart, MessageSquare, Share2 } from "lucide-react";
import { UserAvatar } from "@/components/ui/user-avatar";
import { Overline } from "@/components/ui/overline";
import { Skeleton } from "@/components/ui/skeleton";
import { categoryColor } from "@/features/blog/category-color";
import { formatDate } from "@/lib/format";
import type { PostSummary } from "@/lib/api/types";
import { cn } from "@/lib/utils";

/** "● CATEGORY · 29 December 2026" above a post title. */
export function PostKicker({
  post,
  label,
  className,
}: Readonly<{ post: PostSummary; label?: string; className?: string }>) {
  return (
    <Overline className={cn("flex flex-wrap items-center gap-x-2 gap-y-1", className)}>
      {label && <span className="text-foreground">{label}</span>}
      {label && <span aria-hidden>·</span>}
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden
          className="h-1.5 w-1.5 rounded-full"
          style={{ backgroundColor: categoryColor(post.category?.id) }}
        />
        {post.category?.name ?? "Notes"}
      </span>
      <span aria-hidden>·</span>
      <time dateTime={post.published_at}>{formatDate(post.published_at)}</time>
    </Overline>
  );
}

/** Author, likes and comments under a post summary. */
export function PostMeta({
  post,
  className,
}: Readonly<{ post: PostSummary; className?: string }>) {
  return (
    <div className={cn("flex items-center gap-4 text-[12px] text-muted-foreground", className)}>
      <span className="flex min-w-0 items-center gap-2">
        <UserAvatar src={post.author.profile_pic} name={post.author.name} className="h-5 w-5" />
        <span className="truncate">{post.author.name}</span>
      </span>
      <span className="flex items-center gap-1 font-mono tabular-nums" aria-label={`${post.like_count} likes`}>
        <Heart className="h-3.5 w-3.5" aria-hidden /> {post.like_count}
      </span>
      <span className="flex items-center gap-1 font-mono tabular-nums" aria-label={`${post.comment_count} comments`}>
        <MessageSquare className="h-3.5 w-3.5" aria-hidden /> {post.comment_count}
      </span>
      <span className="flex items-center gap-1 font-mono tabular-nums" aria-label={`${post.share_count} shares`}>
        <Share2 className="h-3.5 w-3.5" aria-hidden /> {post.share_count}
      </span>
    </div>
  );
}

export function PostMetaSkeleton({ className }: Readonly<{ className?: string }>) {
  return (
    <div className={cn("flex items-center gap-4", className)}>
      <Skeleton className="h-5 w-5 rounded-full" />
      <Skeleton className="h-3 w-24" />
      <Skeleton className="h-3 w-8" />
      <Skeleton className="h-3 w-8" />
      <Skeleton className="h-3 w-8" />
    </div>
  );
}
