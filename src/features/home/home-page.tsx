// The one-page home: intro → writing → data wall → work → about → contact.
// The command bar at the bottom links to #work, #about, #contact and the blog.

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { SectionLists, SectionRow, SectionTable } from "@/components/ui/section-table";
import { StatusDot } from "@/components/ui/status-dot";
import { TextLink } from "@/components/ui/text-link";
import { LiveClock } from "@/components/layout/live-clock";
import { PageColumn, PageHeader } from "@/components/layout/page";
import { formatShortDate } from "@/lib/format";
import { latestPosts } from "@/features/blog/api.server";
import { postHref } from "@/features/blog/category-color";
import { ContactSection } from "@/features/contact/contact-section";
import { DataWall } from "@/features/home/data-wall";
import { listProjects } from "@/features/portfolio/api";
import { WorkTable } from "@/features/portfolio/work-table";
import { AboutSection } from "@/features/profile/about-section";
import {
  FALLBACK_EMAIL,
  getProfileSafe,
  listAvailability,
  listExperiences,
  listServices,
  safeList,
} from "@/features/profile/api";
import { DEFAULT_SERVICES, STACK } from "@/features/profile/cv";

export async function HomePage() {
  const [profile, projects, experiences, services, availability, posts] = await Promise.all([
    getProfileSafe(),
    safeList(listProjects),
    safeList(listExperiences),
    safeList(listServices),
    safeList(listAvailability),
    latestPosts(5),
  ]);

  const email = profile?.email || FALLBACK_EMAIL;

  return (
    <PageColumn>
      <PageHeader
        className="pb-20 sm:pt-28"
        label={`${profile?.name || "Wannasingh"} · ${profile?.role || "Full Stack Developer & DBA"}`}
        title={
          <>
            I build full-stack products and keep the databases under them fast and alive — from schema to Galera
            cluster. If you&apos;d like to work together, email me at <TextLink href={`mailto:${email}`}>{email}</TextLink>.
          </>
        }
      >
        <StatusDot>Available for work · Bangkok, TH</StatusDot>
      </PageHeader>

      <SectionTable columns={["Writing", "Topic", "Date"]} id="writing">
        {posts && posts.length > 0 ? (
          <>
            {posts.map((post) => (
              <Link key={post.id} href={postHref(post)} className="block hover:[&_span]:text-foreground">
                <SectionRow cells={[post.title, post.category?.name ?? "Notes", formatShortDate(post.published_at)]} />
              </Link>
            ))}
            <Link href="/blog" className="hit-area mt-4 inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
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

      <SectionTable columns={["Work", "Area", "Year"]} id="work" className="scroll-mt-8">
        {projects.length > 0 ? (
          <WorkTable projects={projects} />
        ) : (
          <SectionRow cells={["Projects load from the database", "—", "—"]} />
        )}
      </SectionTable>

      <SectionTable columns={["Services", "Stack", ""]}>
        <SectionLists lists={[services.length > 0 ? services.map((s) => s.title) : DEFAULT_SERVICES, STACK]} />
      </SectionTable>

      <AboutSection profile={profile} experiences={experiences} />

      <ContactSection profile={profile} availability={availability} />

      <footer className="rule-dashed flex items-center justify-between pt-6 font-mono text-[11px] text-muted-foreground">
        <LiveClock />
        <span>© {new Date().getFullYear()} {profile?.name || "Wannasingh"}</span>
      </footer>
    </PageColumn>
  );
}
