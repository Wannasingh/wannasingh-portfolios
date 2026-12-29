"use client";

import { useDeferredValue, useState } from "react";
import Link from "next/link";
import { Heart, MessageSquare, Plus } from "lucide-react";
import { useAsync } from "@/hooks/use-async";
import { adminBlogApi, blogApi } from "@/lib/api/endpoints";
import type { PostStatus } from "@/lib/api/types";
import { formatShortDate, plural } from "@/lib/format";
import { PageColumn, PageHeader } from "@/components/layout/page";
import { Badge } from "@/components/ui/badge";
import { LineInput } from "@/components/ui/field";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { TagFilter } from "@/components/ui/tag-filter";
import { categoryColor, postHref } from "@/features/blog/category-color";
import { CategoriesPanel } from "@/features/blog/admin/categories-panel";

const STATUS_OPTIONS: Array<{ value: PostStatus; label: string }> = [
  { value: "published", label: "Published" },
  { value: "draft", label: "Drafts" },
];

export default function PostsAdminPage() {
  const [status, setStatus] = useState<PostStatus | null>(null);
  const [category, setCategory] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const q = useDeferredValue(query.trim());

  const posts = useAsync(
    () =>
      adminBlogApi.posts({
        status: status ?? undefined,
        category: category ?? undefined,
        q: q || undefined,
      }),
    [status, category, q],
  );
  const categories = useAsync(() => blogApi.categories());

  return (
    <PageColumn className="max-w-4xl">
      <PageHeader
        label="admin · blog"
        title="Posts"
        subtitle="Write, publish, feature and organise posts."
      >
        <Link
          href="/admin/blog/new"
          className="inline-flex items-center gap-1.5 rounded-sm border border-foreground px-3 py-1 font-mono text-[12px] text-foreground transition-colors hover:bg-foreground hover:text-background"
        >
          <Plus className="h-3.5 w-3.5" /> new post
        </Link>
      </PageHeader>

      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <TagFilter
            label="Status"
            options={STATUS_OPTIONS}
            value={status}
            onChange={setStatus}
          />
          {categories.status === "success" && categories.data.length > 0 && (
            <TagFilter
              label="Category"
              allLabel="Any category"
              options={categories.data.map((c) => ({
                value: c.id,
                label: c.name,
              }))}
              value={category}
              onChange={setCategory}
            />
          )}
        </div>
        <LineInput
          aria-label="Search posts"
          placeholder="search title or summary…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="max-w-[16rem]"
        />
      </div>

      {posts.status === "loading" && (
        <LoadingState label="ls posts" className="min-h-[12rem]" />
      )}
      {posts.status === "error" && (
        <ErrorState error={posts.error} onRetry={posts.reload} />
      )}
      {posts.status === "success" && posts.data.length === 0 && (
        <EmptyState
          title={status || category || q ? "No posts match." : "No posts yet."}
          hint={
            status || category || q
              ? "Clear the filters to see everything."
              : "Start with “new post”."
          }
        />
      )}
      {posts.status === "success" && posts.data.length > 0 && (
        <>
          <p className="mb-2 font-mono text-[11px] text-muted-foreground">
            {plural(posts.data.length, "post")}
          </p>
          <ul className="divide-y divide-dashed divide-border/60 border-y border-dashed border-border">
            {posts.data.map((post) => (
              <li
                key={post.id}
                className="group grid grid-cols-[1fr_auto] items-center gap-4 py-3"
              >
                <Link href={`/admin/blog/${post.id}`} className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span
                      aria-hidden
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ background: categoryColor(post.category?.id) }}
                    />
                    <span className="truncate text-[14px] text-foreground group-hover:underline">
                      {post.title}
                    </span>
                    {post.status === "draft" && (
                      <Badge variant="notice">draft</Badge>
                    )}
                    {post.featured && <Badge variant="tag">featured</Badge>}
                  </span>
                  <span className="mt-1 block truncate pl-4 font-mono text-[11px] text-muted-foreground">
                    {post.category?.name ?? "Uncategorised"} ·{" "}
                    {post.status === "draft" ? "edited" : "published"}{" "}
                    {formatShortDate(
                      post.status === "draft"
                        ? (post.updated_at ?? post.published_at)
                        : post.published_at,
                    )}
                  </span>
                </Link>
                <span className="flex items-center gap-4 font-mono text-[11px] text-muted-foreground">
                  <span
                    className="inline-flex items-center gap-1"
                    title="Likes"
                  >
                    <Heart className="h-3 w-3" /> {post.like_count}
                  </span>
                  <span
                    className="inline-flex items-center gap-1"
                    title="Comments"
                  >
                    <MessageSquare className="h-3 w-3" /> {post.comment_count}
                  </span>
                  {post.status === "published" && (
                    <Link
                      href={postHref(post)}
                      className="hit-area hover:text-foreground"
                    >
                      view
                    </Link>
                  )}
                  <Link
                    href={`/admin/blog/${post.id}`}
                    className="hit-area hover:text-foreground"
                  >
                    edit
                  </Link>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {categories.status === "success" && (
        <div className="mt-14">
          <CategoriesPanel
            categories={categories.data}
            onChange={() => {
              categories.reload();
              posts.reload();
            }}
          />
        </div>
      )}
    </PageColumn>
  );
}
