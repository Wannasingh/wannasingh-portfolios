"use client";

// PF-21: pages put their own context (intro, details of the selected item) into the left sidebar,
// like a reading panel. <SidebarPanel> renders its children into the slot inside <SiteSidebar>.

import { createContext, useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";

const SlotContext = createContext<{ slot: HTMLElement | null; setSlot: (el: HTMLElement | null) => void } | null>(null);

export function SidebarSlotProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return <SlotContext.Provider value={{ slot, setSlot }}>{children}</SlotContext.Provider>;
}

/** The element inside the sidebar that panels render into. */
export function SidebarSlot({ className }: Readonly<{ className?: string }>) {
  const ctx = useContext(SlotContext);
  return <div ref={(el) => ctx?.setSlot(el)} className={className} />;
}

/** Renders children in the sidebar slot while the page is mounted, below a hairline. */
export function SidebarPanel({ children }: Readonly<{ children: React.ReactNode }>) {
  const ctx = useContext(SlotContext);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted || !ctx?.slot) return null;
  return createPortal(<div className="space-y-6 border-t border-sidebar-border pt-6">{children}</div>, ctx.slot);
}
