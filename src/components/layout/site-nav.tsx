"use client";

import { usePathname } from "next/navigation";
import { BookOpen, Briefcase, Mail, ScrollText } from "lucide-react";
import { BarDivider, IconLink } from "@/components/layout/icon-button";
import { useActiveSection } from "@/hooks/use-active-section";

/** Sections of the one-page home, then the blog. */
export const HOME_SECTIONS = [
  { id: "work", label: "Work", icon: Briefcase },
  { id: "about", label: "About", icon: ScrollText },
  { id: "contact", label: "Contact", icon: Mail },
] as const;

const SECTION_IDS = HOME_SECTIONS.map((s) => s.id);

export function SiteNav() {
  const pathname = usePathname() ?? "/";
  const onHome = pathname === "/";
  const active = useActiveSection(onHome ? SECTION_IDS : []);

  return (
    <nav aria-label="Site" className="flex items-center gap-0.5">
      {HOME_SECTIONS.map(({ id, label, icon: Icon }) => (
        <IconLink key={id} href={`/#${id}`} label={label} active={onHome && active === id}>
          <Icon />
        </IconLink>
      ))}
      <BarDivider />
      <IconLink href="/blog" label="Blog" active={pathname.startsWith("/blog")}>
        <BookOpen />
      </IconLink>
    </nav>
  );
}
