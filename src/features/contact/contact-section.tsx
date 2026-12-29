// Contact on the home page: how to reach me, the form, and what I'm open to.

import type { Availability, Profile } from "@/app/lib/api-client";
import { DescriptionList } from "@/components/ui/description-list";
import { SectionRow, SectionTable } from "@/components/ui/section-table";
import { StatusDot } from "@/components/ui/status-dot";
import { TextLink } from "@/components/ui/text-link";
import { padIndex, stripScheme } from "@/lib/format";
import { ContactForm } from "@/features/contact/contact-form";
import { FALLBACK_EMAIL } from "@/features/profile/api";

export function ContactSection({ profile, availability }: Readonly<{ profile: Profile | null; availability: Availability[] }>) {
  const email = profile?.email || FALLBACK_EMAIL;

  return (
    <div id="contact" className="scroll-mt-8">
      <SectionTable columns={["Contact", "", ""]}>
        <div className="space-y-5 pt-3">
          <StatusDot className="text-muted-foreground">Available for work · replies within 24 hours</StatusDot>
          <DescriptionList
            items={[
              ["Email", <TextLink key="e" className="hit-area" href={`mailto:${email}`}>{email}</TextLink>],
              ["GitHub", profile?.github_link && <TextLink key="g" className="hit-area" href={profile.github_link}>{stripScheme(profile.github_link)}</TextLink>],
              [
                "LinkedIn",
                profile?.linkedin_link && <TextLink key="l" className="hit-area" href={profile.linkedin_link}>{stripScheme(profile.linkedin_link)}</TextLink>,
              ],
              ["Timezone", "ICT · UTC+7"],
            ]}
          />
        </div>
      </SectionTable>

      <section className="rule-dashed py-12">
        <p className="mb-6 text-foreground">Send a message</p>
        <ContactForm />
      </section>

      {availability.length > 0 && (
        <SectionTable columns={["Open to", "", ""]}>
          {availability.map((item, i) => (
            <SectionRow key={item.id || i} cells={[item.item_text, "", padIndex(i + 1)]} />
          ))}
        </SectionTable>
      )}
    </div>
  );
}
