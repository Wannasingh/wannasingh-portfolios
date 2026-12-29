"use client";

import { usePathname } from "next/navigation";

/**
 * Public pages: content, then a bar pinned to the bottom (the command bar).
 * /admin keeps its own layout and gets no bar.
 */
export function AppShell({ children, bar }: Readonly<{ children: React.ReactNode; bar: React.ReactNode }>) {
  const pathname = usePathname() ?? "/";
  if (pathname.startsWith("/admin")) return <main>{children}</main>;

  return (
    <div className="flex min-h-svh flex-col">
      <main className="flex flex-1 flex-col">{children}</main>
      {bar}
    </div>
  );
}
