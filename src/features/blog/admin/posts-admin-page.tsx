"use client";

// PF-25: the admin post list looks like /blog — the carousel exactly as readers see it, then
// the same feed cards — with admin controls on each: feature / unfeature, carousel order,
// status, edit. Categories, series and the report queue are linked from here.

import { useDeferredValue, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Flag, Plus, Star, X } from "lucide-react";
import { toast } from "sonner";
import { useApiQuery, useBlogChanged } from "@/hooks/use-api-query";
import { queryKeys } from "@/lib/api/query-keys";
import { adminBlogApi, blogApi } from "@/lib/api/endpoints";
import { errorMessage } from "@/lib/api/client";
import type { AdminPost, PostStatus } from "@/lib/api/types";
import { formatShortDate, plural } from "@/lib/format";
import { PageColumn, PageHeader } from "@/components/layout/page";
import { Badge } from "@/components/ui/badge";
import { LineInput } from "@/components/ui/field";
import { Overline } from "@/components/ui/overline";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { TagFilter } from "@/components/ui/tag-filter";
import { postHref } from "@/features/blog/category-color";
import { CategoriesPanel } from "@/features/blog/admin/categories-panel";
import { categoryOptions } from "@/features/blog/admin/category-tree";
import { SeriesPanel } from "@/features/blog/admin/series-panel";
import { FeaturedCarousel } from "@/features/blog/featured-carousel";
import { PostFeedItem, PostFeedItemSkeleton } from "@/features/blog/post-feed-item";
import { PostHeroSkeleton } from "@/features/blog/post-hero";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const STATUS_OPTIONS: Array<{ value: PostStatus; label: string }> = [
  { value: "published", label: "Published" },
  { value: "draft", label: "Drafts" },
];

/** Matches `MAX_FEATURED` in the Rust application layer. */
const MAX_SLIDES = 8;

const control =
  "hit-area inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40";

/** Featured posts by carousel position. */
function carouselOrder(posts: AdminPost[]): AdminPost[] {
  return posts
    .filter((p) => p.featured_rank !== null)
    .sort((a, b) => (a.featured_rank ?? 0) - (b.featured_rank ?? 0));
}

export default function PostsAdminPage() {
  const [status, setStatus] = useState<PostStatus | null>(null);
  const [category, setCategory] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const q = useDeferredValue(query.trim());

  const filter = {
    status: status ?? undefined,
    category: category ?? undefined,
    q: q || undefined,
  };
  const posts = useApiQuery(queryKeys.adminPosts(filter), () => adminBlogApi.posts(filter));
  // Every post, unfiltered: the carousel is set from the whole list.
  const all = useApiQuery(queryKeys.adminPosts({}), () => adminBlogApi.posts());
  const categories = useApiQuery(queryKeys.adminCategories, () => blogApi.categories());
  const series = useApiQuery(queryKeys.adminSeries, () => blogApi.series());
  const reports = useApiQuery(queryKeys.adminOpenReports, () => adminBlogApi.openReports());
  const changed = useBlogChanged();

  const featured = all.status === "success" ? carouselOrder(all.data) : [];
  const live = featured.filter((p) => p.status === "published");
  const ids = featured.map((p) => p.id);

  async function setCarousel(next: number[], message: string) {
    setSaving(true);
    try {
      await adminBlogApi.setFeatured(next);
      changed();
      toast.success(message);
    } catch (error) {
      toast.error(errorMessage(error, "Could not change the carousel"));
    } finally {
      setSaving(false);
    }
  }

  const toggleFeatured = (post: AdminPost) =>
    post.featured_rank !== null
      ? setCarousel(ids.filter((id) => id !== post.id), "Removed from the carousel")
      : setCarousel([...ids, post.id], "Added to the carousel");

  const move = (index: number, by: number) => {
    const next = [...ids];
    const [id] = next.splice(index, 1);
    next.splice(index + by, 0, id);
    void setCarousel(next, "Carousel order saved");
  };

  const openReports = reports.status === "success" ? reports.data.open : 0;
  const filtered = Boolean(status || category || q);

  return (
    <PageColumn className="max-w-3xl">
      <PageHeader
        label="admin · blog"
        title="Posts"
        subtitle="What readers see on /blog, with the controls to run it."
      >
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/admin/blog/reports"
            className="inline-flex items-center gap-1.5 rounded-sm border border-border px-3 py-1 font-mono text-[12px] text-muted-foreground transition-colors hover:border-foreground hover:text-foreground"
          >
            <Flag className="h-3.5 w-3.5" /> reports
            {openReports > 0 && (
              <span className="rounded-full bg-destructive px-1.5 text-[10px] tabular-nums text-destructive-foreground">
                {openReports}
              </span>
            )}
          </Link>
          <Link
            href="/admin/blog/new"
            className="inline-flex items-center gap-1.5 rounded-sm border border-foreground px-3 py-1 font-mono text-[12px] text-foreground transition-colors hover:bg-foreground hover:text-background"
          >
            <Plus className="h-3.5 w-3.5" /> new post
          </Link>
        </div>
      </PageHeader>

      <section aria-label="Carousel" className="mb-14">
        <Overline className="mb-4 flex items-center justify-between">
          <span>Carousel · as on /blog</span>
          <span>
            {plural(featured.length, "slide")} · max {MAX_SLIDES}
          </span>
        </Overline>
        {all.status === "loading" && (
          <LoadingState label="Loading carousel">
            <PostHeroSkeleton />
          </LoadingState>
        )}
        {all.status === "error" && <ErrorState error={all.error} onRetry={all.reload} />}
        {all.status === "success" && live.length === 0 && (
          <p className="rounded-sm border border-dashed border-border p-4 text-[12px] text-muted-foreground">
            Nothing featured: /blog shows the newest post. Use “feature” on a published post below.
          </p>
        )}
        {live.length > 0 && <FeaturedCarousel posts={live} />}
        {featured.length > 0 && (
          <ol className="mt-6 divide-y divide-dashed divide-border/60 border-y border-dashed border-border">
            {featured.map((post, i) => (
              <li key={post.id} className="flex items-center gap-3 py-2 text-[13px]">
                <span className="w-6 font-mono text-[11px] tabular-nums text-muted-foreground">
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1 truncate text-foreground">{post.title}</span>
                {post.status === "draft" && <Badge variant="notice">draft · hidden</Badge>}
                <span className="flex items-center gap-1">
                  <button
                    type="button"
                    className={control}
                    disabled={saving || i === 0}
                    onClick={() => move(i, -1)}
                    aria-label={`Move ${post.title} earlier`}
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    className={control}
                    disabled={saving || i === featured.length - 1}
                    onClick={() => move(i, 1)}
                    aria-label={`Move ${post.title} later`}
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    className={cn(control, "hover:text-destructive")}
                    disabled={saving}
                    onClick={() => void toggleFeatured(post)}
                    aria-label={`Remove ${post.title} from the carousel`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <div className="mb-2 flex flex-col gap-3 border-y border-dashed border-border py-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <TagFilter label="Status" options={STATUS_OPTIONS} value={status} onChange={setStatus} />
          <LineInput
            aria-label="Search posts"
            placeholder="search title or summary…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="max-w-[14rem]"
          />
        </div>
        {categories.status === "success" && categories.data.length > 0 && (
          <TagFilter
            label="Category"
            allLabel="Any category"
            options={categoryOptions(categories.data).map((c) => ({
              value: c.id,
              label: c.label,
            }))}
            value={category}
            onChange={setCategory}
          />
        )}
      </div>

      {posts.status === "loading" && (
        <LoadingState label="Loading posts">
          <Skeleton className="mt-4 h-2.5 w-14" />
          <ul className="divide-y divide-dashed divide-border">
            {Array.from({ length: 4 }, (_, i) => (
              <li key={i}>
                <PostFeedItemSkeleton />
              </li>
            ))}
          </ul>
        </LoadingState>
      )}
      {posts.status === "error" && <ErrorState error={posts.error} onRetry={posts.reload} />}
      {posts.status === "success" && posts.data.length === 0 && (
        <EmptyState
          title={filtered ? "No posts match." : "No posts yet."}
          hint={filtered ? "Clear the filters to see everything." : "Start with “new post”."}
        />
      )}
      {posts.status === "success" && posts.data.length > 0 && (
        <>
          <p className="mt-4 font-mono text-[11px] text-muted-foreground">
            {plural(posts.data.length, "post")}
          </p>
          <ul className="divide-y divide-dashed divide-border">
            {posts.data.map((post) => {
              const slide = ids.indexOf(post.id);
              return (
                <li key={post.id}>
                  <div className={cn(post.status === "draft" && "opacity-75")}>
                    <PostFeedItem post={post} />
                  </div>
                  <div className="-mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 pb-5">
                    <Badge variant={post.status === "draft" ? "notice" : "tag"}>
                      {post.status}
                    </Badge>
                    {slide >= 0 && <Badge variant="tag">slide {slide + 1}</Badge>}
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {post.status === "draft" ? "edited" : "published"}{" "}
                      {formatShortDate(
                        post.status === "draft"
                          ? (post.updated_at ?? post.published_at)
                          : post.published_at,
                      )}
                    </span>
                    <span className="ml-auto flex items-center gap-4">
                      <button
                        type="button"
                        className={cn(control, slide >= 0 && "text-highlight")}
                        disabled={saving || (slide < 0 && featured.length >= MAX_SLIDES)}
                        onClick={() => void toggleFeatured(post)}
                        aria-pressed={slide >= 0}
                      >
                        <Star className={cn("h-3.5 w-3.5", slide >= 0 && "fill-current")} />
                        {slide >= 0 ? "unfeature" : "feature"}
                      </button>
                      <Link href={postHref(post)} className={control}>
                        view
                      </Link>
                      <Link href={`/admin/blog/${post.id}`} className={control}>
                        edit
                      </Link>
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {categories.status === "success" && (
        <div className="mt-14">
          <CategoriesPanel
            categories={categories.data}
            onChange={() => {
              changed();
            }}
          />
        </div>
      )}
      {series.status === "success" && (
        <div className="mt-14">
          <SeriesPanel series={series.data} onChange={changed} />
        </div>
      )}
    </PageColumn>
  );
}
