"use client";

import { useState } from "react";
import { ArrowRight, FileText } from "lucide-react";
import { sendEmail } from "@/lib/email";
import { Button } from "@/components/ui/button";
import { Field, FieldActions, LineInput, LineTextarea } from "@/components/ui/field";

interface FormState {
  name: string;
  email: string;
  message: string;
  isResumeRequest: boolean;
}

const EMPTY: FormState = { name: "", email: "", message: "", isResumeRequest: false };

export function ContactForm() {
  const [form, setForm] = useState<FormState>(EMPTY);
  const onChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    await sendEmail(form, () => setForm(EMPTY));
  };

  return (
    <form method="post" onSubmit={onSubmit} className="space-y-5">
      <Field label="Name" htmlFor="name">
        <LineInput id="name" name="name" value={form.name} onChange={onChange} required placeholder="Your name" />
      </Field>
      <Field label="Email" htmlFor="email">
        <LineInput id="email" name="email" type="email" value={form.email} onChange={onChange} required placeholder="you@company.com" />
      </Field>
      <Field label="Message" htmlFor="message">
        <LineTextarea id="message" name="message" rows={5} value={form.message} onChange={onChange} required placeholder="What are you working on?" />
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
