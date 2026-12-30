import { Skeleton } from "@/components/ui/skeleton";

/** One notification row: avatar, a line of text, a short time. */
export function NotificationRowSkeleton() {
  return (
    <div className="flex items-start gap-3 py-4">
      <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
      <div className="flex-1 space-y-2 pt-0.5">
        <Skeleton className="h-3.5 w-4/5" />
        <Skeleton className="h-3 w-20" />
      </div>
    </div>
  );
}

export function NotificationsSkeleton({
  rows = 6,
}: Readonly<{ rows?: number }>) {
  return (
    <div className="divide-y divide-dashed divide-border">
      {Array.from({ length: rows }, (_, i) => (
        <NotificationRowSkeleton key={i} />
      ))}
    </div>
  );
}
