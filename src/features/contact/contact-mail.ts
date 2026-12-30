// PF-29: checks a contact-form submission and builds the Cloudflare Email Sending request.
// Pure functions only (no I/O), so every rule is unit-tested.

export const NAME_MAX = 100;
export const MESSAGE_MAX = 5000;
export const EMAIL_MAX = 254;

export interface ContactMessage {
  name: string;
  email: string;
  message: string;
  isResumeRequest: boolean;
}

export type FieldErrors = Partial<Record<"name" | "email" | "message", string>>;

export type ContactCheck =
  | { kind: "ok"; value: ContactMessage }
  | { kind: "spam" }
  | { kind: "invalid"; fields: FieldErrors };

// Printable ASCII only (Cloudflare's address pattern), one @, a dot in the domain, and none of
// the characters that could start a second address or a header.
const EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
const CONTROL = /[\u0000-\u001f\u007f]/g;

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** One line: control characters (CR/LF included) become spaces, runs of spaces collapse. */
export function oneLine(value: string): string {
  return value.replace(CONTROL, " ").replace(/\s+/g, " ").trim();
}

export function checkContact(body: unknown): ContactCheck {
  const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  // Honeypot: a field people never see. Anything in it means a bot filled the form.
  if (text(input.company).trim() !== "") return { kind: "spam" };

  const name = oneLine(text(input.name));
  const email = text(input.email).trim();
  const message = text(input.message).replace(/\r\n?/g, "\n").trim();
  const fields: FieldErrors = {};

  if (!name) fields.name = "Please tell me your name.";
  else if (name.length > NAME_MAX) fields.name = `At most ${NAME_MAX} characters.`;

  if (!email) fields.email = "Please add your e-mail so I can reply.";
  else if (email.length > EMAIL_MAX || !EMAIL.test(email)) fields.email = "That e-mail address doesn't look right.";

  if (!message) fields.message = "Please write a message.";
  else if (message.length > MESSAGE_MAX) fields.message = `At most ${MESSAGE_MAX} characters.`;

  if (Object.keys(fields).length > 0) return { kind: "invalid", fields };
  return { kind: "ok", value: { name, email, message, isResumeRequest: input.isResumeRequest === true } };
}

export interface MailConfig {
  accountId: string;
  token: string;
  from: string;
  to: string;
}

/** Reads the /Mail folder of Infisical; null when any key is missing. */
export function mailConfig(env: NodeJS.ProcessEnv = process.env): MailConfig | null {
  const accountId = env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const token = env.CLOUDFLARE_EMAIL_TOKEN?.trim();
  const from = env.CONTACT_MAIL_FROM?.trim();
  const to = env.CONTACT_MAIL_TO?.trim();
  if (!accountId || !token || !from || !to) return null;
  return { accountId, token, from, to };
}

export function sendUrl(accountId: string): string {
  return `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/email/sending/send`;
}

/** Body for POST /accounts/{id}/email/sending/send. Replying in the inbox answers the visitor. */
export function mailBody(msg: ContactMessage, config: Pick<MailConfig, "from" | "to">) {
  const subject = msg.isResumeRequest
    ? `Résumé request from ${msg.name}`
    : `New message from ${msg.name}`;
  const text = [
    `Name: ${msg.name}`,
    `E-mail: ${msg.email}`,
    `Résumé requested: ${msg.isResumeRequest ? "yes" : "no"}`,
    "",
    msg.message,
    "",
    "Sent from the contact form on wannasingh.dev. Reply to answer them directly.",
  ].join("\n");
  return {
    from: { address: config.from, name: "wannasingh.dev contact form" },
    to: config.to,
    reply_to: { address: msg.email, name: msg.name },
    subject,
    text,
  };
}
