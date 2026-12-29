// Server-side blog reads (route handlers and server components). The browser uses blogApi.

import type { Page, PostSummary } from "@/lib/api/types";

function backendUrl(): string {
  return (process.env.BACKEND_URL || "http://127.0.0.1:8080").replace(/\/+$/, "");
}

/** Latest published posts, or null when the API is not reachable (the caller shows a placeholder). */
export async function latestPosts(limit = 5): Promise<PostSummary[] | null> {
  try {
    const res = await fetch(`${backendUrl()}/api/v1/blog/posts?limit=${limit}`, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return null;
    return ((await res.json()) as Page<PostSummary>).items;
  } catch {
    return null;
  }
}
