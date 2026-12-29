"use client";

// PF-21: left sidebar for the whole public site (shadcn Sidebar).
// Top: wordmark + breadcrumb. Then navigation, then the page's own panel (SidebarSlot),
// and at the bottom: theme swatches, account and the clock.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpen, FolderGit2, Home, Mail, PanelLeft, TerminalSquare, UserRound } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { SidebarSlot } from "@/components/shell/sidebar-panel";
import { ThemeSwitcher } from "@/components/shell/theme-switcher";
import { AccountMenu } from "@/components/auth/account-menu";
import { LiveClock } from "@/components/live-clock";

export const NAV_ITEMS = [
  { name: "Home", href: "/", icon: Home },
  { name: "Work", href: "/portfolio", icon: FolderGit2 },
  { name: "Blog", href: "/blog", icon: BookOpen },
  { name: "About", href: "/about", icon: UserRound },
  { name: "Contact", href: "/hire-me", icon: Mail },
] as const;

export function crumbFor(pathname: string): string {
  if (pathname === "/") return "home";
  const first = pathname.split("/").filter(Boolean)[0] ?? "";
  const named = NAV_ITEMS.find((i) => i.href === `/${first}`);
  return (named?.name ?? first).toLowerCase();
}

export function SiteSidebar() {
  const pathname = usePathname() ?? "/";
  const { setOpenMobile, toggleSidebar, state } = useSidebar();
  const collapsed = state === "collapsed";
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  return (
    <Sidebar collapsible="icon" className="border-r border-sidebar-border">
      <SidebarHeader className="flex-row items-center justify-between px-6 pb-2 pt-6 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-2">
        <Link
          href="/"
          onClick={() => setOpenMobile(false)}
          className="group truncate text-[13px] text-sidebar-foreground group-data-[collapsible=icon]:hidden"
        >
          <span className="text-muted-foreground transition-colors group-hover:text-sidebar-foreground">wannasingh</span>
          <span className="text-muted-foreground"> / </span>
          <span className="text-sidebar-foreground">{crumbFor(pathname)}</span>
          <span className="cursor-blink font-mono text-muted-foreground">_</span>
        </Link>
        <button
          onClick={toggleSidebar}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={`${collapsed ? "Expand" : "Collapse"} (⌘B)`}
          className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground md:flex"
        >
          <PanelLeft className="h-3.5 w-3.5" />
        </button>
      </SidebarHeader>

      <SidebarContent className="px-3 group-data-[collapsible=icon]:px-0">
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAV_ITEMS.map((item) => (
                <SidebarMenuItem key={item.href}>
                  <SidebarMenuButton
                    asChild
                    tooltip={item.name}
                    isActive={isActive(item.href)}
                    className="h-8 text-[13px] text-muted-foreground data-[active=true]:bg-transparent data-[active=true]:font-normal data-[active=true]:text-sidebar-foreground"
                  >
                    <Link href={item.href} onClick={() => setOpenMobile(false)}>
                      <item.icon className="h-3.5 w-3.5" />
                      <span>{item.name}</span>
                      {isActive(item.href) && <span className="ml-auto font-mono text-[10px]">●</span>}
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {/* Page-specific panel (intro, selected item details). */}
        <SidebarSlot className="px-3 pb-6 pt-4 text-[13px] group-data-[collapsible=icon]:hidden" />
      </SidebarContent>

      <SidebarFooter className="gap-4 border-t border-sidebar-border px-6 py-4 text-[12px] text-muted-foreground group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-2">
        <div className="flex items-center justify-between group-data-[collapsible=icon]:justify-center">
          <div className="group-data-[collapsible=icon]:hidden">
            <ThemeSwitcher />
          </div>
          <AccountMenu onNavigate={() => setOpenMobile(false)} />
        </div>
        <div className="flex items-center justify-between font-mono text-[11px] group-data-[collapsible=icon]:hidden">
          <LiveClock />
          <span className="flex items-center gap-1">
            <TerminalSquare className="h-3 w-3" />
            <kbd className="rounded border border-sidebar-border px-1">/</kbd>
          </span>
        </div>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
