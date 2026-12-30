// PF-14: pure helpers for a message thread (unit-tested in thread.test.ts).

import type { Message } from "@/lib/api/types";

/**
 * Merges pages into one list, oldest first, without duplicates. The API answers newest
 * first; polling and "load older" both feed through here.
 */
export function mergeMessages(
  current: Message[],
  incoming: Message[],
): Message[] {
  const byId = new Map<number, Message>();
  for (const m of current) byId.set(m.id, m);
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

/** The id of my newest message the other person has read, for the "Seen" mark. */
export function lastSeenId(
  messages: Message[],
  me: string,
  otherLastReadId: number,
): number | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m.sender === me && m.id <= otherLastReadId) return m.id;
  }
  return null;
}

/** True when the list has messages from the other person newer than `since`. */
export function hasIncomingAfter(
  messages: Message[],
  me: string,
  since: number,
): boolean {
  return messages.some((m) => m.sender !== me && m.id > since);
}

/** Enter sends; Shift+Enter (and IME composition) inserts a line break. */
export function isSendKey(event: {
  key: string;
  shiftKey: boolean;
  isComposing?: boolean;
}): boolean {
  return event.key === "Enter" && !event.shiftKey && !event.isComposing;
}
