"use client";

// Loading, error and empty states shared by every page that fetches data.

import { ApiError } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function LoadingState({ label = "Loading", className }: Readonly<{ label?: string; className?: string }>) {
  return (
    <div className={cn("flex min-h-[40vh] items-center justify-center font-mono text-[12px] text-muted-foreground", className)}>
      {label}
      <span className="cursor-blink">_</span>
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
