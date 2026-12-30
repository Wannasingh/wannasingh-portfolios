"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Eye, MessageSquare } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/api/query-keys";
import { ApiError } from "@/lib/api/client";
import { blogApi } from "@/lib/api/endpoints";
import type { PostDetail, PostLink } from "@/lib/api/types";
import { formatDate, readingTime } from "@/lib/format";
import { PageColumn } from "@/components/layout/page";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { PostPageSkeleton } from "@/features/blog/post-page-skeleton";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useAuth } from "@/features/auth/auth-context";
import { categoryColor, postHref } from "@/features/blog/category-color";
import { CommentSection } from "@/features/blog/comment-section";
import { LikeButton } from "@/features/blog/like-button";
import { PostMarkdown } from "@/features/blog/post-markdown";
import { ReadingProgress } from "@/features/blog/reading-progress";
import { ShareMenu } from "@/features/blog/share-menu";
import { MediaGallery } from "@/features/blog/post-media";
import { PostContents } from "@/features/blog/post-contents";
import { partLabel } from "@/features/blog/post-meta";
import { ReportMenu } from "@/features/blog/report-menu";
import { RepostButton } from "@/features/blog/repost-button";
import { SeriesNav } from "@/features/blog/series-nav";
import { BackLink } from "@/components/ui/back-link";

export default function PostPage({ slug }: Readonly<{ slug: string }>) {
  // Arrives with the page, read as the reader (liked_by_me, drafts for admins); cached for
  // back/forward.
  const post = useQuery({
    queryKey: queryKeys.post(slug),
    queryFn: () => blogApi.post(slug),
  });

  return (
    <PageColumn>
      <BackLink href="/blog">cd ../blog</BackLink>
      {post.isPending && !post.isError && (
        <LoadingState label="Loading post">
          <PostPageSkeleton />
        </LoadingState>
      )}
      {post.isError &&
        !post.data &&
        (post.error instanceof ApiError && post.error.status === 404 ? (
          <EmptyState
            title="No such post."
            hint="It may have been unpublished, or the link is wrong."
            className="pt-16"
          />
        ) : (
          <div className="pt-16">
            <ErrorState error={post.error} onRetry={() => void post.refetch()} />
          </div>
        ))}
      {post.data && <Article post={post.data} />}
    </PageColumn>
  );
}

function Article({ post }: Readonly<{ post: PostDetail }>) {
  const article = useRef<HTMLElement>(null);
  const queryClient = useQueryClient();
  // Every stored total the API answers goes back into the cached post, so coming back to
  // the page (back/forward, a revisit) shows the same like, repost, share and view state.
  const patch = useCallback(
    (next: Partial<PostDetail>) =>
      queryClient.setQueryData<PostDetail>(queryKeys.post(post.slug), (old) => old && { ...old, ...next }),
    [queryClient, post.slug],
  );
  const [commentCount, setCommentCount] = useState(post.comment_count);
  const onCountChange = useCallback(
    (n: number) => {
      setCommentCount(n);
      patch({ comment_count: n });
    },
    [patch],
  );
  const color = categoryColor(post.category?.parent?.id ?? post.category?.id);
  const { hasRole, user } = useAuth();
  const [views, setViews] = useState(post.view_count);
  const published = post.status === "published";

  // One read per reader per day; the API answers with the stored total.
  useEffect(() => {
    if (!published) return;
    let live = true;
    blogApi
      .view(post.slug)
      .then((v) => {
        if (!live) return;
        setViews(v.view_count);
        patch({ view_count: v.view_count });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [post.slug, published, patch]);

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
              {post.category?.parent && `${post.category.parent.name} / `}
              {post.category?.name ?? "Notes"}
            </span>
            {post.series && (
              <>
                <span>·</span>
                <span>
                  {post.series.title}
                  {post.series.position !== null &&
                    ` · ${partLabel(post.series.part_label)} ${post.series.position}`}
                </span>
              </>
            )}
            <span>·</span>
            <time dateTime={post.published_at}>
              {formatDate(post.published_at)}
            </time>
            <span>·</span>
            <span>{readingTime(post.content)} read</span>
            {published && (
              <>
                <span>·</span>
                <span className="inline-flex items-center gap-1 tabular-nums" aria-label={`${views} views`}>
                  <Eye className="h-3 w-3" aria-hidden /> {views}
                </span>
              </>
            )}
            {post.status === "draft" && (
              <Badge variant="notice">draft · only admins see this</Badge>
            )}
            {hasRole("admin") && (
              <Link
                href={`/admin/blog/${post.id}`}
                className="hit-area normal-case tracking-normal hover:text-foreground"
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
          <Link
            href={`/u/${encodeURIComponent(post.author.username)}`}
            className="group mt-8 flex w-fit items-center gap-3"
          >
            <UserAvatar src={post.author.profile_pic} name={post.author.name} />
            <div className="text-[12px] leading-tight">
              <p className="text-foreground group-hover:underline">{post.author.name}</p>
              <p className="font-mono text-[11px] text-muted-foreground">
                @{post.author.username}
                {post.updated_at && ` · updated ${formatDate(post.updated_at)}`}
              </p>
            </div>
          </Link>
        </header>

        {post.media.length > 0 && (
          <div className="mb-10">
            <MediaGallery media={post.media} />
          </div>
        )}

        {post.series && (
          <SeriesNav series={post.series} parts={post.series_parts} currentId={post.id} />
        )}
        <PostContents content={post.content} />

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
              onLike={() => blogApi.like(post.slug).then((s) => (patch(s), s))}
              onUnlike={() => blogApi.unlike(post.slug).then((s) => (patch(s), s))}
              label="like post"
            />
          ) : (
            <span className="font-mono text-[12px] text-muted-foreground">
              likes open once published
            </span>
          )}
          <a
            href="#comments"
            className="hit-area inline-flex items-center gap-1.5 font-mono text-[12px] text-muted-foreground hover:text-foreground"
          >
            <MessageSquare className="h-4 w-4" />{" "}
            <span className="tabular-nums">{commentCount}</span>
          </a>
          {published && (
            <RepostButton
              slug={post.slug}
              initial={{ repost_count: post.repost_count, reposted_by_me: post.reposted_by_me }}
              onChange={patch}
            />
          )}
        </div>
        <div className="flex items-center gap-5">
          {published && user?.id !== post.author.id && (
            <ReportMenu
              icon
              label="Report post"
              className="hit-area text-muted-foreground hover:text-foreground"
              onReport={(body) => blogApi.reportPost(post.slug, body)}
            />
          )}
          <ShareMenu
            slug={post.slug}
            title={post.title}
            path={postHref(post)}
            initialCount={post.share_count}
            onCount={(share_count) => patch({ share_count })}
          />
        </div>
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
