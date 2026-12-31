// Server-side blog reads for the home page (published posts only, cached 60 s). Pages that
// read as the signed-in reader use lib/api/server.ts. The browser uses blogApi.

import type { Feed, PostSummary } from "@/lib/api/types";
import { backendUrl } from "@/lib/api/backend-url";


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
