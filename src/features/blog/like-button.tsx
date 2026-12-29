"use client";

import { Heart } from "lucide-react";
import type { LikeState } from "@/lib/api/types";
import { CountToggle, type ToggleState } from "@/features/blog/count-toggle";

const fromLike = (s: LikeState): ToggleState => ({ count: s.like_count, on: s.liked_by_me });

/** Heart toggle for a post or a comment. */
export function LikeButton({
  initial,
  onLike,
  onUnlike,
  size = "md",
  label = "like",
}: Readonly<{
  initial: LikeState;
  onLike: () => Promise<LikeState>;
  onUnlike: () => Promise<LikeState>;
  size?: "sm" | "md";
  label?: string;
}>) {
  return (
    <CountToggle
      initial={fromLike(initial)}
      turnOn={() => onLike().then(fromLike)}
      turnOff={() => onUnlike().then(fromLike)}
      icon={Heart}
      fillWhenOn
      label={label}
      offLabel={`Remove ${label}`}
      activeClassName="text-rose-500 hover:text-rose-400"
      size={size}
      errorText="Could not save your like"
    />
  );
}
