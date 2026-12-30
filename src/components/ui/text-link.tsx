import Link from "next/link";
import { cn } from "@/lib/utils";

type TextLinkProps = Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  href: string;
  /** "underline" draws the animated underline; "plain" only changes colour on hover. */
  variant?: "underline" | "plain";
};

/** Internal links go through next/link; external ones open in a new tab safely. */
export function TextLink({ href, variant = "underline", className, ...props }: TextLinkProps) {
  const classes = cn(variant === "underline" ? "link-underline" : "transition-colors hover:text-foreground", className);
  const external = /^https?:\/\//.test(href);
  if (external) return <a href={href} target="_blank" rel="noopener noreferrer" className={classes} {...props} />;
  if (href.startsWith("mailto:") || href.startsWith("#")) return <a href={href} className={classes} {...props} />;
  return <Link href={href} className={classes} {...props} />;
}
