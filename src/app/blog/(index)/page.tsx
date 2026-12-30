import BlogIndexPage from "@/features/blog/blog-index-page";
import { Prefetch } from "@/lib/api/prefetch";
import { FEED_PAGE_SIZE, queryKeys } from "@/lib/api/query-keys";
import { prefetchCursor, prefetchGet, withQuery } from "@/lib/api/server";

// PF-30: the carousel, categories and first feed page come with the HTML, in parallel.
export default function Page() {
  return (
    <Prefetch
      load={(c) =>
        Promise.all([
          prefetchGet(c, queryKeys.blogFeatured, "/blog/featured"),
          prefetchGet(c, queryKeys.blogCategories, "/blog/categories"),
          prefetchCursor(c, queryKeys.blogFeed(null, ""), withQuery("/blog/posts", { limit: FEED_PAGE_SIZE })),
        ])
      }
    >
      <BlogIndexPage />
    </Prefetch>
  );
}
