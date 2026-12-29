import { ArrowUpRight, Github } from "lucide-react";
import type { Project } from "@/app/lib/api-client";
import { resolveImageUrl } from "@/app/lib/storage-utils";
import { Badge } from "@/components/ui/badge";
import { DescriptionList } from "@/components/ui/description-list";
import { TABLE_GRID } from "@/components/ui/section-table";
import { TextLink } from "@/components/ui/text-link";
import { formatYear, isExternalUrl, padIndex } from "@/lib/format";
import { cn } from "@/lib/utils";
import { projectCategory } from "@/features/portfolio/api";

/** One project on the Work page. The element id is the project id, for /portfolio#<id> links. */
export function ProjectEntry({ project, index }: Readonly<{ project: Project; index: number }>) {
  const image = project.image_path ? resolveImageUrl(project.image_path) : null;
  const numbers = [project.latency && `latency ${project.latency}`, project.throughput && `throughput ${project.throughput}`]
    .filter(Boolean)
    .join(" · ");

  return (
    <article id={project.id} data-project={project.id} className="rule-dashed scroll-mt-10 py-12">
      <div className={cn(TABLE_GRID, "mb-5")}>
        <h2 className="text-[13px] text-foreground">
          <span className="mr-2 font-mono text-muted-foreground">{padIndex(index + 1)}</span>
          {project.title}
        </h2>
        <span className="truncate text-muted-foreground">{projectCategory(project)}</span>
        <span className="text-right tabular-nums text-muted-foreground">{formatYear(project.created_at)}</span>
      </div>

      {image && (
        // eslint-disable-next-line @next/next/no-img-element -- project images come through the media proxy
        <img
          src={image}
          alt={project.title}
          loading="lazy"
          className="mb-6 aspect-[16/9] w-full rounded-sm border border-border object-cover grayscale transition duration-500 hover:grayscale-0"
        />
      )}

      {project.overview && <p className="mb-6 leading-relaxed text-foreground/85">{project.overview}</p>}

      <DescriptionList
        variant="prose"
        items={[
          ["Problem", project.problem],
          ["Solution", project.solution],
          ["Impact", project.impact],
          ["Numbers", numbers && <span className="font-mono text-[12px] text-foreground/85">{numbers}</span>],
        ]}
      />

      {project.tech_stack?.length > 0 && (
        <ul className="mt-6 flex flex-wrap gap-1.5">
          {project.tech_stack.map((tech) => (
            <li key={tech}>
              <Badge variant="chip">{tech}</Badge>
            </li>
          ))}
        </ul>
      )}

      {(isExternalUrl(project.demo_link) || isExternalUrl(project.github_link)) && (
        <div className="mt-6 flex gap-5">
          {isExternalUrl(project.demo_link) && (
            <TextLink href={project.demo_link} className="inline-flex items-center gap-1">
              Live <ArrowUpRight className="h-3 w-3" />
            </TextLink>
          )}
          {isExternalUrl(project.github_link) && (
            <TextLink href={project.github_link} className="inline-flex items-center gap-1">
              <Github className="h-3 w-3" /> Source
            </TextLink>
          )}
        </div>
      )}
    </article>
  );
}
