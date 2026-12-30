import { describe, expect, it } from "vitest";
import type { Message } from "@/lib/api/types";
import {
  hasIncomingAfter,
  isSendKey,
  lastSeenId,
  mergeMessages,
} from "./thread";

const msg = (id: number, sender: string, text = `m${id}`): Message => ({
  id,
  text,
  sender,
  created_at: "2026-12-30T00:00:00.000Z",
});

describe("mergeMessages", () => {
  it("puts pages oldest first and drops duplicates", () => {
    const current = [msg(3, "a"), msg(4, "b")];
    const newestFirst = [msg(6, "a"), msg(5, "b"), msg(4, "b")];
    expect(mergeMessages(current, newestFirst).map((m) => m.id)).toEqual([
      3, 4, 5, 6,
    ]);
  });

  it("adds older pages in front", () => {
    expect(
      mergeMessages([msg(10, "a")], [msg(9, "a"), msg(8, "b")]).map(
        (m) => m.id,
      ),
    ).toEqual([8, 9, 10]);
  });

  it("keeps the newer copy of a message", () => {
    expect(
      mergeMessages([msg(1, "a", "old")], [msg(1, "a", "new")])[0].text,
    ).toBe("new");
  });
});

describe("lastSeenId", () => {
  const thread = [msg(1, "me"), msg(2, "you"), msg(3, "me"), msg(4, "me")];

  it("marks my newest message the other person has read", () => {
    expect(lastSeenId(thread, "me", 3)).toBe(3);
    expect(lastSeenId(thread, "me", 99)).toBe(4);
  });

  it("shows nothing when they have read none of mine", () => {
    expect(lastSeenId(thread, "me", 0)).toBeNull();
    expect(lastSeenId([msg(2, "you")], "me", 5)).toBeNull();
  });
});

describe("hasIncomingAfter", () => {
  it("only counts the other person's messages after the mark", () => {
    const thread = [msg(1, "you"), msg(2, "me")];
    expect(hasIncomingAfter(thread, "me", 0)).toBe(true);
    expect(hasIncomingAfter(thread, "me", 1)).toBe(false);
    expect(hasIncomingAfter([msg(5, "me")], "me", 0)).toBe(false);
  });
});

describe("isSendKey", () => {
  it("sends on Enter, not on Shift+Enter or while composing (Thai, Japanese IMEs)", () => {
    expect(isSendKey({ key: "Enter", shiftKey: false })).toBe(true);
    expect(isSendKey({ key: "Enter", shiftKey: true })).toBe(false);
    expect(
      isSendKey({ key: "Enter", shiftKey: false, isComposing: true }),
    ).toBe(false);
    expect(isSendKey({ key: "a", shiftKey: false })).toBe(false);
  });
});
