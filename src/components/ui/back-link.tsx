import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

/** "← cd ../blog" style link back to a parent page. */
export function BackLink({
  href,
  children,
  className,
}: Readonly<{ href: string; children: React.ReactNode; className?: string }>) {
  return (
    <Link
      href={href}
      className={cn(
        "hit-area mt-10 inline-flex items-center gap-1.5 font-mono text-[12px] text-muted-foreground hover:text-foreground",
        className,
      )}
    >
      <ArrowLeft className="h-3.5 w-3.5" /> {children}
    </Link>
  );
}
