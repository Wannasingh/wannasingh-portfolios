import { expect, test } from "@playwright/test";
import { guard } from "./helpers";

test.describe("public pages", () => {
  for (const path of ["/", "/blog", "/login", "/signup"]) {
    test(`${path} loads without errors @responsive`, async ({ page }) => {
      const clean = guard(page);
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
      await expect(page.locator("h1").first()).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, "no horizontal scrolling").toBeLessThanOrEqual(1);
      clean();
    });
  }

  test("every page sends the security headers", async ({ page }) => {
    const res = await page.goto("/");
    const h = res!.headers();
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBeTruthy();
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["content-security-policy"]).toContain("object-src 'none'");
    expect(h["x-powered-by"]).toBeUndefined();
  });

  test("auth pages are private to the browser", async ({ page }) => {
    const res = await page.goto("/login");
    const h = res!.headers();
    expect(h["cache-control"]).toContain("no-store");
    expect(h["x-robots-tag"] ?? (await page.locator('meta[name="robots"]').getAttribute("content"))).toContain(
      "noindex",
    );
  });

  test("admin pages send signed-out visitors to the login", async ({ page }) => {
    await page.goto("/admin/blog");
    await expect(page).toHaveURL(/\/login/);
  });

  test("an unknown post is a real 404", async ({ request }) => {
    const res = await request.get("/blog/no-such-post-00000000");
    expect(res.status()).toBe(404);
  });

  test("the API refuses anonymous writes", async ({ request }) => {
    const res = await request.post("/api/v1/admin/blog/posts", { data: {} });
    expect(res.status()).toBe(401);
    expect((await res.json()).error.code).toBe("unauthenticated");
  });
});
