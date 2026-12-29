"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Heart } from "lucide-react";
import { toast } from "sonner";
import { errorMessage } from "@/lib/api/client";
import type { LikeState } from "@/lib/api/types";
import { useAuth } from "@/features/auth/auth-context";
import { cn } from "@/lib/utils";

/**
 * Heart toggle for a post or a comment. Updates at once and rolls back if the API
 * refuses; anonymous readers are sent to sign in and come back here.
 */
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
  const { status } = useAuth();
  const router = useRouter();
  const [state, setState] = useState(initial);
  const [busy, setBusy] = useState(false);

  async function toggle() {
    if (status !== "authenticated") {
      router.push(
        `/login?next=${encodeURIComponent(window.location.pathname + window.location.hash)}`,
      );
      return;
    }
    if (busy) return;
    const previous = state;
    const liked = !state.liked_by_me;
    setState({
      liked_by_me: liked,
      like_count: Math.max(0, state.like_count + (liked ? 1 : -1)),
    });
    setBusy(true);
    try {
      setState(await (liked ? onLike() : onUnlike()));
    } catch (error) {
      setState(previous);
      toast.error(errorMessage(error, "Could not save your like"));
    } finally {
      setBusy(false);
    }
  }

  const icon = size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4";
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={state.liked_by_me}
      aria-label={state.liked_by_me ? `Remove ${label}` : label}
      className={cn(
        "hit-area inline-flex items-center gap-1.5 font-mono transition-colors hover:text-foreground",
        size === "sm" ? "text-[11px]" : "text-[12px]",
        state.liked_by_me
          ? "text-rose-500 hover:text-rose-400"
          : "text-muted-foreground",
      )}
    >
      <Heart className={cn(icon, state.liked_by_me && "fill-current")} />
      <span className="tabular-nums">{state.like_count}</span>
    </button>
  );
}
