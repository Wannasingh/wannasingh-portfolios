"use client";

import { DescriptionList } from "@/components/ui/description-list";
import { Kbd } from "@/components/ui/kbd";
import { StatusDot } from "@/components/ui/status-dot";
import { SidebarPanel } from "@/components/layout/sidebar-panel";

/** Landing: who, what, and whether I'm available — in the sidebar. */
export function HomeSidebarPanel({ name, role }: Readonly<{ name: string; role: string }>) {
  return (
    <SidebarPanel>
      <div className="leading-snug">
        <p className="text-sidebar-foreground">{name}</p>
        <p className="text-muted-foreground">{role}</p>
        <StatusDot className="mt-1 text-muted-foreground">Available for work</StatusDot>
      </div>
      <DescriptionList
        items={[
          ["Based", "Bangkok, TH"],
          ["Focus", "Full-stack · DBA"],
          ["Now", "Rust backend, Galera"],
        ]}
      />
      <p className="font-mono text-[11px] leading-relaxed text-muted-foreground">
        Tip: press <Kbd>/</Kbd> and type <span className="text-sidebar-foreground">help</span>.
      </p>
    </SidebarPanel>
  );
}
