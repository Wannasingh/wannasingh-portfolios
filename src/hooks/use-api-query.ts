// PF-33: admin reads through TanStack Query, in the small {status, data, error, reload} shape
// the admin pages render from. Compared with a plain effect:
// - a page opened again shows its cached copy at once (and refreshes it in the background);
// - a refresh keeps the rows on screen instead of going back to the skeleton;
// - `useBlogChanged()` marks every admin and public blog read stale after a write, so the
//   list, the carousel and /blog all show what was saved.

import {
  keepPreviousData,
  useQuery,
  useQueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { useCallback } from "react";

export type ApiQueryState<T> =
  | { status: "loading"; data: undefined; error: undefined }
  | { status: "success"; data: T; error: undefined }
  | { status: "error"; data: undefined; error: unknown };

type Options = {
  /**
   * For data a form is built from: never refetch while open (focus, staleness, writes) and
   * keep no copy after closing, so the form always opens from a fresh read.
   */
  frozen?: boolean;
};

export function useApiQuery<T>(
  key: QueryKey,
  load: () => Promise<T>,
  { frozen = false }: Options = {},
): ApiQueryState<T> & { reload: () => void; refreshing: boolean } {
  const query = useQuery({
    queryKey: key,
    queryFn: load,
    // Lists keep their rows while a new filter loads; a form never shows another post's data.
    ...(frozen
      ? { staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false }
      : { placeholderData: keepPreviousData }),
  });
  const { refetch } = query;
  const reload = useCallback(() => void refetch(), [refetch]);
  const refreshing = query.isFetching && query.data !== undefined;

  if (query.data !== undefined) {
    return {
      status: "success",
      data: query.data,
      error: undefined,
      reload,
      refreshing,
    };
  }
  if (query.isError) {
    return {
      status: "error",
      data: undefined,
      error: query.error,
      reload,
      refreshing,
    };
  }
  return {
    status: "loading",
    data: undefined,
    error: undefined,
    reload,
    refreshing,
  };
}

/** Call after any blog write in the admin: everything that reads blog data refetches. */
export function useBlogChanged(): () => void {
  const client = useQueryClient();
  return useCallback(() => {
    for (const prefix of [["admin"], ["blog"], ["users"]]) {
      void client.invalidateQueries({
        queryKey: prefix,
        // An open editor keeps the form it was built from (see `frozen`).
        predicate: (query) => query.queryKey[2] !== "editor",
      });
    }
  }, [client]);
}
