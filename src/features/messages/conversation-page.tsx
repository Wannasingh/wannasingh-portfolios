"use client";

// PF-14: /messages/<id> — one conversation, oldest at the top, newest at the bottom.
// Polls for new messages every 10 s while the tab is visible; reading marks the thread read.
// Message text is plain text: rendered as text with line breaks, never as HTML or Markdown.

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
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
import { useAsync } from "@/hooks/use-async";
import { ApiError, errorMessage } from "@/lib/api/client";
import { messageApi } from "@/lib/api/endpoints";
import type { Conversation, Message } from "@/lib/api/types";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";

export const THREAD_POLL_MS = 10_000;
export const MESSAGE_MAX = 2000;

export default function ConversationPage({ id }: Readonly<{ id: number }>) {
  const conversation = useAsync(() => messageApi.conversation(id), [id]);
  return (
    <PageColumn className="max-w-2xl">
      <BackLink href="/messages">cd ../messages</BackLink>
      <div className="pt-10">
        {conversation.status === "loading" && (
          <LoadingState label="Loading conversation">
            <ThreadSkeleton />
          </LoadingState>
        )}
        {conversation.status === "error" &&
          (conversation.error instanceof ApiError &&
          conversation.error.status === 404 ? (
            <EmptyState
              title="No such conversation."
              hint="It may have been removed, or the link is wrong."
            />
          ) : (
            <ErrorState
              error={conversation.error}
              onRetry={conversation.reload}
            />
          ))}
        {conversation.status === "success" && (
          <Thread initial={conversation.data} />
        )}
      </div>
    </PageColumn>
  );
}

function Thread({ initial }: Readonly<{ initial: Conversation }>) {
  const { user } = useAuth();
  const me = user?.username ?? "";
  const { refresh: refreshUnread } = useUnread();
  const [conversation, setConversation] = useState(initial);
  const [messages, setMessages] = useState<Message[]>([]);
  const [olderCursor, setOlderCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [loadingOlder, setLoadingOlder] = useState(false);
  const readUpTo = useRef(0);
  const bottom = useRef<HTMLDivElement | null>(null);
  const stickToBottom = useRef(true);
  const id = initial.id;

  const markRead = useCallback(
    (list: Message[]) => {
      const newest = list[list.length - 1]?.id ?? 0;
      if (!hasIncomingAfter(list, me, readUpTo.current)) return;
      readUpTo.current = newest;
      messageApi
        .markRead(id)
        .then(refreshUnread)
        .catch(() => undefined);
    },
    [id, me, refreshUnread],
  );

  // First page, then poll for new messages and read receipts.
  const poll = useCallback(async () => {
    const [page, fresh] = await Promise.all([
      messageApi.messages(id),
      messageApi.conversation(id),
    ]);
    setConversation(fresh);
    setMessages((current) => {
      const merged = mergeMessages(current, page.items);
      markRead(merged);
      return merged;
    });
    return page;
  }, [id, markRead]);

  useEffect(() => {
    let active = true;
    poll()
      .then((page) => {
        if (!active) return;
        setOlderCursor(page.next_cursor);
        setStatus("ready");
      })
      .catch(() => active && setStatus("error"));
    const timer = setInterval(() => {
      if (document.visibilityState === "visible")
        void poll().catch(() => undefined);
    }, THREAD_POLL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [poll]);

  // New messages at the bottom scroll into view; loading older ones keeps the position.
  const newestId = messages[messages.length - 1]?.id ?? 0;
  useEffect(() => {
    if (stickToBottom.current) bottom.current?.scrollIntoView({ block: "end" });
  }, [newestId]);

  const loadOlder = async () => {
    if (!olderCursor) return;
    setLoadingOlder(true);
    stickToBottom.current = false;
    try {
      const page = await messageApi.messages(id, olderCursor);
      setMessages((current) => mergeMessages(current, page.items));
      setOlderCursor(page.next_cursor);
    } catch (err) {
      toast.error(errorMessage(err, "Could not load older messages"));
    } finally {
      setLoadingOlder(false);
    }
  };

  const onSent = async () => {
    stickToBottom.current = true;
    await poll().catch(() => undefined);
  };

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

      {status === "loading" && (
        <LoadingState label="Loading messages" className="block py-6">
          <BubblesSkeleton />
        </LoadingState>
      )}
      {status === "error" && (
        <div className="py-10">
          <ErrorState
            error={new Error("Could not load messages")}
            onRetry={() => void onSent()}
          />
        </div>
      )}

      {status === "ready" && (
        <>
          {olderCursor && (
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
          {messages.length === 0 ? (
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
            </ol>
          )}
          <div ref={bottom} />
          <Composer conversation={conversation} onSent={onSent} />
        </>
      )}
    </section>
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
  onSent,
}: Readonly<{ conversation: Conversation; onSent: () => Promise<void> }>) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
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
    if (!body || sending) return;
    setSending(true);
    setError(null);
    try {
      await messageApi.send(conversation.id, body);
      setText("");
      await onSent();
    } catch (err) {
      const message =
        err instanceof ApiError && err.fields.text
          ? err.fields.text
          : errorMessage(err, "Could not send the message");
      setError(message);
    } finally {
      setSending(false);
    }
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
          disabled={sending || !text.trim()}
          className="gap-1.5"
        >
          {sending ? (
            <Spinner className="h-3.5 w-3.5" />
          ) : (
            <SendHorizontal className="h-3.5 w-3.5" aria-hidden />
          )}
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
