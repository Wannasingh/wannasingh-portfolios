"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AccountMenu } from "@/components/auth/account-menu";
import { cn } from "@/lib/utils";

const NAV_LINKS = [
  { name: "Work", href: "/portfolio" },
  { name: "Blog", href: "/blog" },
  { name: "About", href: "/about" },
  { name: "Contact", href: "/hire-me" },
] as const;

/** PF-15 redesign: one quiet line on top of the reading column. */
export default function Header() {
  const pathname = usePathname() ?? "/";

  return (
    <header className="sticky top-0 z-40 border-b border-transparent bg-background/80 backdrop-blur-md supports-[backdrop-filter]:bg-background/60">
      <div className="mx-auto flex h-14 max-w-2xl items-center justify-between px-6 text-[13px]">
        <Link href="/" className="group flex items-center gap-1.5 font-medium text-foreground">
          <span className="font-mono text-muted-foreground transition-colors group-hover:text-foreground">
            ~/
          </span>
          wannasingh
          <span className="cursor-blink font-mono text-muted-foreground">_</span>
        </Link>

        <nav className="flex items-center gap-4 sm:gap-5">
          {NAV_LINKS.map((link) => {
            const active = pathname.startsWith(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                className={cn(
                  "transition-colors",
                  active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                  link.href === "/about" && "hidden sm:inline",
                )}
              >
                {link.name}
              </Link>
            );
          })}
          <AccountMenu />
        </nav>
      </div>
    </header>
  );
}
