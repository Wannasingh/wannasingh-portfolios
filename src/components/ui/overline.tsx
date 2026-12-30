import { Slot } from "@radix-ui/react-slot";
import { cn } from "@/lib/utils";

/** Small mono uppercase label used above headings, in tables and beside form fields. */
export function Overline({
  asChild,
  className,
  ...props
}: React.HTMLAttributes<HTMLElement> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : "span";
  return <Comp className={cn("font-mono text-[11px] uppercase tracking-wider text-muted-foreground", className)} {...props} />;
}
