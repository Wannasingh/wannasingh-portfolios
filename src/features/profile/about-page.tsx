"use client";

// About — CV as quiet tables on the reading column. Photo and quick facts go in the sidebar.

import Image from "next/image";
import { resolveImageUrl } from "@/app/lib/storage-utils";
import { SectionTable, SectionRow } from "@/components/ui/section-table";
import { DescriptionList } from "@/components/ui/description-list";
import { TextLink } from "@/components/ui/text-link";
import { SidebarPanel } from "@/components/layout/sidebar-panel";
import { PageColumn, PageHeader, PageSkeleton } from "@/components/layout/page";
import { useAsync } from "@/hooks/use-async";
import { stripScheme } from "@/lib/format";
import { getProfileSafe, listExperiences, safeList } from "@/features/profile/api";
import { INTERESTS, LANGUAGES, SKILLS, TOOLS } from "@/features/profile/cv";
import profilePic from "@/images/profile.jpg";

const DEFAULT_BIO =
  "I work across databases and full-stack software, translating business logic into fast, secure, and performant web applications. My approach focuses on query efficiency, structural consistency, and clean systems architecture.";

export default function AboutPage() {
  const { status, data } = useAsync(() => Promise.all([getProfileSafe(), safeList(listExperiences)]));
  if (status === "loading") return <PageSkeleton />;

  const [profile, experiences] = data ?? [null, []];
  const education = experiences.filter((e) => e.type === "education");
  const work = experiences.filter((e) => e.type === "work");
  const photo = profile?.avatar_url ? resolveImageUrl(profile.avatar_url, "profile") : profilePic;
  const links = [
    profile?.email && { href: `mailto:${profile.email}`, text: profile.email, kind: "Email" },
    profile?.github_link && { href: profile.github_link, text: stripScheme(profile.github_link), kind: "GitHub" },
    profile?.linkedin_link && { href: profile.linkedin_link, text: stripScheme(profile.linkedin_link), kind: "LinkedIn" },
  ].filter((l): l is { href: string; text: string; kind: string } => Boolean(l));

  return (
    <>
      <SidebarPanel>
        <div className="relative aspect-[4/5] w-full overflow-hidden rounded-sm border border-sidebar-border">
          <Image
            src={photo}
            alt={profile?.name || "Wannasingh"}
            fill
            sizes="18rem"
            className="object-cover grayscale transition duration-700 hover:grayscale-0"
          />
        </div>
        <DescriptionList
          items={[
            ["Based", "Bangkok, TH"],
            ["Languages", "Thai, English"],
            ["Focus", "Full-stack · DBA"],
          ]}
        />
      </SidebarPanel>

      <PageColumn>
        <PageHeader label="About" title={profile?.name || "wannasingh"} subtitle={profile?.role || "developer & dba"}>
          <p className="whitespace-pre-line text-foreground/85">
            {profile?.about_philosophy_content || profile?.bio_short || DEFAULT_BIO}
          </p>
        </PageHeader>

        <SectionTable columns={["Experience", "", "Period"]}>
          {work.length > 0 ? (
            work.map((job) => (
              <SectionRow key={job.id} cells={[job.title, "", job.period]} detail={job.description} emphasis />
            ))
          ) : (
            <SectionRow cells={["Lead DBA & Architect", "Prem Group Engineering", "2024 –"]} />
          )}
        </SectionTable>

        <SectionTable columns={["Education", "", "Period"]}>
          {education.length > 0 ? (
            education.map((edu) => <SectionRow key={edu.id} cells={[edu.title, edu.description, edu.period]} />)
          ) : (
            <SectionRow cells={["B.A. in International Business English", "North Bangkok University", "2020 – 2024"]} />
          )}
        </SectionTable>

        <SectionTable columns={["Skills", "", "Level"]}>
          {SKILLS.map(([skill, level]) => (
            <SectionRow key={skill} cells={[skill, "", level]} />
          ))}
        </SectionTable>

        <SectionTable columns={["Tools", "Kind", "Level"]}>
          {TOOLS.map(([tool, kind, level]) => (
            <SectionRow key={tool} cells={[tool, kind, level]} />
          ))}
        </SectionTable>

        <SectionTable columns={["Languages", "", "Level"]}>
          {LANGUAGES.map(([name, level]) => (
            <SectionRow key={name} cells={[name, "", level]} />
          ))}
        </SectionTable>

        <SectionTable columns={["Interests", "", ""]}>
          {INTERESTS.map((interest) => (
            <SectionRow key={interest} cells={[interest, "", ""]} />
          ))}
        </SectionTable>

        <SectionTable columns={["Contact", "", ""]}>
          {links.length > 0 ? (
            links.map((link) => (
              <SectionRow key={link.kind} cells={[<TextLink key="l" href={link.href}>{link.text}</TextLink>, "", link.kind]} />
            ))
          ) : (
            <SectionRow cells={["Bangkok, TH", "", ""]} />
          )}
        </SectionTable>
      </PageColumn>
    </>
  );
}
