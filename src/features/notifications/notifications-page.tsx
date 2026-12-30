"use client";

// PF-14: /notifications — activity on your posts and comments, newest first, endless list.
// Opening the page marks what it shows as read (up to the newest id loaded), so a
// notification that arrives meanwhile stays unread.

import { PrefetchLink } from "@/components/ui/prefetch-link";
import { useEffect, useRef, useState } from "react";
import { Bell, CheckCheck } from "lucide-react";
import { PageColumn, PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { StatusDot } from "@/components/ui/status-dot";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useQueryClient } from "@tanstack/react-query";
import { useCursorQuery, type CursorPages } from "@/hooks/use-cursor-query";
import { queryKeys } from "@/lib/api/query-keys";
import { useInfiniteScroll } from "@/hooks/use-infinite-scroll";
import { notificationApi } from "@/lib/api/endpoints";
import type { Notification } from "@/lib/api/types";
import { formatRelative } from "@/lib/format";
import { useUnread } from "@/features/notifications/unread-context";
import {
  notificationHref,
  notificationVerb,
} from "@/features/notifications/notification-text";
import {
  NotificationRowSkeleton,
  NotificationsSkeleton,
} from "@/features/notifications/notifications-skeleton";

export default function NotificationsPage() {
  const list = useCursorQuery(queryKeys.notifications, (cursor, signal) =>
    notificationApi.list(cursor, signal),
  );
  const queryClient = useQueryClient();
  const { notifications: unread, refresh } = useUnread();
  const [marking, setMarking] = useState(false);
  const markedUpTo = useRef(0);
  const sentinel = useInfiniteScroll<HTMLDivElement>(
    list.loadMore,
    list.status === "idle",
  );

  // Mark read once per newest id seen; the rows keep their "new" dot until the next visit.
  const newest = list.items[0]?.id ?? 0;
  useEffect(() => {
    if (newest === 0 || newest <= markedUpTo.current) return;
    if (!list.items.some((n) => !n.read)) return;
    markedUpTo.current = newest;
    notificationApi
      .markRead(newest)
      .then(refresh)
      .catch(() => undefined);
  }, [newest, list.items, refresh]);

  const markAll = async () => {
    setMarking(true);
    try {
      await notificationApi.markRead();
      queryClient.setQueryData<CursorPages<Notification>>(queryKeys.notifications, (data) =>
        data && {
          ...data,
          pages: data.pages.map((p) => ({ ...p, items: p.items.map((n) => ({ ...n, read: true })) })),
        },
      );
      refresh();
    } finally {
      setMarking(false);
    }
  };

  return (
    <PageColumn>
      <PageHeader
        label="~/notifications"
        title="Notifications"
        subtitle="Comments, replies, likes and reposts on your posts and comments."
      />
      <div className="mb-2 flex items-center justify-between border-b border-dashed border-border pb-3">
        <h2 className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
          <Bell className="h-3.5 w-3.5" aria-hidden /> Latest
        </h2>
        <Button
          variant="ghost"
          size="sm"
          onClick={markAll}
          disabled={
            marking || (unread === 0 && list.items.every((n) => n.read))
          }
          className="h-7 gap-1.5 px-2 font-mono text-[11px]"
        >
          {marking ? (
            <Spinner className="h-3.5 w-3.5" />
          ) : (
            <CheckCheck className="h-3.5 w-3.5" aria-hidden />
          )}
          Mark all read
        </Button>
      </div>

      {list.status === "loading" && (
        <LoadingState label="Loading notifications">
          <NotificationsSkeleton />
        </LoadingState>
      )}
      {list.status === "error" && list.items.length === 0 && (
        <div className="pt-10">
          <ErrorState
            error={new Error("Could not load notifications")}
            onRetry={list.reload}
          />
        </div>
      )}
      {list.status !== "loading" &&
        list.status !== "error" &&
        list.items.length === 0 && (
          <EmptyState
            title="Nothing yet."
            hint="When someone comments on, likes or reposts your posts, it shows up here."
          />
        )}

      {list.items.length > 0 && (
        <ul
          className="divide-y divide-dashed divide-border"
          aria-busy={list.status === "loading-more"}
        >
          {list.items.map((n) => (
            <li key={n.id}>
              <NotificationRow notification={n} />
            </li>
          ))}
          {list.status === "loading-more" && (
            <li aria-hidden>
              <NotificationRowSkeleton />
            </li>
          )}
        </ul>
      )}
      {list.status === "error" && list.items.length > 0 && (
        <div className="py-6 text-center">
          <Button variant="outline" size="sm" onClick={list.loadMore}>
            Retry
          </Button>
        </div>
      )}
      <div ref={sentinel} aria-hidden />
    </PageColumn>
  );
}

function NotificationRow({
  notification: n,
}: Readonly<{ notification: Notification }>) {
  const href = notificationHref(n);
  const body = (
    <div className="flex items-start gap-3 py-4">
      <UserAvatar
        src={n.actor?.profile_pic}
        name={n.actor?.name ?? "?"}
        className="h-8 w-8 shrink-0"
      />
      <div className="min-w-0 flex-1">
        <p className="leading-relaxed text-muted-foreground">
          <span className="text-foreground">{n.actor?.name ?? "Someone"}</span>{" "}
          {notificationVerb(n.kind)}{" "}
          {n.post ? (
            <span className="text-foreground">{n.post.title}</span>
          ) : (
            "a post that is gone"
          )}
        </p>
        {n.comment_excerpt && (
          <p className="mt-1 line-clamp-2 border-l-2 border-border pl-2 text-muted-foreground">
            {n.comment_excerpt}
          </p>
        )}
        <p className="mt-1 font-mono text-[11px] text-muted-foreground">
          {formatRelative(n.created_at)}
        </p>
      </div>
      {!n.read && (
        <StatusDot pulse={false} className="mt-1.5">
          <span className="sr-only">New</span>
        </StatusDot>
      )}
    </div>
  );
  return href ? (
    <PrefetchLink
      href={href}
      className="block rounded-sm transition-colors hover:bg-muted/40"
    >
      {body}
    </PrefetchLink>
  ) : (
    body
  );
}
