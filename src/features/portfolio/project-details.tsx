import { ArrowUpRight, Github } from "lucide-react";
import type { Project } from "@/app/lib/api-client";
import { resolveImageUrl } from "@/app/lib/storage-utils";
import { Badge } from "@/components/ui/badge";
import { DescriptionList } from "@/components/ui/description-list";
import { TextLink } from "@/components/ui/text-link";
import { isExternalUrl } from "@/lib/format";

/** The expanded body of a project row: image, story, stack and links. */
export function ProjectDetails({ project }: Readonly<{ project: Project }>) {
  const image = project.image_path ? resolveImageUrl(project.image_path) : null;
  const numbers = [project.latency && `latency ${project.latency}`, project.throughput && `throughput ${project.throughput}`]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="pb-8 pt-4">
      {image && (
        // eslint-disable-next-line @next/next/no-img-element -- project images come through the media proxy
        <img
          src={image}
          alt={project.title}
          loading="lazy"
          className="mb-6 aspect-[16/9] w-full rounded-sm border border-border object-cover"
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
    </div>
  );
}
