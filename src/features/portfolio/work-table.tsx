"use client";

import Link from "next/link";
import { useState } from "react";
import type { Project } from "@/app/lib/api-client";
import { resolveImageUrl } from "@/app/lib/storage-utils";
import { SectionRow } from "@/components/ui/section-table";
import { formatYear } from "@/lib/format";
import { projectCategory, projectHref } from "@/features/portfolio/api";

type WorkTableProject = Pick<Project, "id" | "title" | "category" | "image_path" | "created_at">;

/** Project rows; hovering a row floats its screenshot next to the cursor (desktop only). */
export function WorkTable({ projects }: Readonly<{ projects: WorkTableProject[] }>) {
  const [hovered, setHovered] = useState<WorkTableProject | null>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const preview = hovered?.image_path ? resolveImageUrl(hovered.image_path) : "";

  return (
    <div
      className="relative"
      onMouseMove={(e) => setPos({ x: e.clientX, y: e.clientY })}
      onMouseLeave={() => setHovered(null)}
    >
      {projects.map((project) => (
        <Link
          key={project.id}
          href={projectHref(project)}
          onMouseEnter={() => setHovered(project)}
          className="block transition-colors hover:[&_span]:text-foreground"
        >
          <SectionRow cells={[project.title, projectCategory(project), formatYear(project.created_at)]} />
        </Link>
      ))}

      {preview && (
        <div
          className="pointer-events-none fixed z-50 hidden w-64 overflow-hidden rounded-md border border-border bg-card shadow-2xl md:block"
          style={{ left: pos.x + 24, top: pos.y - 80 }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- remote project screenshots through the media proxy */}
          <img src={preview} alt={hovered?.title ?? ""} className="aspect-video w-full object-cover" />
        </div>
      )}
    </div>
  );
}
