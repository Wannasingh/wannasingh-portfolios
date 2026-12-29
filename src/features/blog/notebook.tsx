"use client";

// PF-15: the blog index as a notebook page. Posts are stamps scattered on grid paper;
// "organize" lines them up, "shuffle" scatters them again. Category tabs sit on the right edge.

import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { ChevronLeft, ChevronRight, LayoutGrid, Shuffle } from "lucide-react";
import type { Category, PostSummary } from "@/lib/api/types";
import { Badge } from "@/components/ui/badge";
import { Overline } from "@/components/ui/overline";
import { padIndex } from "@/lib/format";
import { PostStamp } from "@/features/blog/post-stamp";
import { categoryColor } from "@/features/blog/category-color";
import { cn } from "@/lib/utils";

type Layout = "scatter" | "grid";

interface Placement {
  left: number; // %
  top: number; // %
  rotate: number; // deg
}

/** Deterministic PRNG so the first render matches between server and client. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Loose 3-column layout with jitter: scattered but rarely fully covering each other. */
function scatter(count: number, seed: number): Placement[] {
  const rand = mulberry32(seed);
  const cols = count > 6 ? 4 : 3;
  const rows = Math.max(1, Math.ceil(count / cols));
  const colWidth = 84 / cols;
  return Array.from({ length: count }, (_, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    return {
      left: 3 + col * colWidth + rand() * (colWidth * 0.35),
      top: 9 + (row / rows) * 62 + rand() * (24 / rows),
      rotate: (rand() - 0.5) * 14,
    };
  });
}

interface NotebookProps {
  posts: PostSummary[];
  categories: Category[];
  activeCategory: number | null;
  onCategory: (id: number | null) => void;
  selectedId: number | null;
  onSelect: (id: number | null) => void;
  onOpen: (id: number) => void;
  sample: boolean;
}

export function Notebook({
  posts,
  categories,
  activeCategory,
  onCategory,
  selectedId,
  onSelect,
  onOpen,
  sample,
}: Readonly<NotebookProps>) {
  const [layout, setLayout] = useState<Layout>("scatter");
  const [seed, setSeed] = useState(7);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const placements = useMemo(
    () => scatter(posts.length, seed),
    [posts.length, seed],
  );

  const tabs: Array<{ id: number | null; name: string }> = [
    { id: null, name: "All" },
    ...categories,
  ];
  const tabIndex = Math.max(
    0,
    tabs.findIndex((t) => t.id === activeCategory),
  );
  const step = (delta: number) =>
    onCategory(
      tabs[(tabIndex + delta + tabs.length) % tabs.length]?.id ?? null,
    );

  // Esc clears the selection.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onSelect(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSelect]);

  const onStampKey =
    (i: number) => (e: React.KeyboardEvent<HTMLButtonElement>) => {
      const post = posts[i];
      if (!post) return;
      const focus = (j: number) =>
        refs.current[Math.max(0, Math.min(posts.length - 1, j))]?.focus();
      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        focus(i + 1);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        focus(i - 1);
      } else if (e.key === "Home") {
        e.preventDefault();
        focus(0);
      } else if (e.key === "End") {
        e.preventDefault();
        focus(posts.length - 1);
      } else if (e.key === " ") {
        e.preventDefault();
        onSelect(selectedId === post.id ? null : post.id);
      } else if (e.key === "Enter") {
        e.preventDefault();
        onOpen(post.id);
      }
    };

  const activeTab = tabs[tabIndex];

  return (
    <div className="flex h-full min-h-[640px] flex-col p-4 sm:p-6">
      <div className="relative flex flex-1">
        {/* Binder holes */}
        <div
          className="hidden w-8 shrink-0 flex-col items-center justify-around py-16 sm:flex"
          aria-hidden
        >
          {[0, 1, 2, 3, 4].map((i) => (
            <span
              key={i}
              className={cn(
                "bg-muted",
                i % 2 ? "h-6 w-3 rounded-full" : "h-3 w-3 rounded-full",
              )}
            />
          ))}
        </div>

        {/* Grid paper */}
        <div
          className="bg-notebook relative flex-1 overflow-hidden rounded-sm border border-border"
          onClick={(e) => e.target === e.currentTarget && onSelect(null)}
        >
          <div className="absolute left-1/2 top-4 z-30 flex -translate-x-1/2 items-center gap-5 font-mono text-[12px] text-muted-foreground">
            <button
              onClick={() => setLayout("grid")}
              className={cn(
                "hit-area flex items-center gap-1.5 hover:text-foreground",
                layout === "grid" && "text-foreground",
              )}
            >
              <LayoutGrid className="h-3.5 w-3.5" /> organize
            </button>
            <button
              onClick={() => {
                setLayout("scatter");
                setSeed((s) => s + 1);
              }}
              className={cn(
                "hit-area flex items-center gap-1.5 hover:text-foreground",
                layout === "scatter" && "text-foreground",
              )}
            >
              <Shuffle className="h-3.5 w-3.5" /> shuffle
            </button>
          </div>

          {sample && (
            <Badge variant="notice" className="absolute right-3 top-3 z-30">
              sample · dev only
            </Badge>
          )}

          {posts.length === 0 ? (
            <div className="absolute inset-0 flex items-center justify-center font-mono text-[12px] text-muted-foreground">
              no posts in this category yet
            </div>
          ) : layout === "grid" ? (
            <div className="grid grid-cols-2 place-items-center gap-x-4 gap-y-10 px-6 pb-16 pt-16 md:grid-cols-3 xl:grid-cols-4">
              {posts.map((post, i) => (
                <motion.div
                  key={post.id}
                  layout
                  transition={{ type: "spring", stiffness: 260, damping: 28 }}
                >
                  <PostStamp
                    ref={(el) => {
                      refs.current[i] = el;
                    }}
                    post={post}
                    index={i}
                    selected={selectedId === post.id}
                    dimmed={selectedId !== null && selectedId !== post.id}
                    onSelect={() =>
                      onSelect(selectedId === post.id ? null : post.id)
                    }
                    onOpen={() => onOpen(post.id)}
                    onKeyDown={onStampKey(i)}
                  />
                </motion.div>
              ))}
            </div>
          ) : (
            <div className="relative h-full min-h-[600px]">
              {posts.map((post, i) => {
                const p = placements[i] ?? { left: 0, top: 0, rotate: 0 };
                const selected = selectedId === post.id;
                return (
                  <motion.div
                    key={post.id}
                    layout
                    className="absolute"
                    initial={false}
                    animate={{
                      left: selected ? "50%" : `${p.left}%`,
                      top: selected ? "50%" : `${p.top}%`,
                      x: selected ? "-50%" : 0,
                      y: selected ? "-50%" : 0,
                      rotate: selected ? 0 : p.rotate,
                    }}
                    transition={{ type: "spring", stiffness: 220, damping: 26 }}
                    style={{ zIndex: selected ? 20 : i + 1 }}
                  >
                    <PostStamp
                      ref={(el) => {
                        refs.current[i] = el;
                      }}
                      post={post}
                      index={i}
                      selected={selected}
                      dimmed={selectedId !== null && !selected}
                      onSelect={() => onSelect(selected ? null : post.id)}
                      onOpen={() => onOpen(post.id)}
                      onKeyDown={onStampKey(i)}
                    />
                  </motion.div>
                );
              })}
            </div>
          )}
        </div>

        {/* Category tabs on the right edge */}
        <div
          className="flex w-9 shrink-0 flex-col gap-1 pt-2"
          role="tablist"
          aria-label="Categories"
        >
          {tabs.map((tab) => {
            const active = tab.id === activeCategory;
            const color =
              tab.id === null
                ? "hsl(var(--muted-foreground))"
                : categoryColor(tab.id);
            return (
              <button
                key={tab.id ?? "all"}
                role="tab"
                aria-selected={active}
                onClick={() => onCategory(tab.id)}
                className={cn(
                  "-ml-px rounded-r-md border border-l-0 px-1.5 py-3 font-mono text-[10px] font-bold uppercase tracking-[0.18em] transition-all [writing-mode:vertical-rl]",
                  active
                    ? "pl-2.5"
                    : "border-dashed opacity-60 hover:opacity-100",
                )}
                style={{
                  color,
                  borderColor: color,
                  backgroundColor: active
                    ? `color-mix(in srgb, ${color} 16%, transparent)`
                    : "transparent",
                }}
              >
                {tab.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom strip */}
      <Overline
        asChild
        className="mt-3 flex items-center justify-between pl-0 pr-9 sm:pl-8"
      >
        <div>
          <span>wannasingh · notebook</span>
          <span className="hidden sm:inline">
            space select · ⏎ read · ← → move
          </span>
          <span className="flex items-center gap-2">
            {activeTab?.name ?? "All"} {padIndex(tabIndex + 1)}
            <button
              onClick={() => step(-1)}
              aria-label="Previous category"
              className="-m-1.5 p-1.5 hover:text-foreground"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => step(1)}
              aria-label="Next category"
              className="-m-1.5 p-1.5 hover:text-foreground"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </span>
        </div>
      </Overline>
    </div>
  );
}
