"use client";

import { usePathname } from "next/navigation";
import { AuthProvider } from "@/features/auth/auth-context";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SiteSidebar, crumbFor } from "@/components/layout/site-sidebar";
import { SidebarSlotProvider } from "@/components/layout/sidebar-panel";
import { SiteTerminal } from "@/features/terminal/site-terminal";

// PF-21: public pages live in a shell — left sidebar, content, terminal at the bottom.
// /admin keeps its own layout.
export default function ClientLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname() ?? "/";
  const isAdmin = pathname.startsWith("/admin");

  return (
    <AuthProvider>
      {isAdmin ? (
        <main>{children}</main>
      ) : (
        <TooltipProvider delayDuration={200}>
          <SidebarSlotProvider>
            <SidebarProvider style={{ ["--sidebar-width" as string]: "19rem" }}>
              <SiteSidebar />
              <SidebarInset className="min-h-svh bg-background">
                {/* Mobile top bar: the sidebar becomes a sheet. */}
                <div className="flex h-12 items-center gap-2 border-b border-border px-4 text-[13px] md:hidden">
                  <SidebarTrigger className="-ml-1" />
                  <span className="text-muted-foreground">wannasingh /</span>
                  <span>{crumbFor(pathname)}</span>
                </div>
                <div className="flex flex-1 flex-col">{children}</div>
                <SiteTerminal />
              </SidebarInset>
            </SidebarProvider>
          </SidebarSlotProvider>
        </TooltipProvider>
      )}
    </AuthProvider>
  );
}
