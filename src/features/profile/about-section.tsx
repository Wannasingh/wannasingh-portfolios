// About on the home page: photo and bio, then the CV as quiet tables.

import Image from "next/image";
import type { Experience, Profile } from "@/app/lib/api-client";
import { resolveImageUrl } from "@/app/lib/storage-utils";
import { DescriptionList } from "@/components/ui/description-list";
import { SectionLists, SectionRow, SectionTable } from "@/components/ui/section-table";
import { INTERESTS, LANGUAGES, SKILLS, TOOLS } from "@/features/profile/cv";
import profilePic from "@/images/profile.jpg";

export const DEFAULT_BIO =
  "I work across databases and full-stack software, translating business logic into fast, secure, and performant web applications. My approach focuses on query efficiency, structural consistency, and clean systems architecture.";

export function AboutSection({ profile, experiences }: Readonly<{ profile: Profile | null; experiences: Experience[] }>) {
  const education = experiences.filter((e) => e.type === "education");
  const work = experiences.filter((e) => e.type === "work");
  const photo = profile?.avatar_url ? resolveImageUrl(profile.avatar_url, "profile") : profilePic;

  return (
    <div id="about" className="scroll-mt-8">
      <SectionTable columns={["About", "", ""]}>
        <div className="grid gap-6 pt-3 sm:grid-cols-[9rem_1fr]">
          <div className="relative aspect-[4/5] w-36 overflow-hidden rounded-sm border border-border">
            <Image
              src={photo}
              alt={profile?.name || "Wannasingh"}
              fill
              sizes="9rem"
              className="object-cover grayscale transition duration-700 hover:grayscale-0"
            />
          </div>
          <div className="space-y-5">
            <p className="whitespace-pre-line leading-relaxed text-foreground/85">
              {profile?.about_philosophy_content || profile?.bio_short || DEFAULT_BIO}
            </p>
            <DescriptionList
              items={[
                ["Based", "Bangkok, TH"],
                ["Languages", LANGUAGES.map(([name]) => name).join(", ")],
                ["Focus", "Full-stack · DBA"],
              ]}
            />
          </div>
        </div>
      </SectionTable>

      {work.length > 0 && (
        <SectionTable columns={["Experience", "", "Period"]}>
          {work.map((job) => (
            <SectionRow key={job.id} cells={[job.title, "", job.period]} detail={job.description} emphasis />
          ))}
        </SectionTable>
      )}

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

      <SectionTable columns={["Languages", "Interests", ""]}>
        <SectionLists
          lists={[
            LANGUAGES.map(([name, level]) => (
              <>
                {name} <span className="text-muted-foreground/60">· {level}</span>
              </>
            )),
            INTERESTS,
          ]}
        />
      </SectionTable>
    </div>
  );
}
