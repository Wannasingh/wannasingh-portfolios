"use client";

import { useState, type ComponentType } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { errorMessage } from "@/lib/api/client";
import { useAuth } from "@/features/auth/auth-context";
import { cn } from "@/lib/utils";

export interface ToggleState {
  count: number;
  on: boolean;
}

/**
 * An icon + count toggle (like, repost). Updates at once, then shows the count the API
 * answered with; rolls back if it refuses. Anonymous readers are sent to sign in.
 */
export function CountToggle({
  initial,
  turnOn,
  turnOff,
  icon: Icon,
  label,
  offLabel,
  activeClassName,
  fillWhenOn = false,
  size = "md",
  errorText,
}: Readonly<{
  initial: ToggleState;
  turnOn: () => Promise<ToggleState>;
  turnOff: () => Promise<ToggleState>;
  icon: ComponentType<{ className?: string }>;
  label: string;
  offLabel: string;
  activeClassName: string;
  fillWhenOn?: boolean;
  size?: "sm" | "md";
  errorText: string;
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
    const on = !state.on;
    setState({ on, count: Math.max(0, state.count + (on ? 1 : -1)) });
    setBusy(true);
    try {
      setState(await (on ? turnOn() : turnOff()));
    } catch (error) {
      setState(previous);
      toast.error(errorMessage(error, errorText));
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={state.on}
      aria-label={state.on ? offLabel : label}
      className={cn(
        "hit-area inline-flex items-center gap-1.5 font-mono transition-colors hover:text-foreground",
        size === "sm" ? "text-[11px]" : "text-[12px]",
        state.on ? activeClassName : "text-muted-foreground",
      )}
    >
      <Icon className={cn(size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4", fillWhenOn && state.on && "fill-current")} />
      <span className="tabular-nums">{state.count}</span>
    </button>
  );
}
