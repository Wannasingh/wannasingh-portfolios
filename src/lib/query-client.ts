// PF-30: one place for TanStack Query defaults.
//
// - Data stays fresh for 30 s: going back to a page, or opening it again, shows the cached
//   copy at once and refreshes it in the background (stale-while-revalidate).
// - Unused data is kept for 5 minutes, so back/forward never shows a skeleton.
// - One retry, never for 4xx answers (a 404 or 401 will not change by asking again).

import { QueryClient, isServer } from "@tanstack/react-query";
import { ApiError } from "@/lib/api/client";

export const STALE_MS = 30_000;

export function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: STALE_MS,
        gcTime: 5 * 60_000,
        refetchOnWindowFocus: true,
        retry: (count, error) =>
          count < 1 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
      },
      dehydrate: {
        // Only data that loaded: a failed server prefetch lets the browser try itself.
        shouldDehydrateQuery: (query) => query.state.status === "success",
      },
    },
  });
}

let browserClient: QueryClient | undefined;

/** A new client per server request; one client for the whole browser session. */
export function getQueryClient(): QueryClient {
  if (isServer) return makeQueryClient();
  browserClient ??= makeQueryClient();
  return browserClient;
}
