import { cn } from "@/lib/utils";

/** A keyboard key, e.g. <Kbd>/</Kbd>. */
export function Kbd({ className, ...props }: React.HTMLAttributes<HTMLElement>) {
  return (
    <kbd
      className={cn("rounded border border-border px-1 font-mono text-[11px] leading-none text-muted-foreground", className)}
      {...props}
    />
  );
}
