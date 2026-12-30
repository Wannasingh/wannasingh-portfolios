import { categoryColor } from "@/features/blog/category-color";
import { MediaStill } from "@/features/blog/post-media";
import type { PostSummary } from "@/lib/api/types";
import { cn } from "@/lib/utils";

/**
 * A post's first gallery item, uncropped inside the frame (letterboxed when its shape
 * differs), or — without media — a quiet panel tinted with the category colour.
 */
export function PostCover({
  post,
  className,
  priority = false,
}: Readonly<{ post: PostSummary; className?: string; priority?: boolean }>) {
  const color = categoryColor(post.category?.id);
  return (
    <div className={cn("relative overflow-hidden rounded-sm border border-border bg-muted", className)}>
      {post.media[0] ? (
        <MediaStill item={post.media[0]} priority={priority} />
      ) : (
        <div
          aria-hidden
          className="flex h-full w-full items-end p-[8%]"
          style={{
            background: `radial-gradient(120% 120% at 100% 0%, color-mix(in srgb, ${color} 22%, transparent), transparent 60%)`,
          }}
        >
          <span
            className="font-mono text-[10px] uppercase tracking-[0.25em]"
            style={{ color }}
          >
            {post.category?.name ?? "notes"}
          </span>
        </div>
      )}
    </div>
  );
}
