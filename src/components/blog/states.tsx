"use client";

import { Loader2, ServerCrash, User } from "lucide-react";
import { ApiError } from "@/lib/api/client";
import { resolveImageUrl } from "@/app/lib/storage-utils";
import { cn } from "@/lib/utils";

export function LoadingState({ label = "Loading" }: Readonly<{ label?: string }>) {
  return (
    <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 font-mono text-xs uppercase tracking-wider text-muted-foreground">
      <Loader2 className="h-6 w-6 animate-spin text-primary" />
      {label}…
    </div>
  );
}

export function ErrorState({ error, onRetry }: Readonly<{ error: unknown; onRetry?: () => void }>) {
  const unreachable = error instanceof ApiError && error.unreachable;
  const message = error instanceof Error ? error.message : "Something went wrong";
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 border border-dashed border-border px-6 py-10 text-center font-mono">
      <ServerCrash className="h-6 w-6 text-destructive" />
      <p className="text-sm font-bold uppercase tracking-wider">
        {unreachable ? "API offline" : "Could not load"}
      </p>
      <p className="text-xs text-muted-foreground">
        {unreachable ? "The backend did not answer. It may not be running yet." : message}
      </p>
      {onRetry && (
        <button
          onClick={onRetry}
          className="mt-2 border border-primary px-4 py-1.5 text-[10px] font-bold uppercase tracking-wider text-primary hover:bg-primary hover:text-primary-foreground"
        >
          Retry
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, hint }: Readonly<{ title: string; hint?: string }>) {
  return (
    <div className="border border-dashed border-border px-6 py-12 text-center font-mono">
      <p className="text-sm font-bold uppercase tracking-wider">{title}</p>
      {hint && <p className="mt-2 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function Skeleton({ className }: Readonly<{ className?: string }>) {
  return <div className={cn("animate-pulse bg-muted", className)} />;
}

export function Avatar({
  src,
  name,
  className,
}: Readonly<{ src: string | null | undefined; name: string; className?: string }>) {
  const url = src ? resolveImageUrl(src) : null;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-muted",
        className ?? "h-8 w-8",
      )}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- user uploads come from the media proxy
        <img src={url} alt={name} className="h-full w-full object-cover" />
      ) : (
        <User className="h-1/2 w-1/2 text-muted-foreground" aria-label={name} />
      )}
    </span>
  );
}

export function formatDate(iso: string, withTime = false): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
  });
}

export function CategoryTag({ name }: Readonly<{ name: string }>) {
  return (
    <span className="inline-block border border-primary/40 bg-primary/5 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-primary">
      {name}
    </span>
  );
}
