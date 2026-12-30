"use client";

// PF-23/25: /blog — the featured posts as a carousel, then every post as an endless feed
// (keyset pages from the API, skeletons while loading). Filtering hides the carousel.

import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { PageColumn } from "@/components/layout/page";
import { BlogIndexHeader } from "@/features/blog/blog-index-header";
import { LineInput } from "@/components/ui/field";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { TagFilter } from "@/components/ui/tag-filter";
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/api/query-keys";
import { useInfiniteScroll } from "@/hooks/use-infinite-scroll";
import { ApiError } from "@/lib/api/client";
import { blogApi } from "@/lib/api/endpoints";
import type { Category, PostSummary } from "@/lib/api/types";
import { PostFeedItem, PostFeedItemSkeleton } from "@/features/blog/post-feed-item";
import { FeaturedCarousel } from "@/features/blog/featured-carousel";
import { PostHeroSkeleton } from "@/features/blog/post-hero";
import { SAMPLE_CATEGORIES, SAMPLE_POSTS } from "@/features/blog/sample-posts";
import { usePostFeed } from "@/features/blog/use-post-feed";

const DEV = process.env.NODE_ENV !== "production";

/** In `next dev` without the API, fall back to design samples instead of an error. */
async function orSample<T>(load: Promise<T>, sample: T): Promise<T> {
  try {
    return await load;
  } catch (error) {
    if (DEV && error instanceof ApiError && error.unreachable) return sample;
    throw error;
  }
}

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

export default function BlogIndexPage() {
  const [category, setCategory] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim(), 300);
  const filter = useMemo(() => ({ category, q }), [category, q]);
  const filtered = category !== null || q !== "";

  const feed = usePostFeed(filter);
  // All three arrive with the page (server prefetch) and stay cached for back/forward.
  const featured = useQuery({
    queryKey: queryKeys.blogFeatured,
    queryFn: ({ signal }) => orSample(blogApi.featured(signal), { items: SAMPLE_POSTS.slice(0, 3) }),
  });
  const categories = useQuery<Category[]>({
    queryKey: queryKeys.blogCategories,
    queryFn: () => orSample(blogApi.categories(), SAMPLE_CATEGORIES),
  });

  const slides = filtered ? [] : (featured.data?.items ?? []);
  // Only one slide (nothing featured, newest shown): don't repeat it in the feed.
  const hero = slides.length === 1 ? slides[0] : null;
  const items: PostSummary[] = hero ? feed.items.filter((p) => p.id !== hero.id) : feed.items;
  const sentinel = useInfiniteScroll<HTMLDivElement>(feed.loadMore, feed.status === "idle");

  const firstLoad = feed.status === "loading";
  const options = (categories.data ?? [])
    .filter((c) => (c.post_count ?? 0) > 0 || c.id === category)
    .map((c) => ({ value: c.id, label: c.name }));

  return (
    <PageColumn className="max-w-3xl">
      <BlogIndexHeader />

      {feed.sample && (
        <p className="-mt-8 mb-8 font-mono text-[11px] text-muted-foreground">
          sample posts · dev only (the API is not running)
        </p>
      )}

      {!filtered && (
        <section aria-label="Featured posts" className="mb-14">
          {featured.isPending && (
            <LoadingState label="Loading featured posts">
              <PostHeroSkeleton />
            </LoadingState>
          )}
          <FeaturedCarousel posts={slides} />
        </section>
      )}

      <div className="sticky top-0 z-10 -mx-6 flex flex-col gap-4 border-y border-dashed border-border bg-background/90 px-6 py-4 backdrop-blur sm:flex-row sm:items-center sm:justify-between">
        {options.length > 0 ? (
          <TagFilter label="Category" options={options} value={category} onChange={setCategory} />
        ) : (
          <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">All posts</span>
        )}
        <label className="relative flex w-full items-center sm:w-56">
          <Search className="pointer-events-none absolute left-0 h-3.5 w-3.5 text-muted-foreground" aria-hidden />
          <LineInput
            type="search"
            aria-label="Search posts"
            placeholder="search posts…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-6"
          />
        </label>
      </div>

      <section
        aria-label={filtered ? "Matching posts" : "All posts"}
        aria-busy={firstLoad || feed.status === "loading-more" || feed.previous}
        className={feed.previous ? "opacity-60 transition-opacity" : "transition-opacity"}
      >
        {feed.status === "error" && items.length === 0 ? (
          <div className="py-12">
            <ErrorState error={feed.error} onRetry={feed.retry} />
          </div>
        ) : (
          <>
            <ul className="divide-y divide-dashed divide-border">
              {items.map((post) => (
                <li key={post.id}>
                  <PostFeedItem post={post} />
                </li>
              ))}
              {(firstLoad || feed.status === "loading-more") &&
                Array.from({ length: firstLoad ? 3 : 2 }, (_, i) => (
                  <li key={`skeleton-${i}`}>
                    <PostFeedItemSkeleton />
                  </li>
                ))}
            </ul>

            {feed.status === "done" && items.length === 0 && slides.length === 0 && (
              <EmptyState
                className="py-16"
                title={filtered ? "No posts match." : "Nothing published yet."}
                hint={filtered ? "Try another category or search." : undefined}
              />
            )}

            {feed.status === "error" && items.length > 0 && (
              <p className="py-8 text-center font-mono text-[12px] text-muted-foreground">
                couldn&apos;t load more ·{" "}
                <button type="button" onClick={feed.retry} className="hit-area text-foreground underline-offset-4 hover:underline">
                  retry
                </button>
              </p>
            )}

            {feed.status === "idle" && (
              <div ref={sentinel} className="flex justify-center py-8">
                <button
                  type="button"
                  onClick={feed.loadMore}
                  className="hit-area font-mono text-[12px] text-muted-foreground hover:text-foreground"
                >
                  load more
                </button>
              </div>
            )}

            {feed.status === "done" && (items.length > 0 || slides.length > 0) && (
              <p className="py-10 text-center font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground/70">
                — that’s everything —
              </p>
            )}
          </>
        )}
        <p className="sr-only" aria-live="polite">
          {feed.status === "loading-more" ? "Loading more posts" : ""}
        </p>
      </section>
    </PageColumn>
  );
}
