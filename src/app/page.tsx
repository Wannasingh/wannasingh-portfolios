// PF-15 redesign: minimal black landing. One reading column, tables instead of cards.
// Order: intro → latest writing (blog) → data wall (gimmick) → work → experience → services.

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { db, type Experience, type Profile, type Project, type Service } from "@/app/lib/api-client";
import type { Page, PostSummary } from "@/lib/api/types";
import { Row, Section } from "@/components/home/section";
import { DataWall } from "@/components/home/data-wall";
import { WorkTable, type WorkItem } from "@/components/home/work-table";

export const dynamic = "force-dynamic";

const FALLBACK_PROFILE: Pick<Profile, "name" | "role" | "email" | "bio_short"> = {
  name: "Wannasingh",
  role: "Full Stack Developer & DBA",
  email: "wannasingh.khan@gmail.com",
  bio_short: "",
};

async function rows<T>(query: PromiseLike<{ data: unknown }>): Promise<T[]> {
  try {
    const { data } = await query;
    return Array.isArray(data) ? (data as T[]) : [];
  } catch {
    return [];
  }
}

/** Latest posts from the Rust API; null when the API is not up yet. */
async function latestPosts(): Promise<PostSummary[] | null> {
  const backend = (process.env.BACKEND_URL || "http://127.0.0.1:8080").replace(/\/+$/, "");
  try {
    const res = await fetch(`${backend}/api/v1/blog/posts?limit=5`, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return null;
    const page = (await res.json()) as Page<PostSummary>;
    return page.items;
  } catch {
    return null;
  }
}

function year(iso: string | undefined): string {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? String(d.getUTCFullYear()) : "—";
}

function shortDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export default async function Home() {
  const [profiles, projects, experiences, services, posts] = await Promise.all([
    rows<Profile>(db.from("profile").select("name, role, email, bio_short").limit(1)),
    rows<Project>(db.from("projects").select("id, title, category, image_path, created_at").order("created_at", { ascending: false })),
    rows<Experience>(db.from("experiences").select("id, period, title, description, type").order("display_order", { ascending: true })),
    rows<Service>(db.from("services").select("id, title, display_order").order("display_order", { ascending: true })),
    latestPosts(),
  ]);

  const profile = { ...FALLBACK_PROFILE, ...(profiles[0] ?? {}) };
  const work: WorkItem[] = projects.map((p) => ({
    id: p.id,
    title: p.title,
    role: p.category || "Engineering",
    year: year(p.created_at),
    image: p.image_path || null,
  }));
  const jobs = experiences.filter((e) => e.type === "work");

  return (
    <div className="mx-auto max-w-2xl px-6 text-[13px]">
      {/* ── Intro ── */}
      <section className="pb-24 pt-16 sm:pt-24">
        <div className="mb-20 leading-tight">
          <p className="text-foreground">{profile.name}</p>
          <p className="text-muted-foreground">{profile.role}</p>
          <p className="flex items-center gap-1.5 text-muted-foreground">
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-live opacity-60" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-live" />
            </span>
            Available for work
          </p>
        </div>
        <h1 className="max-w-xl text-[22px] font-normal leading-[1.35] tracking-[-0.01em] text-foreground sm:text-[26px]">
          I build full-stack products and keep the databases under them fast and alive — from schema
          to Galera cluster. If you&apos;d like to work together, email me at{" "}
          <a href={`mailto:${profile.email}`} className="link-underline">
            {profile.email}
          </a>
          .
        </h1>
      </section>

      {/* ── 2. Writing (latest blog posts) ── */}
      <Section columns={["Writing", "Topic", "Date"]} id="writing">
        {posts && posts.length > 0 ? (
          <>
            {posts.map((post) => (
              <Link key={post.id} href={`/blog/${post.id}`} className="block hover:[&_span]:text-foreground">
                <Row cells={[post.title, post.category?.name ?? "Notes", shortDate(post.published_at)]} />
              </Link>
            ))}
            <Link href="/blog" className="mt-4 inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
              All posts <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </>
        ) : (
          <Row cells={[<span key="t">First posts are on the way</span>, "—", "Soon"]} />
        )}
      </Section>

      {/* ── 3. Data wall (gimmick) ── */}
      <Section columns={["Data", "Engines I work with", "Uptime"]} className="overflow-visible">
        <div className="pt-4">
          <DataWall />
        </div>
      </Section>

      {/* ── 4. Work ── */}
      <Section columns={["Project", "Area", "Year"]} id="work">
        {work.length > 0 ? <WorkTable items={work} /> : <Row cells={["Projects load from the database", "—", "—"]} />}
      </Section>

      {/* ── 5. Experience ── */}
      {jobs.length > 0 && (
        <Section columns={["Experience", "", "Period"]}>
          {jobs.map((job) => (
            <Row key={job.id} cells={[job.title, "", job.period]} />
          ))}
        </Section>
      )}

      {/* ── 6. Services · Stack ── */}
      <section className="rule-dashed grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_6.5rem] gap-4 py-12">
        <div>
          <p className="mb-3 text-foreground">Services</p>
          <ul className="space-y-[3px] text-muted-foreground">
            {(services.length > 0 ? services.map((s) => s.title) : ["Full-stack apps", "Database design", "Performance tuning"]).map(
              (title) => (
                <li key={title}>{title}</li>
              ),
            )}
          </ul>
        </div>
        <div>
          <p className="mb-3 text-foreground">Stack</p>
          <ul className="space-y-[3px] text-muted-foreground">
            {["Rust · axum", "TypeScript · Next.js", "MariaDB · Oracle", "Redis · RabbitMQ", "Docker · Jenkins"].map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
