// PF-14: what each notification says and where it leads. Kept apart from the page so it can
// be unit-tested.

import type { Notification } from "@/lib/api/types";

/** The sentence after the actor's name, e.g. "replied to your comment on". */
export function notificationVerb(kind: Notification["kind"]): string {
  switch (kind) {
    case "comment":
      return "commented on";
    case "reply":
      return "replied to your comment on";
    case "like_post":
      return "liked";
    case "like_comment":
      return "liked your comment on";
    case "repost":
      return "reposted";
    case "report":
      return "reported something on";
  }
}

/** Where the notification leads: the report queue, a post's comments, or the post. */
export function notificationHref(n: Notification): string | null {
  if (n.kind === "report") return "/admin/blog/reports";
  if (!n.post) return null;
  const post = `/blog/${encodeURIComponent(n.post.slug)}`;
  return n.comment_id !== null ? `${post}#comments` : post;
}
