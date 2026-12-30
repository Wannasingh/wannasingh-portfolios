import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { NextRequest } from "next/server";

const ENV = {
  CLOUDFLARE_ACCOUNT_ID: "acct123",
  CLOUDFLARE_EMAIL_TOKEN: "test-token",
  CONTACT_MAIL_FROM: "contact@wannasingh.dev",
  CONTACT_MAIL_TO: "owner@example.test",
};

const valid = { name: "Ada", email: "ada@example.com", message: "Hello there", isResumeRequest: false, company: "" };

function post(body: unknown, ip = "203.0.113.1") {
  return new NextRequest("http://localhost/api/send-email", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": ip },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

// Each test gets a fresh module, so the in-memory rate limiter starts empty.
async function route() {
  vi.resetModules();
  return (await import("@/app/api/send-email/route")).POST;
}

describe("/api/send-email", () => {
  let fetchMock: Mock;

  beforeEach(() => {
    Object.assign(process.env, ENV);
    fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    for (const k of Object.keys(ENV)) delete process.env[k];
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("sends through Cloudflare with the token, the configured addresses and the visitor as Reply-To", async () => {
    const POST = await route();
    const res = await POST(post(valid));
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.cloudflare.com/client/v4/accounts/acct123/email/sending/send");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer test-token");
    const sent = JSON.parse(init.body);
    expect(sent.from.address).toBe("contact@wannasingh.dev");
    expect(sent.to).toBe("owner@example.test");
    expect(sent.reply_to).toEqual({ address: "ada@example.com", name: "Ada" });
    expect(sent.subject).toBe("New message from Ada");
    expect(sent.text).toContain("Hello there");
  });

  it("answers 422 with field errors and sends nothing", async () => {
    const POST = await route();
    const res = await POST(post({ ...valid, email: "not-an-email", message: "" }));
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error.code).toBe("validation");
    expect(Object.keys(body.error.fields).sort()).toEqual(["email", "message"]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("drops honeypot submissions silently", async () => {
    const POST = await route();
    const res = await POST(post({ ...valid, company: "Spam Inc" }));
    expect(res.status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers 400 for a body that is not JSON", async () => {
    const POST = await route();
    expect((await POST(post("{not json"))).status).toBe(400);
  });

  it("answers 503 without the /Mail keys and never calls Cloudflare", async () => {
    delete process.env.CLOUDFLARE_EMAIL_TOKEN;
    const POST = await route();
    const res = await POST(post(valid));
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("mail_unavailable");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers 502 when Cloudflare refuses, without passing its answer on", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false, errors: [{ code: 10208, message: "restricted" }] }), { status: 403 }),
    );
    const POST = await route();
    const res = await POST(post(valid));
    expect(res.status).toBe(502);
    const text = JSON.stringify(await res.json());
    expect(text).not.toContain("restricted");
    expect(text).not.toContain("10208");
  });

  it("answers 502 when Cloudflare cannot be reached", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("network down"));
    const POST = await route();
    expect((await POST(post(valid))).status).toBe(502);
  });

  it("lets one address send 5 messages per 10 minutes, then 429", async () => {
    const POST = await route();
    for (let i = 0; i < 5; i++) expect((await POST(post(valid, "198.51.100.7"))).status).toBe(200);
    expect((await POST(post(valid, "198.51.100.7"))).status).toBe(429);
    expect((await POST(post(valid, "198.51.100.8"))).status).toBe(200);
  });
});
