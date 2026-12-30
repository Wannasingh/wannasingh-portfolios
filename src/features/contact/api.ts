// PF-29: the contact form's one call. Answers with what happened, so the form can show it.

export interface ContactPayload {
  name: string;
  email: string;
  message: string;
  isResumeRequest: boolean;
  /** Honeypot: hidden from people, left empty. */
  company: string;
}

export type ContactResult =
  | { kind: "sent" }
  | { kind: "invalid"; fields: Partial<Record<"name" | "email" | "message", string>> }
  | { kind: "failed"; message: string };

const FALLBACK = "Your message couldn't be sent. Please try again later.";

export async function sendContactMessage(payload: ContactPayload): Promise<ContactResult> {
  let res: Response;
  try {
    res = await fetch("/api/send-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    return { kind: "failed", message: FALLBACK };
  }
  if (res.ok) return { kind: "sent" };
  const body = (await res.json().catch(() => null)) as {
    error?: { message?: string; fields?: Partial<Record<"name" | "email" | "message", string>> };
  } | null;
  if (res.status === 422 && body?.error?.fields) return { kind: "invalid", fields: body.error.fields };
  return { kind: "failed", message: body?.error?.message ?? FALLBACK };
}
