import { useAsync } from "@/hooks/use-async";
import { ApiError } from "@/lib/api/client";
import { blogApi } from "@/lib/api/endpoints";
import type { Category, PostSummary } from "@/lib/api/types";
import { SAMPLE_CATEGORIES, SAMPLE_POSTS } from "@/features/blog/sample-posts";

const DEV = process.env.NODE_ENV !== "production";

export interface BlogIndex {
  posts: PostSummary[];
  categories: Category[];
  /** True when showing design samples because the API is down in `next dev`. */
  sample: boolean;
}

async function loadBlogIndex(): Promise<BlogIndex> {
  try {
    const [page, categories] = await Promise.all([blogApi.posts({ limit: 48 }), blogApi.categories()]);
    return { posts: page.items, categories, sample: false };
  } catch (error) {
    if (DEV && error instanceof ApiError && error.unreachable) {
      return { posts: SAMPLE_POSTS, categories: SAMPLE_CATEGORIES, sample: true };
    }
    throw error;
  }
}

export function useBlogIndex() {
  return useAsync(loadBlogIndex);
}
