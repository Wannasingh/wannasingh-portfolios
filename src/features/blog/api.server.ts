// Server-side blog reads (route handlers and server components). The browser uses blogApi.
// They run without the reader's cookie (published posts only), except postExists, which
// forwards the session cookie so an admin can open a draft.

import type { Feed, PostDetail, PostSummary } from "@/lib/api/types";

function backendUrl(): string {
  return (process.env.BACKEND_URL || "http://127.0.0.1:8080").replace(
    /\/+$/,
    "",
  );
}

async function getJson<T>(path: string, revalidate: number): Promise<T | null> {
  try {
    const res = await fetch(`${backendUrl()}/api/v1${path}`, {
      next: { revalidate },
      signal: AbortSignal.timeout(1500),
    });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

/** Latest published posts, or null when the API is not reachable (the caller shows a placeholder). */
export async function latestPosts(limit = 5): Promise<PostSummary[] | null> {
  return (
    (await getJson<Feed<PostSummary>>(`/blog/posts?limit=${limit}`, 60))
      ?.items ?? null
  );
}

/** Same shape the API accepts: lower-case ASCII words joined by "-". */
export function isPostSlug(raw: string): boolean {
  return (
    raw.length >= 3 &&
    raw.length <= 120 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(raw)
  );
}

/** A published post for page metadata (never a draft), or null. */
export async function publishedPost(slug: string): Promise<PostDetail | null> {
  return getJson<PostDetail>(`/blog/posts/${slug}`, 60);
}

export type PostLookup = "found" | "missing" | "unknown";

/**
 * Whether the reader may see this post: "missing" becomes a real 404. "unknown" (API
 * down) lets the page render and show its own offline state.
 */
export async function postExists(
  slug: string,
  session: string | undefined,
): Promise<PostLookup> {
  try {
    const res = await fetch(`${backendUrl()}/api/v1/blog/posts/${slug}`, {
      headers: session ? { cookie: `wsh_session=${session}` } : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(1500),
    });
    if (res.ok) return "found";
    return res.status === 404 ? "missing" : "unknown";
  } catch {
    return "unknown";
  }
}
