import { expect, type APIRequestContext, type Page } from "@playwright/test";

export const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Fails the test on any uncaught page error or alert/confirm/prompt (a sign of injected script). */
export function guard(page: Page) {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("dialog", async (d) => {
    problems.push(`dialog: ${d.type()} ${d.message()}`);
    await d.dismiss();
  });
  return () => expect(problems, problems.join("\n")).toEqual([]);
}

/** Signs in through the API as the CI admin (created by Jenkins in the throwaway database). */
export async function adminApi(request: APIRequestContext) {
  const email = process.env.E2E_ADMIN_EMAIL;
  const password = process.env.E2E_ADMIN_PASSWORD;
  if (!email || !password) throw new Error("E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD are not set");
  const res = await request.post("/api/v1/auth/login", { data: { email, password } });
  expect(res.status(), await res.text()).toBe(200);
  return { email, password };
}

export async function createPost(request: APIRequestContext, title: string, content: string) {
  const res = await request.post("/api/v1/admin/blog/posts", {
    data: {
      title,
      description: "Written by the E2E suite.",
      content,
      media: [],
      status: "published",
      category_id: null,
      series_id: null,
      series_position: null,
      featured: false,
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()) as { id: number; slug: string };
}

export async function signUp(page: Page, tag: string) {
  const username = `e2e_${tag}`.slice(0, 30);
  await page.goto("/signup");
  await page.getByLabel("Name", { exact: true }).fill(`E2E ${tag}`);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Email", { exact: true }).fill(`${username}@example.test`);
  await page.getByLabel("Password", { exact: true }).fill(`pw-${tag}-0123456789`);
  await page.getByRole("button", { name: /create account/i }).click();
  await expect(page).not.toHaveURL(/\/signup/);
  return username;
}
