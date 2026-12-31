"use client";

// Work on the home page: filter by area, one row per project. A row expands in place;
// /#<project-id> opens that project directly. Hovering a closed row floats its screenshot.

import { useEffect, useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { Project } from "@/app/lib/api-client";
import { resolveImageUrl } from "@/app/lib/storage-utils";
import { TABLE_GRID } from "@/components/ui/section-table";
import { TagFilter } from "@/components/ui/tag-filter";
import { useHash } from "@/hooks/use-hash";
import { formatYear } from "@/lib/format";
import { cn } from "@/lib/utils";
import { projectCategory } from "@/features/portfolio/api";
import { ProjectDetails } from "@/features/portfolio/project-details";

export function WorkTable({ projects }: Readonly<{ projects: Project[] }>) {
  const hash = useHash();
  const [openId, setOpenId] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [hovered, setHovered] = useState<Project | null>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });

  const categories = useMemo(
    () => Array.from(new Set(projects.map(projectCategory))).sort((a, b) => a.localeCompare(b)).map((c) => ({ value: c, label: c })),
    [projects],
  );
  const shown = category ? projects.filter((p) => projectCategory(p) === category) : projects;

  // A project link (/#<id>) opens and scrolls to that row.
  useEffect(() => {
    if (!hash || !projects.some((p) => p.id === hash)) return;
    setCategory(null);
    setOpenId(hash);
    requestAnimationFrame(() => document.getElementById(hash)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, [hash, projects]);

  const preview = hovered && hovered.id !== openId && hovered.image_path ? resolveImageUrl(hovered.image_path) : "";

  return (
    <div onMouseMove={(e) => setPos({ x: e.clientX, y: e.clientY })} onMouseLeave={() => setHovered(null)}>
      {categories.length > 1 && (
        <div className="mb-5">
          <TagFilter label="Filter by area" options={categories} value={category} onChange={setCategory} />
        </div>
      )}

      {shown.map((project) => {
        const open = openId === project.id;
        return (
          <div key={project.id} id={project.id} className={cn("scroll-mt-8", open && "border-b border-border")}>
            <button
              type="button"
              onClick={() => setOpenId(open ? null : project.id)}
              onMouseEnter={() => setHovered(project)}
              aria-expanded={open}
              aria-controls={`${project.id}-details`}
              className={cn(
                TABLE_GRID,
                "group w-full py-[3px] text-left text-[13px] text-muted-foreground transition-colors hover:text-foreground",
                open && "text-foreground",
              )}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <ChevronRight className={cn("h-3 w-3 shrink-0 transition-transform", open && "rotate-90")} />
                <span className="truncate">{project.title}</span>
              </span>
              <span className="truncate">{projectCategory(project)}</span>
              <span className="text-right tabular-nums">{formatYear(project.created_at)}</span>
            </button>
            {open && (
              <div id={`${project.id}-details`} className="pl-[18px]">
                <ProjectDetails project={project} />
              </div>
            )}
          </div>
        );
      })}

      {preview && (
        <div
          className="pointer-events-none fixed z-50 hidden w-64 overflow-hidden rounded-md border border-border bg-card shadow-2xl md:block"
          style={{ left: pos.x + 24, top: pos.y - 80 }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- remote project screenshots through the media proxy */}
          <img src={preview} alt="" className="aspect-video w-full object-cover" />
        </div>
      )}
    </div>
  );
}
