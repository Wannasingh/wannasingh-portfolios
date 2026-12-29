"use client";

import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, MessageSquare } from "lucide-react";
import { useAsync } from "@/hooks/use-async";
import { ApiError } from "@/lib/api/client";
import { blogApi } from "@/lib/api/endpoints";
import type { PostDetail, PostLink } from "@/lib/api/types";
import { formatDate, readingTime } from "@/lib/format";
import { resolveImageUrl } from "@/app/lib/storage-utils";
import { PageColumn } from "@/components/layout/page";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useAuth } from "@/features/auth/auth-context";
import { categoryColor, postHref } from "@/features/blog/category-color";
import { CommentSection } from "@/features/blog/comment-section";
import { LikeButton } from "@/features/blog/like-button";
import { PostMarkdown } from "@/features/blog/post-markdown";
import { ReadingProgress } from "@/features/blog/reading-progress";
import { ShareMenu } from "@/features/blog/share-menu";

export default function PostPage({ slug }: Readonly<{ slug: string }>) {
  const { status } = useAuth();
  // Reload when the session settles, so liked_by_me (and drafts for admins) are right.
  const post = useAsync(
    () => blogApi.post(slug),
    [slug, status === "loading" ? "loading" : status],
  );

  return (
    <PageColumn>
      <Link
        href="/blog"
        className="mt-10 inline-flex items-center gap-1.5 font-mono text-[12px] text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> cd ../blog
      </Link>
      {post.status === "loading" && <LoadingState label="cat post.md" />}
      {post.status === "error" &&
        (post.error instanceof ApiError && post.error.status === 404 ? (
          <EmptyState
            title="No such post."
            hint="It may have been unpublished, or the link is wrong."
            className="pt-16"
          />
        ) : (
          <div className="pt-16">
            <ErrorState error={post.error} onRetry={post.reload} />
          </div>
        ))}
      {post.status === "success" && <Article post={post.data} />}
    </PageColumn>
  );
}

function Article({ post }: Readonly<{ post: PostDetail }>) {
  const article = useRef<HTMLElement>(null);
  const [commentCount, setCommentCount] = useState(post.comment_count);
  const onCountChange = useCallback((n: number) => setCommentCount(n), []);
  const color = categoryColor(post.category?.id);
  const { hasRole } = useAuth();

  return (
    <>
      <ReadingProgress target={article} />
      <article ref={article}>
        <header className="pb-10 pt-12 sm:pt-16">
          <p className="mb-5 flex flex-wrap items-center gap-3 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden
                className="h-2 w-2 rounded-full"
                style={{ background: color }}
              />
              {post.category?.name ?? "Notes"}
            </span>
            <span>·</span>
            <time dateTime={post.published_at}>
              {formatDate(post.published_at)}
            </time>
            <span>·</span>
            <span>{readingTime(post.content)} read</span>
            {post.status === "draft" && (
              <Badge variant="notice">draft · only admins see this</Badge>
            )}
            {hasRole("admin") && (
              <Link
                href={`/admin/blog/${post.id}`}
                className="normal-case tracking-normal hover:text-foreground"
              >
                edit ↗
              </Link>
            )}
          </p>
          <h1 className="text-[24px] font-normal leading-[1.3] tracking-[-0.01em] text-foreground sm:text-[30px]">
            {post.title}
          </h1>
          {post.description && (
            <p className="mt-4 text-[15px] leading-relaxed text-muted-foreground">
              {post.description}
            </p>
          )}
          <div className="mt-8 flex items-center gap-3">
            <UserAvatar src={post.author.profile_pic} name={post.author.name} />
            <div className="text-[12px] leading-tight">
              <p className="text-foreground">{post.author.name}</p>
              <p className="font-mono text-[11px] text-muted-foreground">
                @{post.author.username}
                {post.updated_at && ` · updated ${formatDate(post.updated_at)}`}
              </p>
            </div>
          </div>
        </header>

        {post.image && (
          // eslint-disable-next-line @next/next/no-img-element -- cover images come from any allowed host
          <img
            src={resolveImageUrl(post.image)}
            alt=""
            className="mb-10 aspect-[16/9] w-full rounded-sm border border-border object-cover"
          />
        )}

        <PostMarkdown content={post.content} />
      </article>

      <div className="sticky bottom-14 z-10 my-12 flex items-center justify-between border-y border-dashed border-border bg-background/90 py-3 backdrop-blur">
        <div className="flex items-center gap-6">
          {post.status === "published" ? (
            <LikeButton
              initial={{
                like_count: post.like_count,
                liked_by_me: post.liked_by_me,
              }}
              onLike={() => blogApi.like(post.slug)}
              onUnlike={() => blogApi.unlike(post.slug)}
              label="like post"
            />
          ) : (
            <span className="font-mono text-[12px] text-muted-foreground">
              likes open once published
            </span>
          )}
          <a
            href="#comments"
            className="inline-flex items-center gap-1.5 font-mono text-[12px] text-muted-foreground hover:text-foreground"
          >
            <MessageSquare className="h-4 w-4" />{" "}
            <span className="tabular-nums">{commentCount}</span>
          </a>
        </div>
        <ShareMenu title={post.title} path={postHref(post)} />
      </div>

      <Neighbours previous={post.previous} next={post.next} />

      {post.status === "published" && (
        <CommentSection
          postSlug={post.slug}
          postAuthorId={post.author.id}
          onCountChange={onCountChange}
        />
      )}
    </>
  );
}

function Neighbours({
  previous,
  next,
}: Readonly<{ previous: PostLink | null; next: PostLink | null }>) {
  if (!previous && !next) return null;
  return (
    <nav aria-label="More posts" className="mb-12 grid gap-4 sm:grid-cols-2">
      {previous ? (
        <Link
          href={postHref(previous)}
          className="group rounded-sm border border-dashed border-border p-4 hover:border-foreground/40"
        >
          <span className="flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
            <ArrowLeft className="h-3 w-3" /> older
          </span>
          <span className="mt-1 block text-foreground group-hover:underline">
            {previous.title}
          </span>
        </Link>
      ) : (
        <span aria-hidden />
      )}
      {next && (
        <Link
          href={postHref(next)}
          className="group rounded-sm border border-dashed border-border p-4 text-right hover:border-foreground/40"
        >
          <span className="flex items-center justify-end gap-1.5 font-mono text-[11px] text-muted-foreground">
            newer <ArrowRight className="h-3 w-3" />
          </span>
          <span className="mt-1 block text-foreground group-hover:underline">
            {next.title}
          </span>
        </Link>
      )}
    </nav>
  );
}
