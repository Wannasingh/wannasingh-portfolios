import { cn } from "@/lib/utils";

/** A small live indicator, optionally pulsing, followed by its label. */
export function StatusDot({
  children,
  pulse = true,
  className,
}: Readonly<{ children?: React.ReactNode; pulse?: boolean; className?: string }>) {
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <span className="relative flex h-1.5 w-1.5">
        {pulse && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-live opacity-60 motion-reduce:hidden" />}
        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-live" />
      </span>
      {children}
    </span>
  );
}
