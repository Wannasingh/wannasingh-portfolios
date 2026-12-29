// Server-side blog reads (route handlers and server components). The browser uses blogApi.
// These run without the reader's cookie: they only ever see published posts.

import type { Page, PostDetail, PostSummary } from "@/lib/api/types";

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
    (await getJson<Page<PostSummary>>(`/blog/posts?limit=${limit}`, 60))
      ?.items ?? null
  );
}

/** A published post for page metadata, or null. */
export async function publishedPost(id: number): Promise<PostDetail | null> {
  return getJson<PostDetail>(`/blog/posts/${id}`, 60);
}
