"use client";

// Work — one entry per project on the reading column; the sidebar holds filters
// and an index that follows the project in view.

import { useMemo, useState } from "react";
import { EmptyState } from "@/components/ui/states";
import { TagFilter } from "@/components/ui/tag-filter";
import { SidebarPanel } from "@/components/layout/sidebar-panel";
import { PageColumn, PageHeader, PageSkeleton } from "@/components/layout/page";
import { useActiveSection } from "@/hooks/use-active-section";
import { useAsync } from "@/hooks/use-async";
import { padIndex } from "@/lib/format";
import { cn } from "@/lib/utils";
import { listProjects, projectCategory } from "@/features/portfolio/api";
import { ProjectEntry } from "@/features/portfolio/project-entry";

export default function WorkPage() {
  const { status, data } = useAsync(() => listProjects().catch(() => []));
  const [category, setCategory] = useState<string | null>(null);

  const projects = useMemo(() => data ?? [], [data]);
  const categories = useMemo(
    () => Array.from(new Set(projects.map(projectCategory))).sort().map((c) => ({ value: c, label: c })),
    [projects],
  );
  const shown = category ? projects.filter((p) => projectCategory(p) === category) : projects;
  const active = useActiveSection(shown.map((p) => p.id));

  if (status === "loading") return <PageSkeleton />;

  return (
    <>
      <SidebarPanel>
        <p className="leading-relaxed text-muted-foreground">
          {projects.length} projects across databases and full-stack work. Pick a filter or jump to one.
        </p>
        <TagFilter label="Filter by area" options={categories} value={category} onChange={setCategory} />
        <ol className="space-y-1">
          {shown.map((p, i) => (
            <li key={p.id}>
              <a
                href={`#${p.id}`}
                aria-current={active === p.id ? "location" : undefined}
                className={cn(
                  "flex gap-2 truncate transition-colors hover:text-sidebar-foreground",
                  active === p.id ? "text-sidebar-foreground" : "text-muted-foreground",
                )}
              >
                <span className="font-mono text-[11px] text-muted-foreground/60">{padIndex(i + 1)}</span>
                <span className="truncate">{p.title}</span>
              </a>
            </li>
          ))}
        </ol>
      </SidebarPanel>

      <PageColumn>
        <PageHeader label="Work" title="Things I've built — products, data platforms and the systems that keep them running.">
          Each entry is the problem, what I did about it, and what changed afterwards.
        </PageHeader>
        {shown.map((project, i) => (
          <ProjectEntry key={project.id} project={project} index={i} />
        ))}
        {shown.length === 0 && <EmptyState title="No projects yet." className="rule-dashed" />}
      </PageColumn>
    </>
  );
}
