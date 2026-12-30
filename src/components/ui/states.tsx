"use client";

// Loading, error and empty states shared by every page that fetches data.

import { ApiError } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Wraps a skeleton while data loads: one polite status for screen readers (the skeleton
 * itself is hidden from them), and aria-busy so assistive tech waits for the content.
 * Always pass a skeleton shaped like the real content; never a bare "Loading…" line.
 *
 * PF-30: the skeleton fades in only after 300 ms (tailwindcss-animate `delay-300`), so a
 * load that finishes quickly goes straight to the content with no flash. It still takes its
 * space at once, so nothing below it jumps.
 */
export function LoadingState({
  label = "Loading",
  children,
  className,
  delay = true,
}: Readonly<{ label?: string; children: React.ReactNode; className?: string; delay?: boolean }>) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className={cn(delay && "animate-in fade-in-0 delay-300 duration-200 fill-mode-both", className)}
    >
      <span className="sr-only">{label}</span>
      {/* display: contents, so a grid or flex className here lays out the skeleton itself */}
      <div aria-hidden="true" className="contents">{children}</div>
    </div>
  );
}

export function ErrorState({ error, onRetry }: Readonly<{ error: unknown; onRetry?: () => void }>) {
  const unreachable = error instanceof ApiError && error.unreachable;
  const message = error instanceof Error ? error.message : "Something went wrong";
  return (
    <div className="mx-auto max-w-md rounded-sm border border-dashed border-border px-6 py-10 text-center text-[13px]">
      <p className="font-mono text-destructive">{unreachable ? "api: connection refused" : "error"}</p>
      <p className="mt-2 text-muted-foreground">
        {unreachable ? "The backend did not answer. It may not be running yet." : message}
      </p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry} className="mt-5">
          Retry
        </Button>
      )}
    </div>
  );
}

export function EmptyState({ title, hint, className }: Readonly<{ title: string; hint?: string; className?: string }>) {
  return (
    <div className={cn("py-12 text-[13px]", className)}>
      <p className="text-foreground">{title}</p>
      {hint && <p className="mt-1 text-muted-foreground">{hint}</p>}
    </div>
  );
}
