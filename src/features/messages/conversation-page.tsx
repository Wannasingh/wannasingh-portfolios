"use client";

// PF-14: /messages/<id> — one conversation, oldest at the top, newest at the bottom.
// Polls for new messages every 10 s while the tab is visible; reading marks the thread read.
// PF-30: the header and newest page come with the page (server prefetch, in parallel), sends
// show at once (optimistic) and the thread stays cached for back/forward.
// Message text is plain text: rendered as text with line breaks, never as HTML or Markdown.

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Check, MoreHorizontal, SendHorizontal } from "lucide-react";
import { toast } from "sonner";
import { PageColumn } from "@/components/layout/page";
import { BackLink } from "@/components/ui/back-link";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { Textarea } from "@/components/ui/textarea";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useAuth } from "@/features/auth/auth-context";
import { useUnread } from "@/features/notifications/unread-context";
import {
  BubblesSkeleton,
  ThreadSkeleton,
} from "@/features/messages/messages-skeleton";
import {
  hasIncomingAfter,
  isSendKey,
  lastSeenId,
  mergeMessages,
} from "@/features/messages/thread";
import { ApiError, errorMessage } from "@/lib/api/client";
import { messageApi } from "@/lib/api/endpoints";
import type { Conversation, Feed, Message } from "@/lib/api/types";
import { queryKeys } from "@/lib/api/query-keys";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";

export const THREAD_POLL_MS = 10_000;
export const MESSAGE_MAX = 2000;

export default function ConversationPage({ id }: Readonly<{ id: number }>) {
  // Arrives with the page (server prefetch); polled for blocks and read receipts.
  const conversation = useQuery({
    queryKey: queryKeys.conversation(id),
    queryFn: ({ signal }) => messageApi.conversation(id, signal),
    refetchInterval: THREAD_POLL_MS,
  });
  return (
    <PageColumn className="max-w-2xl">
      <BackLink href="/messages">cd ../messages</BackLink>
      <div className="pt-10">
        {conversation.isPending && !conversation.isError && (
          <LoadingState label="Loading conversation">
            <ThreadSkeleton />
          </LoadingState>
        )}
        {conversation.isError &&
          !conversation.data &&
          (conversation.error instanceof ApiError &&
          conversation.error.status === 404 ? (
            <EmptyState
              title="No such conversation."
              hint="It may have been removed, or the link is wrong."
            />
          ) : (
            <ErrorState
              error={conversation.error}
              onRetry={() => void conversation.refetch()}
            />
          ))}
        {conversation.data && <Thread conversation={conversation.data} />}
      </div>
    </PageColumn>
  );
}

/** A message on its way: shown at once, replaced by the stored one when the API answers. */
interface Pending {
  key: number;
  text: string;
  failed: boolean;
}

function Thread({ conversation }: Readonly<{ conversation: Conversation }>) {
  const { user } = useAuth();
  const me = user?.username ?? "";
  const { refresh: refreshUnread } = useUnread();
  const queryClient = useQueryClient();
  const id = conversation.id;
  // The newest page: from the server prefetch, then polled every 10 s while visible.
  const latest = useQuery({
    queryKey: queryKeys.thread(id),
    queryFn: ({ signal }) => messageApi.messages(id, undefined, signal),
    refetchInterval: THREAD_POLL_MS,
  });
  const [older, setOlder] = useState<Message[]>([]);
  const [olderCursor, setOlderCursor] = useState<string | null | undefined>(undefined);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [pending, setPending] = useState<Pending[]>([]);
  const readUpTo = useRef(0);
  const bottom = useRef<HTMLDivElement | null>(null);
  const stickToBottom = useRef(true);

  const messages = useMemo(
    () => mergeMessages(older, latest.data?.items ?? []),
    [older, latest.data],
  );
  const cursor = olderCursor === undefined ? (latest.data?.next_cursor ?? null) : olderCursor;

  // Reading marks the thread read (once per newest incoming id), then the badges refresh.
  useEffect(() => {
    const newest = messages[messages.length - 1]?.id ?? 0;
    if (!hasIncomingAfter(messages, me, readUpTo.current)) return;
    readUpTo.current = newest;
    messageApi
      .markRead(id)
      .then(() => {
        refreshUnread();
        void queryClient.invalidateQueries({ queryKey: queryKeys.conversations });
      })
      .catch(() => undefined);
  }, [messages, me, id, refreshUnread, queryClient]);

  // New messages at the bottom scroll into view; loading older ones keeps the position.
  const newestId = messages[messages.length - 1]?.id ?? 0;
  useEffect(() => {
    if (stickToBottom.current) bottom.current?.scrollIntoView({ block: "end" });
  }, [newestId, pending.length]);

  const loadOlder = async () => {
    if (!cursor) return;
    setLoadingOlder(true);
    stickToBottom.current = false;
    try {
      const page = await messageApi.messages(id, cursor);
      setOlder((current) => mergeMessages(current, page.items));
      setOlderCursor(page.next_cursor);
    } catch (err) {
      toast.error(errorMessage(err, "Could not load older messages"));
    } finally {
      setLoadingOlder(false);
    }
  };

  /** Optimistic send: the bubble appears now; on failure it stays, marked, with a retry. */
  const send = async (text: string, retryKey?: number): Promise<string | null> => {
    const key = retryKey ?? Date.now();
    stickToBottom.current = true;
    setPending((list) =>
      retryKey
        ? list.map((p) => (p.key === key ? { ...p, failed: false } : p))
        : [...list, { key, text, failed: false }],
    );
    try {
      const { id: messageId } = await messageApi.send(id, text);
      const stored: Message = { id: messageId, text, sender: me, created_at: new Date().toISOString() };
      queryClient.setQueryData<Feed<Message>>(queryKeys.thread(id), (page) =>
        page ? { ...page, items: [stored, ...page.items.filter((m) => m.id !== messageId)] } : page,
      );
      setPending((list) => list.filter((p) => p.key !== key));
      void queryClient.invalidateQueries({ queryKey: queryKeys.thread(id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.conversations });
      return null;
    } catch (err) {
      const message =
        err instanceof ApiError && err.fields.text
          ? err.fields.text
          : errorMessage(err, "Could not send the message");
      setPending((list) => list.map((p) => (p.key === key ? { ...p, failed: true } : p)));
      return message;
    }
  };

  const setConversation = (next: Conversation) =>
    queryClient.setQueryData(queryKeys.conversation(id), next);

  const seen = lastSeenId(messages, me, conversation.other_last_read_id);
  const { other } = conversation;

  return (
    <section aria-label={`Conversation with ${other.name}`}>
      <header className="flex items-center gap-3 border-b border-dashed border-border pb-4">
        <UserAvatar
          src={other.profile_pic}
          name={other.name}
          className="h-9 w-9"
        />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[15px] text-foreground">{other.name}</h1>
          <Link
            href={`/u/${encodeURIComponent(other.username)}`}
            className="font-mono text-[11px] text-muted-foreground hover:text-foreground"
          >
            @{other.username}
          </Link>
        </div>
        <BlockMenu conversation={conversation} onChange={setConversation} />
      </header>

      {latest.isPending && !latest.isError && (
        <LoadingState label="Loading messages" className="block py-6">
          <BubblesSkeleton />
        </LoadingState>
      )}
      {latest.isError && !latest.data && (
        <div className="py-10">
          <ErrorState
            error={new Error("Could not load messages")}
            onRetry={() => void latest.refetch()}
          />
        </div>
      )}

      {latest.data && (
        <>
          {cursor && (
            <div className="pt-4 text-center">
              <Button
                variant="ghost"
                size="sm"
                onClick={loadOlder}
                disabled={loadingOlder}
                className="gap-1.5 font-mono text-[11px]"
              >
                {loadingOlder && <Spinner className="h-3.5 w-3.5" />}
                Load older messages
              </Button>
            </div>
          )}
          {messages.length === 0 && pending.length === 0 ? (
            <EmptyState
              title="No messages yet."
              hint={`Say hello to ${other.name}.`}
            />
          ) : (
            <ol
              className="space-y-2 py-6"
              aria-live="polite"
              aria-relevant="additions"
            >
              {messages.map((m) => (
                <MessageBubble
                  key={m.id}
                  message={m}
                  mine={m.sender === me}
                  seen={m.id === seen}
                />
              ))}
              {pending.map((p) => (
                <PendingBubble
                  key={`pending-${p.key}`}
                  pending={p}
                  onRetry={() => void send(p.text, p.key)}
                  onDiscard={() => setPending((list) => list.filter((x) => x.key !== p.key))}
                />
              ))}
            </ol>
          )}
          <div ref={bottom} />
          <Composer conversation={conversation} onSend={send} />
        </>
      )}
    </section>
  );
}

function PendingBubble({
  pending,
  onRetry,
  onDiscard,
}: Readonly<{ pending: Pending; onRetry: () => void; onDiscard: () => void }>) {
  return (
    <li className="flex flex-col items-end">
      <p
        className={cn(
          "max-w-[85%] whitespace-pre-wrap break-words rounded-lg bg-primary px-3 py-2 leading-relaxed text-primary-foreground",
          pending.failed ? "opacity-60 ring-1 ring-destructive" : "opacity-70",
        )}
      >
        {pending.text}
      </p>
      <span className="mt-0.5 flex items-center gap-2 font-mono text-[10px] text-muted-foreground">
        {pending.failed ? (
          <>
            <span className="text-destructive">Not sent</span>
            <button type="button" onClick={onRetry} className="hit-area underline-offset-2 hover:underline">
              Retry
            </button>
            <button type="button" onClick={onDiscard} className="hit-area underline-offset-2 hover:underline">
              Discard
            </button>
          </>
        ) : (
          "Sending…"
        )}
      </span>
    </li>
  );
}

function MessageBubble({
  message: m,
  mine,
  seen,
}: Readonly<{ message: Message; mine: boolean; seen: boolean }>) {
  return (
    <li className={cn("flex flex-col", mine ? "items-end" : "items-start")}>
      <p
        className={cn(
          "max-w-[85%] whitespace-pre-wrap break-words rounded-lg px-3 py-2 leading-relaxed",
          mine
            ? "bg-primary text-primary-foreground"
            : "bg-muted text-foreground",
        )}
      >
        {m.text}
      </p>
      <span className="mt-0.5 flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
        <time dateTime={m.created_at}>{formatRelative(m.created_at)}</time>
        {seen && (
          <>
            · <Check className="h-3 w-3" aria-hidden /> Seen
          </>
        )}
      </span>
    </li>
  );
}

function Composer({
  conversation,
  onSend,
}: Readonly<{
  conversation: Conversation;
  /** Resolves to an error message, or null once the message is stored. */
  onSend: (text: string) => Promise<string | null>;
}>) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (conversation.blocked_by_me || conversation.blocked_me) {
    return (
      <p className="rounded-md border border-dashed border-border px-4 py-3 text-muted-foreground">
        {conversation.blocked_by_me
          ? `You blocked @${conversation.other.username}. Unblock them to send messages.`
          : "You can't reply to this conversation."}
      </p>
    );
  }

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setError(null);
    setText("");
    setError(await onSend(body));
  };

  return (
    <form
      method="post"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
      className="sticky bottom-16 space-y-2 bg-background pt-2"
    >
      <label htmlFor="message-text" className="sr-only">
        Message to {conversation.other.name}
      </label>
      <Textarea
        id="message-text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (isSendKey(e.nativeEvent)) {
            e.preventDefault();
            void send();
          }
        }}
        maxLength={MESSAGE_MAX}
        rows={3}
        placeholder={`Message @${conversation.other.username}…`}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "message-error" : "message-hint"}
        className="resize-none text-[13px]"
      />
      <div className="flex items-center justify-between gap-3">
        {error ? (
          <p
            id="message-error"
            role="alert"
            className="text-[12px] text-destructive"
          >
            {error}
          </p>
        ) : (
          <p
            id="message-hint"
            className="font-mono text-[11px] text-muted-foreground"
          >
            Enter to send · Shift+Enter for a new line · {text.length}/
            {MESSAGE_MAX}
          </p>
        )}
        <Button
          type="submit"
          size="sm"
          disabled={!text.trim()}
          className="gap-1.5"
        >
          <SendHorizontal className="h-3.5 w-3.5" aria-hidden />
          Send
        </Button>
      </div>
    </form>
  );
}

function BlockMenu({
  conversation,
  onChange,
}: Readonly<{
  conversation: Conversation;
  onChange: (c: Conversation) => void;
}>) {
  const [busy, setBusy] = useState(false);
  const blocked = conversation.blocked_by_me;
  const toggle = async () => {
    setBusy(true);
    try {
      const res = await messageApi.setBlocked(conversation.id, !blocked);
      onChange({ ...conversation, blocked_by_me: res.blocked });
      toast.success(
        res.blocked
          ? `Blocked @${conversation.other.username}`
          : `Unblocked @${conversation.other.username}`,
      );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          aria-label="Conversation options"
          disabled={busy}
        >
          {busy ? (
            <Spinner className="h-4 w-4" />
          ) : (
            <MoreHorizontal className="h-4 w-4" />
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          onSelect={() => void toggle()}
          className="gap-2 text-[13px]"
        >
          <Ban className="h-3.5 w-3.5" aria-hidden />
          {blocked
            ? `Unblock @${conversation.other.username}`
            : `Block @${conversation.other.username}`}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
