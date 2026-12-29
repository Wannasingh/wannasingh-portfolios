"use client";

import { forwardRef } from "react";
import { resolveImageUrl } from "@/app/lib/storage-utils";
import type { PostSummary } from "@/lib/api/types";
import { cn } from "@/lib/utils";

/** Stable hue per category, so a category keeps its colour across visits. */
export function categoryHue(categoryId: number | undefined): number {
  if (categoryId === undefined) return 18;
  return (categoryId * 67 + 18) % 360;
}

function stampDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d
        .toLocaleDateString("en-GB", { month: "short", year: "numeric" })
        .toUpperCase();
}

interface PostStampProps {
  post: PostSummary;
  index: number;
  selected: boolean;
  dimmed: boolean;
  onSelect: () => void;
  onOpen: () => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
}

/** A blog post drawn as a perforated postage stamp. */
export const PostStamp = forwardRef<HTMLButtonElement, PostStampProps>(
  function PostStamp(
    { post, index, selected, dimmed, onSelect, onOpen, onKeyDown },
    ref,
  ) {
    const hue = categoryHue(post.category?.id);
    const ink = `hsl(${hue} 80% 58%)`;
    const image = post.image ? resolveImageUrl(post.image) : null;

    return (
      <button
        ref={ref}
        type="button"
        onClick={onSelect}
        onDoubleClick={onOpen}
        onKeyDown={onKeyDown}
        aria-pressed={selected}
        aria-label={`${post.title}. Press Enter to read.`}
        className={cn(
          "group relative block w-[150px] outline-none transition-[filter,opacity,transform] duration-300 xl:w-[164px]",
          "drop-shadow-[0_6px_14px_rgba(0,0,0,0.35)] hover:-translate-y-1 focus-visible:-translate-y-1",
          dimmed && "opacity-40 blur-[2px]",
          selected && "z-20 scale-[1.06]",
        )}
      >
        <div className="stamp-edge">
          <div className="stamp-face p-[5px]">
            <div
              className="relative flex aspect-[4/5] flex-col overflow-hidden border p-3 text-left"
              style={{ borderColor: ink, color: ink }}
            >
              {image ? (
                // eslint-disable-next-line @next/next/no-img-element -- post covers come through the media proxy
                <img
                  src={image}
                  alt=""
                  className="mb-2 h-[45%] w-full object-cover"
                />
              ) : (
                <span className="font-mono text-[9px] font-bold uppercase tracking-[0.2em] opacity-80">
                  {post.category?.name ?? "Notes"}
                </span>
              )}
              <span className="mt-2 line-clamp-5 text-[15px] font-bold uppercase leading-[1.04] tracking-tight">
                {post.title}
              </span>
              <span className="mt-auto flex items-end justify-between font-mono text-[9px] font-bold tracking-wider">
                <span>{stampDate(post.published_at)}</span>
                <span className="text-[15px] leading-none">
                  {String(index + 1).padStart(2, "0")}
                </span>
              </span>
            </div>
          </div>
        </div>
        {selected && (
          <span className="absolute -bottom-7 left-1/2 -translate-x-1/2 whitespace-nowrap font-mono text-[11px] text-muted-foreground">
            ⏎ read
          </span>
        )}
      </button>
    );
  },
);
