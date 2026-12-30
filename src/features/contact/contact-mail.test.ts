import { describe, expect, it } from "vitest";
import { checkContact, mailBody, mailConfig, oneLine, sendUrl, MESSAGE_MAX, NAME_MAX } from "./contact-mail";
import { clientKey, rateLimiter } from "./rate-limit";

const base = { name: "Ada Lovelace", email: "ada@example.com", message: "Hi", isResumeRequest: false };

describe("checkContact", () => {
  it("accepts a normal message and trims it", () => {
    const r = checkContact({ ...base, name: "  Ada  Lovelace ", message: "  Hi\r\nthere  " });
    expect(r).toEqual({ kind: "ok", value: { ...base, message: "Hi\nthere" } });
  });

  it("only a literal true asks for the résumé", () => {
    expect(checkContact({ ...base, isResumeRequest: "true" })).toMatchObject({ value: { isResumeRequest: false } });
    expect(checkContact({ ...base, isResumeRequest: true })).toMatchObject({ value: { isResumeRequest: true } });
  });

  it("names every missing field", () => {
    const r = checkContact({});
    expect(r.kind).toBe("invalid");
    if (r.kind === "invalid") expect(Object.keys(r.fields).sort()).toEqual(["email", "message", "name"]);
    expect(checkContact(null).kind).toBe("invalid");
    expect(checkContact("text").kind).toBe("invalid");
  });

  it("caps the name and the message", () => {
    expect(checkContact({ ...base, name: "a".repeat(NAME_MAX) }).kind).toBe("ok");
    expect(checkContact({ ...base, name: "a".repeat(NAME_MAX + 1) })).toMatchObject({ kind: "invalid", fields: { name: expect.any(String) } });
    expect(checkContact({ ...base, message: "m".repeat(MESSAGE_MAX) }).kind).toBe("ok");
    expect(checkContact({ ...base, message: "m".repeat(MESSAGE_MAX + 1) })).toMatchObject({ kind: "invalid", fields: { message: expect.any(String) } });
  });

  it.each([
    "plain",
    "a@b",
    "a@@b.com",
    "a b@c.com",
    "a@b.com\r\nBcc: x@y.com",
    "a@b.com,c@d.com",
    "<a@b.com>",
    "a@b.com\u0000",
    "ü@b.com",
    `${"a".repeat(250)}@b.com`,
  ])("refuses the address %j", (email) => {
    expect(checkContact({ ...base, email })).toMatchObject({ kind: "invalid", fields: { email: expect.any(String) } });
  });

  it.each(["a@b.co", "first.last+tag@sub.example.org", "o'neil@example.ie"])("accepts the address %j", (email) => {
    expect(checkContact({ ...base, email }).kind).toBe("ok");
  });

  it("a name can never carry a line break into the subject", () => {
    const r = checkContact({ ...base, name: "Ada\r\nBcc: evil@example.com" });
    expect(r).toMatchObject({ kind: "ok", value: { name: "Ada Bcc: evil@example.com" } });
    expect(oneLine("a\tb\u0000c\u007fd")).toBe("a b c d");
  });

  it("treats a filled honeypot as spam, whatever else is in the form", () => {
    expect(checkContact({ ...base, company: "x" })).toEqual({ kind: "spam" });
    expect(checkContact({ company: " bot " })).toEqual({ kind: "spam" });
    expect(checkContact({ ...base, company: "   " }).kind).toBe("ok");
  });
});

describe("mail request", () => {
  it("needs all four /Mail keys", () => {
    const env = { CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_EMAIL_TOKEN: "t", CONTACT_MAIL_FROM: "f@x.dev", CONTACT_MAIL_TO: "t@x.dev" };
    expect(mailConfig(env as NodeJS.ProcessEnv)).toEqual({ accountId: "a", token: "t", from: "f@x.dev", to: "t@x.dev" });
    for (const key of Object.keys(env)) {
      expect(mailConfig({ ...env, [key]: " " } as NodeJS.ProcessEnv)).toBeNull();
    }
  });

  it("escapes the account id in the URL", () => {
    expect(sendUrl("a/b")).toBe("https://api.cloudflare.com/client/v4/accounts/a%2Fb/email/sending/send");
  });

  it("names a résumé request in the subject and the body", () => {
    const body = mailBody({ ...base, isResumeRequest: true }, { from: "f@x.dev", to: "t@x.dev" });
    expect(body.subject).toBe("Résumé request from Ada Lovelace");
    expect(body.text).toContain("Résumé requested: yes");
    expect(body.reply_to).toEqual({ address: "ada@example.com", name: "Ada Lovelace" });
    expect(body.from).toEqual({ address: "f@x.dev", name: "wannasingh.dev contact form" });
  });
});

describe("rate limit", () => {
  it("allows the limit per window, per key, and resets after the window", () => {
    const limiter = rateLimiter(2, 1000);
    expect(limiter.allow("a", 0)).toBe(true);
    expect(limiter.allow("a", 10)).toBe(true);
    expect(limiter.allow("a", 20)).toBe(false);
    expect(limiter.allow("b", 20)).toBe(true);
    expect(limiter.allow("a", 1000)).toBe(true);
  });

  it("never grows past its key budget", () => {
    const limiter = rateLimiter(1, 1000, 3);
    for (const k of ["a", "b", "c", "d", "e"]) expect(limiter.allow(k, 0)).toBe(true);
  });

  it("prefers Cloudflare's client address", () => {
    expect(clientKey(new Headers({ "cf-connecting-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" }))).toBe("1.1.1.1");
    expect(clientKey(new Headers({ "x-real-ip": "3.3.3.3" }))).toBe("3.3.3.3");
    expect(clientKey(new Headers({ "x-forwarded-for": "4.4.4.4, 5.5.5.5" }))).toBe("4.4.4.4");
    expect(clientKey(new Headers())).toBe("unknown");
  });
});
