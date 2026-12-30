import { Skeleton } from "@/components/ui/skeleton";

/** One inbox row: avatar, name and time, one line of the last message. */
export function ConversationRowSkeleton() {
  return (
    <div className="flex items-center gap-3 py-4">
      <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
      <div className="flex-1 space-y-2">
        <div className="flex justify-between gap-4">
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className="h-3 w-12" />
        </div>
        <Skeleton className="h-3 w-3/4" />
      </div>
    </div>
  );
}

export function InboxSkeleton({ rows = 5 }: Readonly<{ rows?: number }>) {
  return (
    <div className="divide-y divide-dashed divide-border">
      {Array.from({ length: rows }, (_, i) => (
        <ConversationRowSkeleton key={i} />
      ))}
    </div>
  );
}

/** Alternating message bubbles: the thread's own loading state, under its real header. */
export function BubblesSkeleton() {
  const bubbles = ["w-2/3", "ml-auto w-1/2", "w-1/3", "ml-auto w-3/5", "w-1/2"];
  return (
    <div className="space-y-3">
      {bubbles.map((width, i) => (
        <Skeleton key={i} className={`h-9 rounded-lg ${width}`} />
      ))}
    </div>
  );
}

/** A whole thread: a header with the other person, the bubbles, the composer. */
export function ThreadSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3 border-b border-dashed border-border pb-4">
        <Skeleton className="h-9 w-9 rounded-full" />
        <div className="space-y-2">
          <Skeleton className="h-3.5 w-32" />
          <Skeleton className="h-3 w-20" />
        </div>
      </div>
      <BubblesSkeleton />
      <Skeleton className="h-20 w-full rounded-md" />
    </div>
  );
}
