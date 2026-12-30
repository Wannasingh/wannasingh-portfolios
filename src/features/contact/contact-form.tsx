"use client";

import { useState } from "react";
import { ArrowRight, FileText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Field, FieldActions, LineInput, LineTextarea } from "@/components/ui/field";
import { sendContactMessage, type ContactResult } from "./api";

interface FormState {
  name: string;
  email: string;
  message: string;
  isResumeRequest: boolean;
  company: string;
}

type Errors = Extract<ContactResult, { kind: "invalid" }>["fields"];

const EMPTY: FormState = { name: "", email: "", message: "", isResumeRequest: false, company: "" };

export function ContactForm() {
  const [form, setForm] = useState<FormState>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [sending, setSending] = useState(false);
  const onChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setForm((f) => ({ ...f, [name]: value }));
    setErrors((prev) => ({ ...prev, [name]: undefined }));
  };

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (sending) return;
    setSending(true);
    const result = await sendContactMessage(form);
    setSending(false);
    if (result.kind === "sent") {
      setForm(EMPTY);
      setErrors({});
      toast.success(form.isResumeRequest ? "Thanks! I'll send you my résumé." : "Message sent. I'll get back to you soon.");
    } else if (result.kind === "invalid") {
      setErrors(result.fields);
    } else {
      toast.error(result.message);
    }
  };

  return (
    <form method="post" onSubmit={onSubmit} className="space-y-5">
      <Field label="Name" htmlFor="name" error={errors.name}>
        <LineInput id="name" name="name" value={form.name} onChange={onChange} required maxLength={100} aria-invalid={!!errors.name} placeholder="Your name" />
      </Field>
      <Field label="Email" htmlFor="email" error={errors.email}>
        <LineInput id="email" name="email" type="email" value={form.email} onChange={onChange} required maxLength={254} aria-invalid={!!errors.email} placeholder="you@company.com" />
      </Field>
      <Field label="Message" htmlFor="message" error={errors.message}>
        <LineTextarea id="message" name="message" rows={5} value={form.message} onChange={onChange} required maxLength={5000} aria-invalid={!!errors.message} placeholder="What are you working on?" />
      </Field>
      {/* Honeypot: hidden from people and screen readers; bots that fill it are dropped. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor="company">Company</label>
        <input id="company" name="company" type="text" tabIndex={-1} autoComplete="off" value={form.company} onChange={onChange} />
      </div>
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
        <Button type="submit" size="sm" disabled={sending}>
          {sending ? (
            <>
              <Spinner /> Sending
            </>
          ) : form.isResumeRequest ? (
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
