"use client";

// PF-30: a keyset list (`{items, next_cursor}`) kept in the query cache. Coming back to it
// shows the pages already loaded at once and refreshes them in the background; a server
// component can prefetch the first page (lib/api/server.ts `prefetchCursor`).

import { useInfiniteQuery, type InfiniteData, type QueryKey } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import type { Feed } from "@/lib/api/types";

export type CursorListStatus = "loading" | "idle" | "loading-more" | "done" | "error";

export type CursorPages<T> = InfiniteData<Feed<T>, string | null>;

export function useCursorQuery<T>(
  queryKey: QueryKey,
  fetchPage: (cursor: string | undefined, signal: AbortSignal) => Promise<Feed<T>>,
  options: {
    enabled?: boolean;
    refetchInterval?: number | false;
    /** Keep showing the previous key's items while a new key loads (filters, search). */
    keepPrevious?: boolean;
  } = {},
) {
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam, signal }) => fetchPage(pageParam ?? undefined, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    enabled: options.enabled,
    refetchInterval: options.refetchInterval,
    refetchIntervalInBackground: false,
    placeholderData: options.keepPrevious ? (previous) => previous : undefined,
  });

  const items = useMemo(() => query.data?.pages.flatMap((p) => p.items) ?? [], [query.data]);

  let status: CursorListStatus;
  if (query.isPending) status = query.isError ? "error" : "loading";
  else if (query.isFetchingNextPage) status = "loading-more";
  else if (query.isError && query.isFetchNextPageError) status = "error";
  else status = query.hasNextPage ? "idle" : "done";

  const { hasNextPage, isFetchingNextPage, fetchNextPage, refetch } = query;
  const loadMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);
  const reload = useCallback(() => void refetch(), [refetch]);

  return {
    items,
    status,
    loadMore,
    reload,
    error: query.error,
    hasMore: Boolean(hasNextPage),
    /** True while the items shown belong to the previous key (see keepPrevious). */
    previous: query.isPlaceholderData,
  };
}
