"use client";

// PF-21: About — CV as quiet tables on the narrow column. Photo and quick facts go in the sidebar.

import { useEffect, useState } from "react";
import Image from "next/image";
import { db, type Experience, type Profile } from "@/app/lib/api-client";
import { resolveImageUrl } from "@/app/lib/storage-utils";
import { Section, Row } from "@/components/home/section";
import { SidebarPanel } from "@/components/shell/sidebar-panel";
import { FactList, PageColumn, PageLoading } from "@/components/pages/page-header";
import profilePic from "@/images/profile.jpg";

const LANGUAGES: Array<[string, string]> = [
  ["English", "Fluent / Business"],
  ["Thai", "Native"],
];

const INTERESTS = [
  "Database Tuning & Architecture",
  "Technical Writing & Documentation",
  "Open-Source Systems",
  "Gym & Strength Training",
  "Traveling & Photography",
];

const SKILLS: Array<[string, string]> = [
  ["Oracle 19c/21c Database Administration", "Advanced"],
  ["SQL & PL/SQL Query Optimization", "Advanced"],
  ["Database Partitioning & Design", "Advanced"],
  ["RMAN Backup & Restore Operations", "Advanced"],
  ["Oracle Data Guard Configurations", "Advanced"],
  ["Oracle Cloud Infrastructure (OCI) Services", "Advanced"],
  ["React & Next.js Frameworks", "Intermediate"],
  ["TypeScript & modern ES6+ JS", "Intermediate"],
  ["Node.js API Development", "Intermediate"],
  ["PostgreSQL & Redis Caching", "Intermediate"],
  ["Docker Container Management", "Intermediate"],
  ["CI/CD Pipeline Configurations", "Intermediate"],
];

const TOOLS: Array<[string, string, string]> = [
  ["Oracle SQL Developer", "Database", "Advanced"],
  ["PL/SQL Developer", "Database", "Advanced"],
  ["OCI Cloud Console & CLI", "Cloud", "Advanced"],
  ["VS Code & Git", "Editor", "Advanced"],
  ["Docker Desktop", "Containers", "Intermediate"],
  ["Figma", "Design", "Intermediate"],
  ["Postman / REST Client", "API", "Intermediate"],
];

const DEFAULT_BIO =
  "I work across databases and full-stack software, translating business logic into fast, secure, and performant web applications. My approach focuses on query efficiency, structural consistency, and clean systems architecture.";

function stripScheme(url: string): string {
  return url.replace(/^https?:\/\//, "");
}

export default function AboutMeClient() {
  const [experiences, setExperiences] = useState<Experience[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [expResult, profileResult] = await Promise.all([
          db.from("experiences").select("*").order("display_order", { ascending: true }),
          db.from("profile").select("*").single(),
        ]);
        if (cancelled) return;
        if (expResult.data) setExperiences(expResult.data as Experience[]);
        if (profileResult.data) setProfile(profileResult.data as Profile);
      } catch (err) {
        console.error("Error fetching about data:", err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) return <PageLoading />;

  const education = experiences.filter((e) => e.type === "education");
  const work = experiences.filter((e) => e.type === "work");
  const photo = profile?.avatar_url ? resolveImageUrl(profile.avatar_url, "profile") : profilePic;

  return (
    <>
      <SidebarPanel>
        <div className="space-y-6 border-t border-sidebar-border pt-6">
          <div className="relative aspect-[4/5] w-full overflow-hidden rounded-sm border border-sidebar-border">
            <Image
              src={photo}
              alt={profile?.name || "Wannasingh"}
              fill
              sizes="18rem"
              className="object-cover grayscale transition duration-700 hover:grayscale-0"
            />
          </div>
          <FactList
            items={[
              ["Based", "Bangkok, TH"],
              ["Languages", "Thai, English"],
              ["Focus", "Full-stack · DBA"],
            ]}
          />
        </div>
      </SidebarPanel>

      <PageColumn>
        <header className="pb-14 pt-16 sm:pt-24">
          <p className="mb-4 font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground">About</p>
          <h1 className="text-[22px] font-normal leading-tight tracking-[-0.01em] text-foreground sm:text-[26px]">
            {profile?.name || "wannasingh"}
          </h1>
          <p className="mt-1 text-muted-foreground">{profile?.role || "developer & dba"}</p>
          <p className="mt-6 max-w-xl whitespace-pre-line leading-relaxed text-foreground/85">
            {profile?.about_philosophy_content || profile?.bio_short || DEFAULT_BIO}
          </p>
        </header>

        <Section columns={["Experience", "", "Period"]}>
          {work.length > 0 ? (
            work.map((job) => (
              <div key={job.id} className="py-2">
                <Row cells={[<span key="t" className="text-foreground/90">{job.title}</span>, "", job.period]} />
                {job.description && <p className="max-w-lg pb-1 leading-relaxed text-muted-foreground">{job.description}</p>}
              </div>
            ))
          ) : (
            <Row cells={["Lead DBA & Architect", "Prem Group Engineering", "2024 –"]} />
          )}
        </Section>

        <Section columns={["Education", "", "Period"]}>
          {education.length > 0 ? (
            education.map((edu) => <Row key={edu.id} cells={[edu.title, edu.description, edu.period]} />)
          ) : (
            <Row cells={["B.A. in International Business English", "North Bangkok University", "2020 – 2024"]} />
          )}
        </Section>

        <Section columns={["Skills", "", "Level"]}>
          {SKILLS.map(([skill, level]) => (
            <Row key={skill} cells={[skill, "", level]} />
          ))}
        </Section>

        <Section columns={["Tools", "Kind", "Level"]}>
          {TOOLS.map(([tool, kind, level]) => (
            <Row key={tool} cells={[tool, kind, level]} />
          ))}
        </Section>

        <Section columns={["Languages", "", "Level"]}>
          {LANGUAGES.map(([name, level]) => (
            <Row key={name} cells={[name, "", level]} />
          ))}
        </Section>

        <Section columns={["Interests", "", ""]}>
          {INTERESTS.map((interest) => (
            <Row key={interest} cells={[interest, "", ""]} />
          ))}
        </Section>

        <Section columns={["Contact", "", ""]}>
          {profile?.email && (
            <Row cells={[<a key="e" href={`mailto:${profile.email}`} className="link-underline">{profile.email}</a>, "", "Email"]} />
          )}
          {profile?.github_link && (
            <Row
              cells={[
                <a key="g" href={profile.github_link} target="_blank" rel="noopener noreferrer" className="link-underline">
                  {stripScheme(profile.github_link)}
                </a>,
                "",
                "GitHub",
              ]}
            />
          )}
          {profile?.linkedin_link && (
            <Row
              cells={[
                <a key="l" href={profile.linkedin_link} target="_blank" rel="noopener noreferrer" className="link-underline">
                  {stripScheme(profile.linkedin_link)}
                </a>,
                "",
                "LinkedIn",
              ]}
            />
          )}
          {!profile?.email && !profile?.github_link && !profile?.linkedin_link && (
            <Row cells={["Bangkok, TH", "", ""]} />
          )}
        </Section>
      </PageColumn>
    </>
  );
}
