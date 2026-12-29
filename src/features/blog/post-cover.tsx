import { resolveImageUrl } from "@/app/lib/storage-utils";
import { categoryColor } from "@/features/blog/category-color";
import type { PostSummary } from "@/lib/api/types";
import { cn } from "@/lib/utils";

/**
 * A post's cover image, or — without one — a quiet panel tinted with the category colour
 * and its name, so the hero and feed keep their rhythm.
 */
export function PostCover({
  post,
  className,
  priority = false,
}: Readonly<{ post: PostSummary; className?: string; priority?: boolean }>) {
  const color = categoryColor(post.category?.id);
  return (
    <div className={cn("relative overflow-hidden rounded-sm border border-border bg-muted", className)}>
      {post.image ? (
        // eslint-disable-next-line @next/next/no-img-element -- covers come from /media or any https host
        <img
          src={resolveImageUrl(post.image)}
          alt=""
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.02]"
        />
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
