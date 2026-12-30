import type { Comment } from "@/lib/api/types";

export interface CommentThread {
  comment: Comment;
  /** Oldest first, so a conversation reads top to bottom. */
  replies: Comment[];
}

export type CommentOrder = "oldest" | "newest";

/**
 * Groups the API's flat list into top-level threads. Replies whose parent is missing
 * (should not happen) become their own threads rather than vanishing.
 */
export function buildThreads(
  comments: Comment[],
  order: CommentOrder = "oldest",
): CommentThread[] {
  const roots = new Map<number, CommentThread>();
  for (const comment of comments) {
    if (comment.parent_id === null)
      roots.set(comment.id, { comment, replies: [] });
  }
  const orphans: CommentThread[] = [];
  for (const comment of comments) {
    if (comment.parent_id === null) continue;
    const root = roots.get(comment.parent_id);
    if (root) root.replies.push(comment);
    else orphans.push({ comment, replies: [] });
  }
  const byTime = (a: CommentThread, b: CommentThread) =>
    a.comment.created_at.localeCompare(b.comment.created_at) ||
    a.comment.id - b.comment.id;
  for (const thread of roots.values())
    thread.replies.sort(
      (a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id,
    );
  const threads = [...roots.values(), ...orphans].sort(byTime);
  return order === "newest" ? threads.reverse() : threads;
}

/** Live comments, the number readers expect next to "comments". */
export function liveCount(comments: Comment[]): number {
  return comments.filter((c) => !c.deleted).length;
}
