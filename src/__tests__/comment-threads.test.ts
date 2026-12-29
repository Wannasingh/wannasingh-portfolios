import { describe, it, expect } from "vitest";
import { buildThreads, liveCount } from "@/features/blog/comment-threads";
import { formatRelative, plural } from "@/lib/format";
import type { Comment } from "@/lib/api/types";

function comment(
  id: number,
  parent: number | null,
  minute: number,
  deleted = false,
): Comment {
  return {
    id,
    parent_id: parent,
    text: deleted ? null : `c${id}`,
    author: deleted
      ? null
      : { id: "u", name: "U", username: "u", profile_pic: null },
    created_at: `2026-12-29T10:${String(minute).padStart(2, "0")}:00.000Z`,
    edited: false,
    deleted,
    like_count: 0,
    liked_by_me: false,
    can_edit: false,
    can_delete: false,
  };
}

describe("buildThreads", () => {
  const list = [
    comment(1, null, 0),
    comment(3, 1, 5),
    comment(2, null, 2),
    comment(4, 1, 3),
    comment(9, 77, 9),
  ];

  it("groups replies under their root, oldest first", () => {
    const threads = buildThreads(list);
    expect(threads.map((t) => t.comment.id)).toEqual([1, 2, 9]);
    expect(threads[0].replies.map((r) => r.id)).toEqual([4, 3]);
  });

  it("orders threads newest first on request, replies stay chronological", () => {
    const threads = buildThreads(list, "newest");
    expect(threads.map((t) => t.comment.id)).toEqual([9, 2, 1]);
    expect(threads[2].replies.map((r) => r.id)).toEqual([4, 3]);
  });

  it("counts only live comments", () => {
    expect(liveCount([comment(1, null, 0, true), comment(2, 1, 1)])).toBe(1);
  });
});

describe("formatRelative / plural", () => {
  const now = new Date("2026-12-29T12:00:00Z");
  it("describes recent times", () => {
    expect(formatRelative("2026-12-29T11:59:30Z", now)).toBe("just now");
    expect(formatRelative("2026-12-29T09:00:00Z", now)).toBe("3 hours ago");
    expect(formatRelative("2026-12-28T12:00:00Z", now)).toBe("yesterday");
    expect(formatRelative("nope", now)).toBe("");
  });
  it("pluralises", () => {
    expect(plural(1, "comment")).toBe("1 comment");
    expect(plural(0, "comment")).toBe("0 comments");
  });
});
