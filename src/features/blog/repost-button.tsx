"use client";

import { Repeat2 } from "lucide-react";
import { blogApi } from "@/lib/api/endpoints";
import type { RepostState } from "@/lib/api/types";
import { CountToggle, type ToggleState } from "@/features/blog/count-toggle";

const fromRepost = (s: RepostState): ToggleState => ({
  count: s.repost_count,
  on: s.reposted_by_me,
});

/** Repost a post to your profile (/u/<username>); the count is the database's. */
export function RepostButton({
  slug,
  initial,
  onChange,
}: Readonly<{ slug: string; initial: RepostState; onChange?: (state: RepostState) => void }>) {
  const stored = (state: RepostState) => {
    onChange?.(state);
    return fromRepost(state);
  };
  return (
    <CountToggle
      initial={fromRepost(initial)}
      turnOn={() => blogApi.repost(slug).then(stored)}
      turnOff={() => blogApi.unrepost(slug).then(stored)}
      icon={Repeat2}
      label="repost"
      offLabel="Undo repost"
      activeClassName="text-emerald-500 hover:text-emerald-400"
      errorText="Could not save your repost"
    />
  );
}
