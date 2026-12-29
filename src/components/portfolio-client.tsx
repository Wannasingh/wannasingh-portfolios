"use client";

// PF-21: Work. One entry per project on the narrow column; the sidebar holds an index
// that follows the project in view. Entries keep id anchors (/portfolio#<id>).

import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Github } from "lucide-react";
import { db, type Project } from "@/app/lib/api-client";
import { resolveImageUrl } from "@/app/lib/storage-utils";
import { SidebarPanel } from "@/components/shell/sidebar-panel";
import { PageColumn, PageHeader, PageLoading } from "@/components/pages/page-header";
import { cn } from "@/lib/utils";

function year(iso: string | undefined): string {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? String(d.getFullYear()) : "—";
}

function isLink(url: string | undefined): url is string {
  return Boolean(url && url !== "#" && /^https?:\/\//.test(url));
}

function ProjectEntry({ project, index }: Readonly<{ project: Project; index: number }>) {
  const image = project.image_path ? resolveImageUrl(project.image_path) : null;
  const story: Array<[string, string | undefined]> = [
    ["Problem", project.problem],
    ["Solution", project.solution],
    ["Impact", project.impact],
  ];

  return (
    <article id={project.id} data-project={project.id} className="rule-dashed scroll-mt-10 py-12">
      <div className="mb-5 grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_6.5rem] gap-4">
        <h2 className="text-[13px] text-foreground">
          <span className="mr-2 font-mono text-muted-foreground">{String(index + 1).padStart(2, "0")}</span>
          {project.title}
        </h2>
        <span className="truncate text-muted-foreground">{project.category || "Engineering"}</span>
        <span className="text-right tabular-nums text-muted-foreground">{year(project.created_at)}</span>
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

      <dl className="space-y-3">
        {story
          .filter(([, text]) => Boolean(text))
          .map(([label, text]) => (
            <div key={label} className="grid grid-cols-[6.5rem_1fr] gap-4">
              <dt className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground/70">{label}</dt>
              <dd className="leading-relaxed text-muted-foreground">{text}</dd>
            </div>
          ))}
        {(project.latency || project.throughput) && (
          <div className="grid grid-cols-[6.5rem_1fr] gap-4">
            <dt className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground/70">Numbers</dt>
            <dd className="font-mono text-[12px] text-foreground/85">
              {[project.latency && `latency ${project.latency}`, project.throughput && `throughput ${project.throughput}`]
                .filter(Boolean)
                .join(" · ")}
            </dd>
          </div>
        )}
      </dl>

      {project.tech_stack?.length > 0 && (
        <ul className="mt-6 flex flex-wrap gap-1.5">
          {project.tech_stack.map((tech) => (
            <li key={tech} className="rounded-sm border border-border px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
              {tech}
            </li>
          ))}
        </ul>
      )}

      {(isLink(project.demo_link) || isLink(project.github_link)) && (
        <div className="mt-6 flex gap-5">
          {isLink(project.demo_link) && (
            <a href={project.demo_link} target="_blank" rel="noopener noreferrer" className="link-underline inline-flex items-center gap-1">
              Live <ArrowUpRight className="h-3 w-3" />
            </a>
          )}
          {isLink(project.github_link) && (
            <a href={project.github_link} target="_blank" rel="noopener noreferrer" className="link-underline inline-flex items-center gap-1">
              <Github className="h-3 w-3" /> Source
            </a>
          )}
        </div>
      )}
    </article>
  );
}

/** Which project is in view, for the sidebar index. */
function useActiveProject(ids: string[]): string | null {
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    if (ids.length === 0 || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        const first = visible[0]?.target.getAttribute("data-project");
        if (first) setActive(first);
      },
      { rootMargin: "-20% 0px -60% 0px" },
    );
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [ids]);
  return active;
}

export default function PortfolioClient() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await db
          .from("projects")
          .select("*")
          .order("is_featured", { ascending: false })
          .order("created_at", { ascending: false });
        if (!cancelled) setProjects((data as Project[] | null) ?? []);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const categories = useMemo(
    () => Array.from(new Set(projects.map((p) => p.category || "Engineering"))).sort(),
    [projects],
  );
  const shown = category ? projects.filter((p) => (p.category || "Engineering") === category) : projects;
  const ids = useMemo(() => shown.map((p) => p.id), [shown]);
  const active = useActiveProject(ids);

  if (loading) return <PageLoading />;

  return (
    <>
      <SidebarPanel>
        <div className="space-y-6 border-t border-sidebar-border pt-6">
          <p className="leading-relaxed text-muted-foreground">
            {projects.length} projects across databases and full-stack work. Pick a filter or jump to one.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {[null, ...categories].map((c) => (
              <button
                key={c ?? "all"}
                onClick={() => setCategory(c)}
                className={cn(
                  "rounded-sm border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider transition-colors",
                  c === category
                    ? "border-sidebar-foreground text-sidebar-foreground"
                    : "border-sidebar-border text-muted-foreground hover:text-sidebar-foreground",
                )}
              >
                {c ?? "All"}
              </button>
            ))}
          </div>
          <ol className="space-y-1">
            {shown.map((p, i) => (
              <li key={p.id}>
                <a
                  href={`#${p.id}`}
                  className={cn(
                    "flex gap-2 truncate transition-colors hover:text-sidebar-foreground",
                    active === p.id ? "text-sidebar-foreground" : "text-muted-foreground",
                  )}
                >
                  <span className="font-mono text-[11px] text-muted-foreground/60">{String(i + 1).padStart(2, "0")}</span>
                  <span className="truncate">{p.title}</span>
                </a>
              </li>
            ))}
          </ol>
        </div>
      </SidebarPanel>

      <PageColumn>
        <PageHeader label="Work" title="Things I've built — products, data platforms and the systems that keep them running.">
          Each entry is the problem, what I did about it, and what changed afterwards.
        </PageHeader>
        {shown.map((project, i) => (
          <ProjectEntry key={project.id} project={project} index={i} />
        ))}
        {shown.length === 0 && <p className="rule-dashed py-12 text-muted-foreground">No projects yet.</p>}
      </PageColumn>
    </>
  );
}
