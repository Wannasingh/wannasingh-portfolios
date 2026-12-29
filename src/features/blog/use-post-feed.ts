"use client";

// PF-23: the /blog feed. Pages come from the API with a keyset cursor, so posts published
// while someone scrolls never repeat or shift. Changing the filter starts a new feed.

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api/client";
import { blogApi } from "@/lib/api/endpoints";
import type { PostSummary } from "@/lib/api/types";
import { SAMPLE_POSTS } from "@/features/blog/sample-posts";

const DEV = process.env.NODE_ENV !== "production";
export const FEED_PAGE_SIZE = 8;

export interface FeedFilter {
  category: number | null;
  q: string;
}

export type FeedStatus = "loading" | "idle" | "loading-more" | "done" | "error";

interface FeedState {
  items: PostSummary[];
  cursor: string | null;
  status: FeedStatus;
  error: unknown;
  /** True when showing design samples because the API is down in `next dev`. */
  sample: boolean;
}

const START: FeedState = { items: [], cursor: null, status: "loading", error: null, sample: false };

function samples(filter: FeedFilter): PostSummary[] {
  const q = filter.q.trim().toLowerCase();
  return SAMPLE_POSTS.filter(
    (p) =>
      (filter.category === null || p.category?.id === filter.category) &&
      (!q || `${p.title} ${p.description ?? ""}`.toLowerCase().includes(q)),
  );
}

export function usePostFeed(filter: FeedFilter) {
  const [state, setState] = useState<FeedState>(START);
  const run = useRef(0);
  const abort = useRef<AbortController | null>(null);

  const load = useCallback(
    async (cursor: string | null) => {
      const id = ++run.current;
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      setState((s) =>
        cursor === null
          ? START
          : { ...s, status: "loading-more", error: null },
      );
      try {
        const page = await blogApi.posts(
          {
            limit: FEED_PAGE_SIZE,
            cursor: cursor ?? undefined,
            category: filter.category ?? undefined,
            q: filter.q.trim() || undefined,
          },
          controller.signal,
        );
        if (id !== run.current) return;
        setState((s) => ({
          items: cursor === null ? page.items : [...s.items, ...page.items],
          cursor: page.next_cursor,
          status: page.next_cursor ? "idle" : "done",
          error: null,
          sample: false,
        }));
      } catch (error) {
        if (id !== run.current) return;
        if (DEV && cursor === null && error instanceof ApiError && error.unreachable) {
          setState({ items: samples(filter), cursor: null, status: "done", error: null, sample: true });
          return;
        }
        setState((s) => ({ ...s, status: "error", error }));
      }
    },
    [filter],
  );

  useEffect(() => {
    void load(null);
    return () => {
      run.current += 1;
      abort.current?.abort();
    };
  }, [load]);

  const loadMore = useCallback(() => {
    if (state.status === "idle" && state.cursor) void load(state.cursor);
  }, [state.status, state.cursor, load]);

  /** After an error: retry the page that failed (or the first page). */
  const retry = useCallback(() => {
    void load(state.items.length > 0 ? state.cursor : null);
  }, [state.items.length, state.cursor, load]);

  return { ...state, loadMore, retry };
}
