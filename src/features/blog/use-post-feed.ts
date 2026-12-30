"use client";

// PF-23: the /blog feed. Pages come from the API with a keyset cursor, so posts published
// while someone scrolls never repeat or shift. Changing the filter starts a new feed.
// PF-30: the pages live in the query cache (the first one arrives with the page from the
// server), so coming back to /blog shows every page already scrolled, at once; a new filter
// keeps the old list on screen, dimmed, until its first page answers.

import { useCallback } from "react";
import { ApiError } from "@/lib/api/client";
import { blogApi } from "@/lib/api/endpoints";
import { FEED_PAGE_SIZE, queryKeys } from "@/lib/api/query-keys";
import type { Feed, PostSummary } from "@/lib/api/types";
import { useCursorQuery } from "@/hooks/use-cursor-query";
import { SAMPLE_POSTS } from "@/features/blog/sample-posts";

const DEV = process.env.NODE_ENV !== "production";
export { FEED_PAGE_SIZE };

export interface FeedFilter {
  category: number | null;
  q: string;
}

export type { CursorListStatus as FeedStatus } from "@/hooks/use-cursor-query";

function samples(filter: FeedFilter): PostSummary[] {
  const q = filter.q.trim().toLowerCase();
  return SAMPLE_POSTS.filter(
    (p) =>
      (filter.category === null || p.category?.id === filter.category) &&
      (!q || `${p.title} ${p.description ?? ""}`.toLowerCase().includes(q)),
  );
}

/** The API's query for one feed page (the server prefetch builds the same one). */
export function feedQuery(filter: FeedFilter, cursor?: string) {
  return {
    limit: FEED_PAGE_SIZE,
    cursor,
    category: filter.category ?? undefined,
    q: filter.q.trim() || undefined,
  };
}

export function usePostFeed(filter: FeedFilter) {
  const fetchPage = useCallback(
    async (cursor: string | undefined, signal: AbortSignal): Promise<Feed<PostSummary>> => {
      try {
        return await blogApi.posts(feedQuery(filter, cursor), signal);
      } catch (error) {
        // `next dev` without the API: design samples instead of an error.
        if (DEV && !cursor && error instanceof ApiError && error.unreachable) {
          return { items: samples(filter), next_cursor: null };
        }
        throw error;
      }
    },
    [filter],
  );
  const feed = useCursorQuery(queryKeys.blogFeed(filter.category, filter.q.trim()), fetchPage, {
    keepPrevious: true,
  });
  const sample = feed.items.length > 0 && SAMPLE_POSTS.includes(feed.items[0]);
  return { ...feed, sample, retry: feed.reload };
}
