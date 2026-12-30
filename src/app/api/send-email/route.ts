import { NextRequest, NextResponse } from "next/server";
import { checkContact, mailBody, mailConfig, sendUrl } from "@/features/contact/contact-mail";
import { clientKey, rateLimiter } from "@/features/contact/rate-limit";

// PF-29: the contact form sends through Cloudflare Email Sending (REST). The token lives in the
// Infisical folder /Mail, which only the Next.js container receives.
export const runtime = "nodejs";

const limiter = rateLimiter(5, 10 * 60 * 1000);

function fail(status: number, code: string, message: string, fields?: Record<string, string>) {
  return NextResponse.json(
    { error: { code, message, ...(fields ? { fields } : {}) } },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function ok() {
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  if (!limiter.allow(clientKey(request.headers))) {
    return fail(429, "rate_limited", "Too many messages. Please try again in a few minutes.");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail(400, "bad_request", "The request body must be JSON.");
  }

  const check = checkContact(body);
  if (check.kind === "spam") return ok(); // look the same as a real send; send nothing
  if (check.kind === "invalid") {
    return fail(422, "validation", "Please check the highlighted fields.", check.fields);
  }

  const config = mailConfig();
  if (!config) {
    console.error("contact mail: the /Mail keys are missing in this environment");
    return fail(503, "mail_unavailable", "Messages can't be sent right now. Please e-mail me directly.");
  }

  try {
    const res = await fetch(sendUrl(config.accountId), {
      method: "POST",
      headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(mailBody(check.value, config)),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (!res.ok) {
      const detail = (await res.json().catch(() => null)) as { errors?: { code?: number }[] } | null;
      const codes = detail?.errors?.map((e) => e.code).join(",") ?? "";
      console.error(`contact mail: Cloudflare answered ${res.status} ${codes}`);
      return fail(502, "mail_failed", "Your message couldn't be sent. Please try again later.");
    }
    return ok();
  } catch (error) {
    console.error("contact mail: request to Cloudflare failed:", error instanceof Error ? error.name : "unknown");
    return fail(502, "mail_failed", "Your message couldn't be sent. Please try again later.");
  }
}
