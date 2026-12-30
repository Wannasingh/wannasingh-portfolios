// PF-30: reads from the Rust API inside server components, so a page arrives with its data
// instead of fetching it after the JavaScript runs. The reader's session cookie is forwarded,
// so signed-in pages (messages, notifications, liked_by_me) render as the reader sees them.
// Never import this from a client component: it reads request cookies.

import { cache } from "react";
import { cookies } from "next/headers";
import type { QueryClient } from "@tanstack/react-query";
import { ApiError } from "@/lib/api/client";
import type { Feed } from "@/lib/api/types";

const SESSION_COOKIE = "wsh_session";
const SERVER_TIMEOUT_MS = 3000;

function backendUrl(): string {
  return (process.env.BACKEND_URL || "http://127.0.0.1:8080").replace(/\/+$/, "");
}

export async function sessionCookie(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

/**
 * GET one API path as the current reader. Deduplicated within a request (metadata and page
 * share one call). Throws ApiError like the browser client, so callers can tell 404 apart.
 */
export const serverGet = cache(async function serverGet<T>(path: string): Promise<T> {
  const session = await sessionCookie();
  let res: Response;
  try {
    res = await fetch(`${backendUrl()}/api/v1${path}`, {
      headers: session ? { cookie: `${SESSION_COOKIE}=${session}` } : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(SERVER_TIMEOUT_MS),
    });
  } catch {
    throw new ApiError(503, "unreachable", "The server could not be reached.");
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
    throw new ApiError(res.status, body?.error?.code ?? "http_error", body?.error?.message ?? `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}) as <T>(path: string) => Promise<T>;

/** Path with a query string, skipping empty values (same rules as the browser client). */
export function withQuery(path: string, query: Record<string, string | number | null | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

/** First page of a keyset list, in the shape `useCursorQuery` reads from the cache. */
export function prefetchCursor(client: QueryClient, queryKey: readonly unknown[], path: string) {
  return client.prefetchInfiniteQuery({
    queryKey,
    queryFn: () => serverGet<Feed<unknown>>(path),
    initialPageParam: null as string | null,
    getNextPageParam: (last: Feed<unknown>) => last.next_cursor,
  });
}

/** One plain (non-paged) read into the cache. */
export function prefetchGet(client: QueryClient, queryKey: readonly unknown[], path: string) {
  return client.prefetchQuery({ queryKey, queryFn: () => serverGet<unknown>(path) });
}
