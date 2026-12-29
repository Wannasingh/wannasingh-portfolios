import Link from "next/link";
import { forwardRef } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export const iconButtonClass =
  "inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring data-[active=true]:text-foreground [&_svg]:h-3.5 [&_svg]:w-3.5";

/** Icon-only link with a tooltip label (also used as its accessible name). */
export function IconLink({
  href,
  label,
  active = false,
  children,
}: Readonly<{ href: string; label: string; active?: boolean; children: React.ReactNode }>) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link href={href} aria-label={label} aria-current={active ? "page" : undefined} data-active={active} className={iconButtonClass}>
          {children}
        </Link>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}

/** Icon-only button with a tooltip label. */
export const IconButton = forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }
>(function IconButton({ label, className, children, ...props }, ref) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button ref={ref} type="button" aria-label={label} className={cn(iconButtonClass, className)} {...props}>
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
});

/** Thin vertical rule between groups of icons. */
export function BarDivider() {
  return <span aria-hidden className="mx-1.5 h-4 w-px bg-border" />;
}
