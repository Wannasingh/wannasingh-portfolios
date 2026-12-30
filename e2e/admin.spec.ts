import { expect, test } from "@playwright/test";
import { adminApi, guard } from "./helpers";

test("the admin signs in and opens posts and reports @responsive", async ({ page, request }) => {
  const { email, password } = await adminApi(request);
  const clean = guard(page);
  await page.goto("/login?next=/admin/blog");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).toHaveURL(/\/admin\/blog/);
  await expect(page.getByRole("heading", { name: "Posts" })).toBeVisible();
  await page.goto("/admin/blog/reports");
  await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible();
  clean();
});
