import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-primary text-primary-foreground shadow hover:bg-primary/80",
        secondary:
          "border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80",
        destructive:
          "border-transparent bg-destructive text-destructive-foreground shadow hover:bg-destructive/80",
        outline: "text-foreground",
        // Site tags: category labels, filters and tech chips.
        tag: "rounded-sm border-border px-1.5 font-mono text-[10px] font-normal uppercase tracking-wider text-muted-foreground focus:ring-0 focus:ring-offset-0",
        chip: "rounded-sm border-border px-1.5 font-mono text-[11px] font-normal text-muted-foreground focus:ring-0 focus:ring-offset-0",
        notice: "rounded-sm border-dashed border-highlight/60 px-2 font-mono text-[10px] font-normal uppercase tracking-wider text-highlight",
        // Unread counter on an icon (command bar, account menu): sits on the icon's corner.
        count: "pointer-events-none absolute -right-1 -top-1 h-4 min-w-4 justify-center rounded-full border-transparent bg-primary px-1 text-[9px] font-bold leading-none text-primary-foreground shadow-none focus:ring-0 focus:ring-offset-0",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  )
}

export { Badge, badgeVariants }
