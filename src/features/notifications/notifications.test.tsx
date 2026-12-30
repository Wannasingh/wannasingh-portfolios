import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { Notification, NotificationKind } from "@/lib/api/types";
import { notificationHref, notificationVerb } from "./notification-text";

const auth = vi.hoisted(() => ({
  status: "authenticated" as "authenticated" | "anonymous",
}));
const unread = vi.hoisted(() => ({ notifications: 0, messages: 0 }));

vi.mock("@/features/auth/auth-context", () => ({
  useAuth: () => ({ status: auth.status }),
}));
vi.mock("@/features/notifications/unread-context", () => ({
  useUnread: () => ({ ...unread, refresh: () => undefined }),
}));

const { InboxLinks } = await import("./inbox-links");

const note = (
  kind: NotificationKind,
  extra: Partial<Notification> = {},
): Notification => ({
  id: 1,
  kind,
  created_at: "2026-12-30T00:00:00.000Z",
  read: false,
  actor: { username: "bob", name: "Bob", profile_pic: null },
  post: { slug: "galera-tips-1a2b3c4d", title: "Galera tips" },
  comment_id: null,
  comment_excerpt: null,
  ...extra,
});

describe("notification text", () => {
  it("has a sentence for every kind", () => {
    const kinds: NotificationKind[] = [
      "comment",
      "reply",
      "like_post",
      "like_comment",
      "repost",
      "report",
    ];
    for (const kind of kinds) expect(notificationVerb(kind)).toMatch(/\w/);
    expect(notificationVerb("reply")).toBe("replied to your comment on");
  });

  it("links to the post, its comments, or the report queue", () => {
    expect(notificationHref(note("like_post"))).toBe(
      "/blog/galera-tips-1a2b3c4d",
    );
    expect(notificationHref(note("comment", { comment_id: 7 }))).toBe(
      "/blog/galera-tips-1a2b3c4d#comments",
    );
    expect(notificationHref(note("report", { comment_id: 7 }))).toBe(
      "/admin/blog/reports",
    );
    expect(notificationHref(note("repost", { post: null }))).toBeNull();
  });

  it("encodes the slug", () => {
    expect(
      notificationHref(note("repost", { post: { slug: "a b/c", title: "x" } })),
    ).toBe("/blog/a%20b%2Fc");
  });
});

describe("InboxLinks", () => {
  const renderLinks = () =>
    render(
      <TooltipProvider>
        <InboxLinks />
      </TooltipProvider>,
    );

  it("shows both icons with their unread counts for a signed-in reader", () => {
    auth.status = "authenticated";
    unread.notifications = 12;
    unread.messages = 2;
    renderLinks();
    expect(
      screen.getByRole("link", { name: "Messages (2 unread)" }),
    ).toHaveAttribute("href", "/messages");
    expect(
      screen.getByRole("link", { name: "Notifications (12 unread)" }),
    ).toHaveAttribute("href", "/notifications");
    expect(screen.getByText("9+")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
  });

  it("shows no counter at zero", () => {
    unread.notifications = 0;
    unread.messages = 0;
    renderLinks();
    expect(screen.getByRole("link", { name: "Messages" })).toBeInTheDocument();
    expect(screen.queryByText("0")).not.toBeInTheDocument();
  });

  it("shows nothing when signed out", () => {
    auth.status = "anonymous";
    const { container } = renderLinks();
    expect(container).toBeEmptyDOMElement();
  });
});
