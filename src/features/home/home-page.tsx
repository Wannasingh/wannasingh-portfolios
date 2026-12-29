// Landing: intro → latest writing → data wall → work → experience → services/stack.

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { SectionRow, SectionTable, TABLE_GRID } from "@/components/ui/section-table";
import { TextLink } from "@/components/ui/text-link";
import { PageColumn, PageHeader } from "@/components/layout/page";
import { formatShortDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { latestPosts } from "@/features/blog/api.server";
import { postHref } from "@/features/blog/category-color";
import { DataWall } from "@/features/home/data-wall";
import { HomeSidebarPanel } from "@/features/home/home-sidebar-panel";
import { listProjects } from "@/features/portfolio/api";
import { WorkTable } from "@/features/portfolio/work-table";
import { FALLBACK_EMAIL, getProfileSafe, listExperiences, listServices, safeList } from "@/features/profile/api";
import { DEFAULT_SERVICES, STACK } from "@/features/profile/cv";

function TextColumn({ title, items }: Readonly<{ title: string; items: string[] }>) {
  return (
    <div>
      <p className="mb-3 text-foreground">{title}</p>
      <ul className="space-y-[3px] text-muted-foreground">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

export async function HomePage() {
  const [profile, projects, experiences, services, posts] = await Promise.all([
    getProfileSafe(),
    safeList(listProjects),
    safeList(listExperiences),
    safeList(listServices),
    latestPosts(5),
  ]);

  const name = profile?.name || "Wannasingh";
  const email = profile?.email || FALLBACK_EMAIL;
  const jobs = experiences.filter((e) => e.type === "work");

  return (
    <PageColumn>
      <HomeSidebarPanel name={name} role={profile?.role || "Full Stack Developer & DBA"} />

      <PageHeader
        className="pb-24 sm:pt-28"
        title={
          <>
            I build full-stack products and keep the databases under them fast and alive — from schema to Galera
            cluster. If you&apos;d like to work together, email me at <TextLink href={`mailto:${email}`}>{email}</TextLink>.
          </>
        }
      />

      <SectionTable columns={["Writing", "Topic", "Date"]} id="writing">
        {posts && posts.length > 0 ? (
          <>
            {posts.map((post) => (
              <Link key={post.id} href={postHref(post)} className="block hover:[&_span]:text-foreground">
                <SectionRow cells={[post.title, post.category?.name ?? "Notes", formatShortDate(post.published_at)]} />
              </Link>
            ))}
            <Link href="/blog" className="mt-4 inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
              All posts <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </>
        ) : (
          <SectionRow cells={["First posts are on the way", "—", "Soon"]} />
        )}
      </SectionTable>

      <SectionTable columns={["Data", "Engines I work with", "Uptime"]} className="overflow-visible">
        <div className="pt-4">
          <DataWall />
        </div>
      </SectionTable>

      <SectionTable columns={["Project", "Area", "Year"]} id="work">
        {projects.length > 0 ? (
          <WorkTable projects={projects} />
        ) : (
          <SectionRow cells={["Projects load from the database", "—", "—"]} />
        )}
      </SectionTable>

      {jobs.length > 0 && (
        <SectionTable columns={["Experience", "", "Period"]}>
          {jobs.map((job) => (
            <SectionRow key={job.id} cells={[job.title, "", job.period]} />
          ))}
        </SectionTable>
      )}

      <section className={cn("rule-dashed py-12", TABLE_GRID)}>
        <TextColumn title="Services" items={services.length > 0 ? services.map((s) => s.title) : DEFAULT_SERVICES} />
        <TextColumn title="Stack" items={STACK} />
      </section>
    </PageColumn>
  );
}
