"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Feed } from "@/lib/api/types";

export type CursorListStatus =
  "loading" | "idle" | "loading-more" | "done" | "error";

/**
 * A list read in keyset pages (`{items, next_cursor}`): loads the first page on mount and
 * when `deps` change, appends the next page on `loadMore()`, and ignores answers from
 * requests that were superseded.
 */
export function useCursorList<T>(
  fetchPage: (
    cursor: string | undefined,
    signal: AbortSignal,
  ) => Promise<Feed<T>>,
  deps: React.DependencyList = [],
) {
  const [items, setItems] = useState<T[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<CursorListStatus>("loading");
  const abort = useRef<AbortController | null>(null);
  const fetchRef = useRef(fetchPage);
  fetchRef.current = fetchPage;

  const load = useCallback(async (from: string | null) => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setStatus(from ? "loading-more" : "loading");
    try {
      const page = await fetchRef.current(from ?? undefined, controller.signal);
      if (controller.signal.aborted) return;
      setItems((list) => (from ? [...list, ...page.items] : page.items));
      setCursor(page.next_cursor);
      setStatus(page.next_cursor ? "idle" : "done");
    } catch {
      if (!controller.signal.aborted) setStatus("error");
    }
  }, []);

  useEffect(() => {
    void load(null);
    return () => abort.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- callers pass their own deps
  }, deps);

  const loadMore = useCallback(() => {
    if (status === "idle" && cursor) void load(cursor);
  }, [status, cursor, load]);

  const reload = useCallback(() => void load(null), [load]);

  return {
    items,
    setItems,
    status,
    loadMore,
    reload,
    hasMore: cursor !== null,
  };
}
