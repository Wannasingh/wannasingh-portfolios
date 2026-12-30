"use client";

// PF-14: /messages — your conversations, most recent first, endless list. A conversation
// appears here once it has a message; start one from someone's profile (/u/<username>).

import { PrefetchLink } from "@/components/ui/prefetch-link";
import { MessageCircle } from "lucide-react";
import { PageColumn, PageHeader } from "@/components/layout/page";
import { CountBadge } from "@/components/layout/icon-button";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useCursorQuery } from "@/hooks/use-cursor-query";
import { queryKeys } from "@/lib/api/query-keys";
import { useInfiniteScroll } from "@/hooks/use-infinite-scroll";
import { messageApi } from "@/lib/api/endpoints";
import type { ConversationSummary } from "@/lib/api/types";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  ConversationRowSkeleton,
  InboxSkeleton,
} from "@/features/messages/messages-skeleton";

export default function InboxPage() {
  // Arrives with the page (server prefetch); refreshed in the background, and every 30 s.
  const list = useCursorQuery(
    queryKeys.conversations,
    (cursor, signal) => messageApi.conversations(cursor, signal),
    { refetchInterval: 30_000 },
  );
  const sentinel = useInfiniteScroll<HTMLDivElement>(
    list.loadMore,
    list.status === "idle",
  );

  return (
    <PageColumn>
      <PageHeader
        label="~/messages"
        title="Messages"
        subtitle="Private conversations with other readers."
      />
      <h2 className="mb-2 flex items-center gap-2 border-b border-dashed border-border pb-3 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
        <MessageCircle className="h-3.5 w-3.5" aria-hidden /> Conversations
      </h2>

      {list.status === "loading" && (
        <LoadingState label="Loading conversations">
          <InboxSkeleton />
        </LoadingState>
      )}
      {list.status === "error" && list.items.length === 0 && (
        <div className="pt-10">
          <ErrorState
            error={new Error("Could not load your conversations")}
            onRetry={list.reload}
          />
        </div>
      )}
      {list.status !== "loading" &&
        list.status !== "error" &&
        list.items.length === 0 && (
          <EmptyState
            title="No conversations yet."
            hint="Open someone's profile from a comment and choose Message to start one."
          />
        )}

      {list.items.length > 0 && (
        <ul
          className="divide-y divide-dashed divide-border"
          aria-busy={list.status === "loading-more"}
        >
          {list.items.map((c) => (
            <li key={c.id}>
              <ConversationRow conversation={c} />
            </li>
          ))}
          {list.status === "loading-more" && (
            <li aria-hidden>
              <ConversationRowSkeleton />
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

function ConversationRow({
  conversation: c,
}: Readonly<{ conversation: ConversationSummary }>) {
  const unread = c.unread > 0;
  return (
    <PrefetchLink
      href={`/messages/${c.id}`}
      className="flex items-center gap-3 rounded-sm py-4 transition-colors hover:bg-muted/40"
    >
      <span className="relative shrink-0">
        <UserAvatar
          src={c.other.profile_pic}
          name={c.other.name}
          className="h-9 w-9"
        />
        <CountBadge count={c.unread} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-4">
          <span
            className={cn(
              "truncate",
              unread ? "text-foreground" : "text-foreground/90",
            )}
          >
            {c.other.name}
            <span className="ml-2 font-mono text-[11px] text-muted-foreground">
              @{c.other.username}
            </span>
          </span>
          <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
            {formatRelative(c.last_message_at)}
          </span>
        </span>
        <span
          className={cn(
            "mt-0.5 block truncate",
            unread ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {c.last_from_me && (
            <span className="text-muted-foreground">You: </span>
          )}
          {c.last_message}
        </span>
        {unread && <span className="sr-only">{c.unread} unread</span>}
      </span>
    </PrefetchLink>
  );
}
