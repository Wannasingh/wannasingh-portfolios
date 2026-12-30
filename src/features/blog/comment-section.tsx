"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/api/query-keys";
import { blogApi } from "@/lib/api/endpoints";
import type { Comment } from "@/lib/api/types";
import { plural } from "@/lib/format";
import { Overline } from "@/components/ui/overline";
import { TextLink } from "@/components/ui/text-link";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { CommentListSkeleton } from "@/features/blog/comment-list-skeleton";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useAuth } from "@/features/auth/auth-context";
import { CommentComposer } from "@/features/blog/comment-composer";
import { CommentItem } from "@/features/blog/comment-item";
import {
  buildThreads,
  liveCount,
  type CommentOrder,
} from "@/features/blog/comment-threads";
import { cn } from "@/lib/utils";

/** Comments for a post: composer, sort, threads with one level of replies. */
export function CommentSection({
  postSlug,
  postAuthorId,
  onCountChange,
}: Readonly<{
  postSlug: string;
  postAuthorId: string;
  onCountChange: (count: number) => void;
}>) {
  const { status, user } = useAuth();
  // Arrives with the post (server prefetch, in parallel), read as the reader.
  const query = useQuery({
    queryKey: queryKeys.comments(postSlug),
    queryFn: () => blogApi.comments(postSlug),
  });
  const loaded = {
    status: query.data ? "success" : query.isError ? "error" : "loading",
    data: query.data,
    error: query.error,
    reload: () => void query.refetch(),
  } as const;
  const [comments, setComments] = useState<Comment[]>(query.data ?? []);
  const [order, setOrder] = useState<CommentOrder>("oldest");
  const [replyTo, setReplyTo] = useState<number | null>(null);

  useEffect(() => {
    if (query.data) setComments(query.data);
  }, [query.data]);

  useEffect(
    () => onCountChange(liveCount(comments)),
    [comments, onCountChange],
  );

  // A shared #comment-123 link scrolls once the thread is on screen.
  useEffect(() => {
    if (
      loaded.status !== "success" ||
      !window.location.hash.startsWith("#comment-")
    )
      return;
    document
      .getElementById(window.location.hash.slice(1))
      ?.scrollIntoView({ block: "center" });
  }, [loaded.status]);

  const threads = useMemo(
    () => buildThreads(comments, order),
    [comments, order],
  );
  const signedIn = status === "authenticated";
  const next = encodeURIComponent(`/blog/${postSlug}#comments`);

  // The server is the source of truth: after every change the whole list (and so the
  // count) is read back from the database. The local update only bridges that round trip.
  const { refetch } = query;
  const resync = useCallback(() => {
    void refetch();
  }, [refetch]);

  const applyLocal = (comment: Comment) =>
    setComments((list) =>
      list.some((c) => c.id === comment.id)
        ? list.map((c) => (c.id === comment.id ? comment : c))
        : [...list, comment],
    );

  // Mirrors the API: a deleted comment with live replies stays as a placeholder.
  const removeOnly = (id: number) =>
    setComments((list) => {
      const marked = list.map((c) =>
        c.id === id
          ? {
              ...c,
              deleted: true,
              text: null,
              author: null,
              can_edit: false,
              can_delete: false,
            }
          : c,
      );
      const liveParents = new Set(
        marked.filter((c) => !c.deleted).map((c) => c.parent_id),
      );
      return marked.filter((c) => !c.deleted || liveParents.has(c.id));
    });

  const upsert = (comment: Comment) => {
    applyLocal(comment);
    resync();
  };
  const removeLocal = (id: number) => {
    removeOnly(id);
    resync();
  };

  const count = liveCount(comments);

  return (
    <section
      id="comments"
      className="scroll-mt-16 border-t border-dashed border-border pt-10"
    >
      <div className="mb-6 flex items-baseline justify-between">
        <Overline>{plural(count, "comment")}</Overline>
        {count > 1 && (
          <div className="flex gap-3 font-mono text-[11px]">
            {(["oldest", "newest"] as const).map((o) => (
              <button
                key={o}
                type="button"
                onClick={() => setOrder(o)}
                aria-pressed={order === o}
                className={cn(
                  "hit-area transition-colors hover:text-foreground",
                  order === o ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {o}
              </button>
            ))}
          </div>
        )}
      </div>

      {signedIn && user ? (
        <div className="mb-8 flex gap-3">
          <UserAvatar src={user.profile_pic} name={user.name} />
          <div className="flex-1">
            <CommentComposer
              placeholder="Join the conversation…"
              onSubmit={async (text) =>
                upsert(await blogApi.addComment(postSlug, { text }))
              }
            />
          </div>
        </div>
      ) : (
        status !== "loading" && (
          <p className="mb-8 rounded-sm border border-dashed border-border px-4 py-3 text-[12px] text-muted-foreground">
            <TextLink href={`/login?next=${next}`} className="hit-area text-foreground">
              Sign in
            </TextLink>{" "}
            or{" "}
            <TextLink href={`/signup?next=${next}`} className="hit-area text-foreground">
              create an account
            </TextLink>{" "}
            to comment, reply and like.
          </p>
        )
      )}

      {loaded.status === "loading" && (
        <LoadingState label="Loading comments">
          <CommentListSkeleton />
        </LoadingState>
      )}
      {loaded.status === "error" && (
        <ErrorState error={loaded.error} onRetry={loaded.reload} />
      )}
      {loaded.status === "success" && threads.length === 0 && (
        <EmptyState
          title="No comments yet."
          hint={signedIn ? "Be the first to say something." : undefined}
          className="py-4"
        />
      )}

      <ol className="space-y-2">
        {threads.map(({ comment, replies }) => (
          <li
            key={comment.id}
            className="border-b border-dashed border-border/60 pb-2 last:border-0"
          >
            <CommentItem
              comment={comment}
              isReply={false}
              postAuthorId={postAuthorId}
              onReply={signedIn ? () => setReplyTo(comment.id) : undefined}
              onChanged={upsert}
              onDeleted={removeLocal}
            />
            {(replies.length > 0 || replyTo === comment.id) && (
              <ol className="ml-4 border-l border-border pl-4 sm:ml-11">
                {replies.map((reply) => (
                  <li key={reply.id}>
                    <CommentItem
                      comment={reply}
                      isReply
                      postAuthorId={postAuthorId}
                      onReply={
                        signedIn ? () => setReplyTo(comment.id) : undefined
                      }
                      onChanged={upsert}
                      onDeleted={removeLocal}
                    />
                  </li>
                ))}
                {replyTo === comment.id && (
                  <li className="py-3">
                    <CommentComposer
                      autoFocus
                      submitLabel="Reply"
                      placeholder={`Reply to ${comment.author?.name ?? "this thread"}…`}
                      onCancel={() => setReplyTo(null)}
                      onSubmit={async (text) => {
                        upsert(
                          await blogApi.addComment(postSlug, {
                            text,
                            parent_id: comment.id,
                          }),
                        );
                        setReplyTo(null);
                      }}
                    />
                  </li>
                )}
              </ol>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
