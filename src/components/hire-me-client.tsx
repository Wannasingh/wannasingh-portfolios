"use client";

// PF-21: Contact — one sentence, a plain form with underlined fields, and the
// availability list. Links and response time go in the sidebar.

import { useEffect, useState } from "react";
import { ArrowRight, FileText } from "lucide-react";
import { sendEmail } from "@/lib/email";
import { db, type Availability, type Profile } from "@/app/lib/api-client";
import { Section, Row } from "@/components/home/section";
import { SidebarPanel } from "@/components/shell/sidebar-panel";
import { FactList, PageColumn, PageHeader, PageLoading } from "@/components/pages/page-header";
import { cn } from "@/lib/utils";

const FALLBACK_EMAIL = "wannasingh.khan@gmail.com";

interface FormState {
  name: string;
  email: string;
  message: string;
  isResumeRequest: boolean;
}

const EMPTY: FormState = { name: "", email: "", message: "", isResumeRequest: false };

const fieldClass =
  "w-full border-0 border-b border-border bg-transparent px-0 py-2 text-[13px] text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-foreground";

function Field({ label, htmlFor, children }: Readonly<{ label: string; htmlFor: string; children: React.ReactNode }>) {
  return (
    <div className="grid gap-1 sm:grid-cols-[6.5rem_1fr] sm:items-baseline sm:gap-4">
      <label htmlFor={htmlFor} className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}

export default function HireMeClient() {
  const [form, setForm] = useState<FormState>(EMPTY);
  const [availability, setAvailability] = useState<Availability[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [availResult, profileResult] = await Promise.all([
          db.from("availability").select("*").order("display_order", { ascending: true }),
          db.from("profile").select("*").single(),
        ]);
        if (cancelled) return;
        if (availResult.data) setAvailability(availResult.data as Availability[]);
        if (profileResult.data) setProfile(profileResult.data as Profile);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const email = profile?.email || FALLBACK_EMAIL;

  const onChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSending(true);
    try {
      await sendEmail(form, () => setForm(EMPTY));
    } catch {
      /* sendEmail already shows the error toast */
    } finally {
      setSending(false);
    }
  };

  if (loading) return <PageLoading />;

  return (
    <>
      <SidebarPanel>
        <div className="space-y-6 border-t border-sidebar-border pt-6">
          <p className="flex items-center gap-1.5 text-muted-foreground">
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-live opacity-60" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-live" />
            </span>
            Available for work
          </p>
          <FactList
            items={[
              ["Reply", "within 24 hours"],
              ["Timezone", "ICT · UTC+7"],
              ["Email", <a key="e" href={`mailto:${email}`} className="hover:underline">{email}</a>],
              ...(profile?.github_link
                ? [["GitHub", <a key="g" href={profile.github_link} target="_blank" rel="noopener noreferrer" className="hover:underline">github</a>] as [string, React.ReactNode]]
                : []),
              ...(profile?.linkedin_link
                ? [["LinkedIn", <a key="l" href={profile.linkedin_link} target="_blank" rel="noopener noreferrer" className="hover:underline">linkedin</a>] as [string, React.ReactNode]]
                : []),
            ]}
          />
        </div>
      </SidebarPanel>

      <PageColumn>
        <PageHeader
          label="Contact"
          title={
            <>
              Have a product to build or a database that needs care? Write to me below, or at{" "}
              <a href={`mailto:${email}`} className="link-underline">
                {email}
              </a>
              .
            </>
          }
        >
          {profile?.bio_short || "Open to freelance and full-time roles."}
        </PageHeader>

        <section className="rule-dashed py-12">
          <p className="mb-6 text-foreground">Send a message</p>
          <form onSubmit={onSubmit} className="space-y-5">
            <Field label="Name" htmlFor="name">
              <input id="name" name="name" value={form.name} onChange={onChange} required placeholder="Your name" className={fieldClass} />
            </Field>
            <Field label="Email" htmlFor="email">
              <input
                id="email"
                name="email"
                type="email"
                value={form.email}
                onChange={onChange}
                required
                placeholder="you@company.com"
                className={fieldClass}
              />
            </Field>
            <Field label="Message" htmlFor="message">
              <textarea
                id="message"
                name="message"
                rows={5}
                value={form.message}
                onChange={onChange}
                required
                placeholder="What are you working on?"
                className={cn(fieldClass, "resize-y")}
              />
            </Field>
            <div className="grid gap-4 pt-2 sm:grid-cols-[6.5rem_1fr]">
              <span />
              <div className="flex flex-wrap items-center justify-between gap-4">
                <label className="flex cursor-pointer select-none items-center gap-2 text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={form.isResumeRequest}
                    onChange={(e) => setForm((f) => ({ ...f, isResumeRequest: e.target.checked }))}
                    className="h-3.5 w-3.5 accent-foreground"
                  />
                  Send me your résumé
                </label>
                <button
                  type="submit"
                  disabled={sending}
                  className="inline-flex items-center gap-1.5 rounded-sm bg-foreground px-3 py-1.5 text-[13px] text-background transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  {form.isResumeRequest ? <FileText className="h-3.5 w-3.5" /> : null}
                  {sending ? "Sending…" : form.isResumeRequest ? "Request résumé" : "Send"}
                  {!form.isResumeRequest && <ArrowRight className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          </form>
        </section>

        {availability.length > 0 && (
          <Section columns={["Open to", "", ""]}>
            {availability.map((item, i) => (
              <Row key={item.id || i} cells={[item.item_text, "", String(i + 1).padStart(2, "0")]} />
            ))}
          </Section>
        )}
      </PageColumn>
    </>
  );
}
