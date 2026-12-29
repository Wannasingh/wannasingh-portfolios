"use client";

import { SidebarPanel } from "@/components/shell/sidebar-panel";

/** Landing: who, what, and whether I'm available — in the sidebar. */
export function HomeSidebarPanel({ name, role }: Readonly<{ name: string; role: string }>) {
  return (
    <SidebarPanel>
      <div className="space-y-6 border-t border-sidebar-border pt-6">
        <div className="leading-snug">
          <p className="text-sidebar-foreground">{name}</p>
          <p className="text-muted-foreground">{role}</p>
          <p className="mt-1 flex items-center gap-1.5 text-muted-foreground">
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-live opacity-60" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-live" />
            </span>
            Available for work
          </p>
        </div>
        <dl className="grid grid-cols-[5.5rem_1fr] gap-y-1.5 text-[12px]">
          <dt className="font-mono uppercase tracking-wider text-muted-foreground/70">Based</dt>
          <dd className="text-sidebar-foreground/90">Bangkok, TH</dd>
          <dt className="font-mono uppercase tracking-wider text-muted-foreground/70">Focus</dt>
          <dd className="text-sidebar-foreground/90">Full-stack · DBA</dd>
          <dt className="font-mono uppercase tracking-wider text-muted-foreground/70">Now</dt>
          <dd className="text-sidebar-foreground/90">Rust backend, Galera</dd>
        </dl>
        <p className="font-mono text-[11px] leading-relaxed text-muted-foreground">
          Tip: press <kbd className="rounded border border-sidebar-border px-1">/</kbd> and type{" "}
          <span className="text-sidebar-foreground">help</span>.
        </p>
      </div>
    </SidebarPanel>
  );
}
