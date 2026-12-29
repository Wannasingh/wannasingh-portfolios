import { expect, test } from "@playwright/test";
import { adminApi, createPost, guard, signUp, uid } from "./helpers";

test("a reader signs up, likes and comments in Markdown; counts come from the database", async ({
  page,
  playwright,
  baseURL,
}) => {
  const admin = await playwright.request.newContext({ baseURL });
  await adminApi(admin);
  const tag = uid();
  const post = await createPost(admin, `E2E post ${tag}`, "## Hello\n\nA post from the E2E suite.");

  const clean = guard(page);
  await signUp(page, tag);
  await page.goto(`/blog/${post.slug}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`E2E post ${tag}`);

  await page.getByRole("button", { name: "like post" }).click();
  await expect(page.getByRole("button", { name: "Remove like post" })).toBeVisible();

  // Markdown renders; raw HTML stays text and never runs (guard fails on any dialog).
  const composer = page.getByRole("textbox", { name: "Join the conversation…" });
  await composer.fill("**bold words** <script>alert('xss')</script> <img src=x onerror=alert(1)>");
  await page.getByRole("button", { name: /^post$/ }).click();
  await expect(page.locator("strong", { hasText: "bold words" })).toBeVisible();
  await expect(page.locator("main script")).toHaveCount(0);
  await expect(page.locator("main img[src='x']")).toHaveCount(0);

  // Reload: what the page shows is what the database stored.
  await page.reload();
  await expect(page.getByRole("button", { name: "Remove like post" })).toBeVisible();
  await expect(page.getByText(/1 comment/i).first()).toBeVisible();
  const detail = await (await admin.get(`/api/v1/blog/posts/${post.slug}`)).json();
  expect(detail.like_count).toBe(1);
  expect(detail.comment_count).toBe(1);

  clean();
  await admin.delete(`/api/v1/admin/blog/posts/${post.id}`);
  await admin.dispose();
});

test("readers are sent away from the admin screens", async ({ page }) => {
  await signUp(page, uid());
  await page.goto("/admin/blog");
  await expect(page).toHaveURL(/\/$/);
});
