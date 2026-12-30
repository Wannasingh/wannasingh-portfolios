"use client";

import { usePathname } from "next/navigation";

/**
 * Public pages: content, then a bar pinned to the bottom (the command bar).
 * The old /admin pages keep their own layout and get no bar; the blog editor
 * (/admin/blog) is part of the site and keeps it.
 */
export function AppShell({
  children,
  bar,
}: Readonly<{ children: React.ReactNode; bar: React.ReactNode }>) {
  const pathname = usePathname() ?? "/";
  const legacyAdmin =
    pathname.startsWith("/admin") && !pathname.startsWith("/admin/blog");
  if (legacyAdmin) return <main>{children}</main>;

  return (
    <div className="flex min-h-svh flex-col">
      <main className="flex flex-1 flex-col">{children}</main>
      {bar}
    </div>
  );
}
