import Link from "next/link";
import { forwardRef } from "react";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export const iconButtonClass =
  "inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring data-[active=true]:text-foreground [&_svg]:h-3.5 [&_svg]:w-3.5";

/** "9+" style text for an unread counter. */
export function countLabel(count: number): string {
  return count > 9 ? "9+" : String(count);
}

/** Unread counter on the corner of an icon; nothing when the count is 0. */
export function CountBadge({ count }: Readonly<{ count: number }>) {
  if (count <= 0) return null;
  return (
    <Badge variant="count" aria-hidden>
      {countLabel(count)}
    </Badge>
  );
}

/**
 * Icon-only link with a tooltip label (also used as its accessible name). With `badge`,
 * shows an unread counter and adds it to the accessible name.
 */
export function IconLink({
  href,
  label,
  active = false,
  badge = 0,
  children,
}: Readonly<{
  href: string;
  label: string;
  active?: boolean;
  badge?: number;
  children: React.ReactNode;
}>) {
  const name = badge > 0 ? `${label} (${badge} unread)` : label;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link
          href={href}
          aria-label={name}
          aria-current={active ? "page" : undefined}
          data-active={active}
          className={cn(iconButtonClass, "relative")}
        >
          {children}
          <CountBadge count={badge} />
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
        <button
          ref={ref}
          type="button"
          aria-label={label}
          className={cn(iconButtonClass, className)}
          {...props}
        >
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
