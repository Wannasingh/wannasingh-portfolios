"use client";

// Contact — one sentence, a plain form and the availability list. Links and reply time go in the sidebar.

import { useState } from "react";
import { ArrowRight, FileText } from "lucide-react";
import { sendEmail } from "@/lib/email";
import { Button } from "@/components/ui/button";
import { DescriptionList, type DescriptionItem } from "@/components/ui/description-list";
import { Field, FieldActions, LineInput, LineTextarea } from "@/components/ui/field";
import { SectionRow, SectionTable } from "@/components/ui/section-table";
import { StatusDot } from "@/components/ui/status-dot";
import { TextLink } from "@/components/ui/text-link";
import { SidebarPanel } from "@/components/layout/sidebar-panel";
import { PageColumn, PageHeader, PageSkeleton } from "@/components/layout/page";
import { useAsync } from "@/hooks/use-async";
import { padIndex } from "@/lib/format";
import { FALLBACK_EMAIL, getProfileSafe, listAvailability, safeList } from "@/features/profile/api";

interface FormState {
  name: string;
  email: string;
  message: string;
  isResumeRequest: boolean;
}

const EMPTY: FormState = { name: "", email: "", message: "", isResumeRequest: false };

function ContactForm() {
  const [form, setForm] = useState<FormState>(EMPTY);
  const onChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    await sendEmail(form, () => setForm(EMPTY));
  };

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <Field label="Name" htmlFor="name">
        <LineInput id="name" name="name" value={form.name} onChange={onChange} required placeholder="Your name" />
      </Field>
      <Field label="Email" htmlFor="email">
        <LineInput
          id="email"
          name="email"
          type="email"
          value={form.email}
          onChange={onChange}
          required
          placeholder="you@company.com"
        />
      </Field>
      <Field label="Message" htmlFor="message">
        <LineTextarea
          id="message"
          name="message"
          rows={5}
          value={form.message}
          onChange={onChange}
          required
          placeholder="What are you working on?"
        />
      </Field>
      <FieldActions>
        <label className="flex cursor-pointer select-none items-center gap-2 text-muted-foreground">
          <input
            type="checkbox"
            checked={form.isResumeRequest}
            onChange={(e) => setForm((f) => ({ ...f, isResumeRequest: e.target.checked }))}
            className="h-3.5 w-3.5 accent-foreground"
          />
          Send me your résumé
        </label>
        <Button type="submit" size="sm">
          {form.isResumeRequest ? (
            <>
              <FileText /> Request résumé
            </>
          ) : (
            <>
              Send <ArrowRight />
            </>
          )}
        </Button>
      </FieldActions>
    </form>
  );
}

export default function ContactPage() {
  const { status, data } = useAsync(() => Promise.all([getProfileSafe(), safeList(listAvailability)]));
  if (status === "loading") return <PageSkeleton />;

  const [profile, availability] = data ?? [null, []];
  const email = profile?.email || FALLBACK_EMAIL;
  const facts: DescriptionItem[] = [
    ["Reply", "within 24 hours"],
    ["Timezone", "ICT · UTC+7"],
    ["Email", <TextLink key="e" variant="plain" href={`mailto:${email}`}>{email}</TextLink>],
    ["GitHub", profile?.github_link && <TextLink key="g" variant="plain" href={profile.github_link}>github</TextLink>],
    ["LinkedIn", profile?.linkedin_link && <TextLink key="l" variant="plain" href={profile.linkedin_link}>linkedin</TextLink>],
  ];

  return (
    <>
      <SidebarPanel>
        <StatusDot className="text-muted-foreground">Available for work</StatusDot>
        <DescriptionList items={facts} />
      </SidebarPanel>

      <PageColumn>
        <PageHeader
          label="Contact"
          title={
            <>
              Have a product to build or a database that needs care? Write to me below, or at{" "}
              <TextLink href={`mailto:${email}`}>{email}</TextLink>.
            </>
          }
        >
          {profile?.bio_short || "Open to freelance and full-time roles."}
        </PageHeader>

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
      </PageColumn>
    </>
  );
}
