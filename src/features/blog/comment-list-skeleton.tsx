// Shape of CommentItem rows while the comment list loads (PF-27).

import { Skeleton } from "@/components/ui/skeleton";

export function CommentListSkeleton({ count = 3 }: Readonly<{ count?: number }>) {
  return (
    <ol className="space-y-2">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="flex gap-3 border-b border-dashed border-border/60 py-3 last:border-0">
          <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-2.5 w-12" />
            </div>
            <Skeleton className="mt-2.5 h-3.5 w-full" />
            {i % 2 === 0 && <Skeleton className="mt-2 h-3.5 w-3/5" />}
            <div className="mt-3 flex gap-4">
              <Skeleton className="h-2.5 w-8" />
              <Skeleton className="h-2.5 w-10" />
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}
