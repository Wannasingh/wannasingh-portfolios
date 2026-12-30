"use client";

import { useState } from "react";
import { toast } from "sonner";
import { UserAvatar } from "@/components/ui/user-avatar";
import { blogApi } from "@/lib/api/endpoints";
import { errorMessage } from "@/lib/api/client";
import type { Comment } from "@/lib/api/types";
import { formatDate, formatRelative } from "@/lib/format";
import { CommentComposer } from "@/features/blog/comment-composer";
import { LikeButton } from "@/features/blog/like-button";
import { CommentMarkdown } from "@/features/blog/post-markdown";
import { ReportMenu } from "@/features/blog/report-menu";
import { cn } from "@/lib/utils";

type Mode = "view" | "edit" | "confirm-delete";

const action =
  "hit-area font-mono text-[11px] text-muted-foreground transition-colors hover:text-foreground";

/** One comment: author line, text, and like / reply / edit / delete. */
export function CommentItem({
  comment,
  isReply,
  postAuthorId,
  onReply,
  onChanged,
  onDeleted,
}: Readonly<{
  comment: Comment;
  isReply: boolean;
  postAuthorId: string;
  /** Open the reply box under this comment's thread. Absent for anonymous readers. */
  onReply?: () => void;
  onChanged: (comment: Comment) => void;
  onDeleted: (id: number) => void;
}>) {
  const [mode, setMode] = useState<Mode>("view");
  const [busy, setBusy] = useState(false);
  const anchor = `comment-${comment.id}`;

  if (comment.deleted || !comment.author || comment.text === null) {
    return (
      <div
        id={anchor}
        className="py-3 font-mono text-[12px] italic text-muted-foreground"
      >
        [comment deleted]
      </div>
    );
  }

  async function remove() {
    setBusy(true);
    try {
      await blogApi.deleteComment(comment.id);
      onDeleted(comment.id);
      toast.success("Comment deleted");
    } catch (error) {
      toast.error(errorMessage(error, "Could not delete the comment"));
      setMode("view");
    } finally {
      setBusy(false);
    }
  }

  const { author } = comment;
  return (
    <article
      id={anchor}
      className="flex scroll-mt-24 gap-3 py-3 target:bg-muted/40"
    >
      <UserAvatar
        src={author.profile_pic}
        name={author.name}
        className={isReply ? "h-6 w-6" : "h-8 w-8"}
      />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2 text-[12px]">
          <span className="text-foreground">{author.name}</span>
          <span className="font-mono text-[11px] text-muted-foreground">
            @{author.username}
          </span>
          {author.id === postAuthorId && (
            <span className="rounded-sm border border-border px-1 font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
              author
            </span>
          )}
          <a
            href={`#${anchor}`}
            title={formatDate(comment.created_at, true)}
            className="hit-area font-mono text-[11px] text-muted-foreground hover:text-foreground"
          >
            <time dateTime={comment.created_at}>
              {formatRelative(comment.created_at)}
            </time>
          </a>
          {comment.edited && (
            <span className="font-mono text-[11px] text-muted-foreground">
              · edited
            </span>
          )}
        </p>

        {mode === "edit" ? (
          <div className="mt-1">
            <CommentComposer
              initial={comment.text}
              submitLabel="Save"
              autoFocus
              placeholder="Edit your comment…"
              onCancel={() => setMode("view")}
              onSubmit={async (text) => {
                onChanged(await blogApi.editComment(comment.id, text));
                setMode("view");
              }}
            />
          </div>
        ) : (
          <div className="mt-1">
            <CommentMarkdown text={comment.text} />
          </div>
        )}

        {mode !== "edit" && (
          <div className="mt-2 flex flex-wrap items-center gap-4">
            <LikeButton
              size="sm"
              label="like comment"
              initial={{
                like_count: comment.like_count,
                liked_by_me: comment.liked_by_me,
              }}
              onLike={() => blogApi.likeComment(comment.id)}
              onUnlike={() => blogApi.unlikeComment(comment.id)}
            />
            {onReply && (
              <button type="button" onClick={onReply} className={action}>
                reply
              </button>
            )}
            {!comment.can_edit && (
              <ReportMenu
                label="report comment"
                className={action}
                onReport={(body) => blogApi.reportComment(comment.id, body)}
              />
            )}
            {comment.can_edit && (
              <button
                type="button"
                onClick={() => setMode("edit")}
                className={action}
              >
                edit
              </button>
            )}
            {comment.can_delete &&
              (mode === "confirm-delete" ? (
                <span className="flex items-center gap-3 font-mono text-[11px]">
                  <span className="text-muted-foreground">delete?</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={remove}
                    className="text-destructive hover:underline"
                  >
                    {busy ? "deleting…" : "yes"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode("view")}
                    className={action}
                  >
                    no
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setMode("confirm-delete")}
                  className={cn(action, "hover:text-destructive")}
                >
                  delete
                </button>
              ))}
          </div>
        )}
      </div>
    </article>
  );
}
