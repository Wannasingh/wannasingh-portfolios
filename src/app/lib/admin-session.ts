// Server-only: who may use the legacy /admin pages and the db-gateway writes.
// PF-15: the site's normal sign-in (Rust API session cookie `wsh_session`) with the Admin
// role is the way in. The API checks the token and reads the role from the database, so a
// demoted admin loses access on the next request. The old `session` cookie (admin_emails
// passwords) is still honoured so nothing breaks mid-migration.

import { verifyJWT } from "./auth-utils";

export interface AdminIdentity {
  email: string;
}

interface CookieReader {
  get(name: string): { value: string } | undefined;
}

function backendUrl(): string {
  return (process.env.BACKEND_URL || "http://127.0.0.1:8080").replace(
    /\/+$/,
    "",
  );
}

export async function adminFromCookies(
  cookies: CookieReader,
): Promise<AdminIdentity | null> {
  const legacy = cookies.get("session")?.value;
  if (legacy) {
    const payload = verifyJWT(legacy);
    if (payload?.email) return { email: payload.email };
  }

  const session = cookies.get("wsh_session")?.value;
  if (!session) return null;
  try {
    const res = await fetch(`${backendUrl()}/api/v1/auth/me`, {
      headers: { cookie: `wsh_session=${session}` },
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as {
      user?: { email?: string; role?: string };
    };
    return body.user?.role === "admin" && body.user.email
      ? { email: body.user.email }
      : null;
  } catch {
    return null;
  }
}

/** Same check from a raw Cookie header (server components). */
export async function adminFromCookieHeader(
  header: string,
): Promise<AdminIdentity | null> {
  const jar = new Map<string, string>();
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0) jar.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
  }
  return adminFromCookies({
    get: (name) => {
      const value = jar.get(name);
      return value === undefined ? undefined : { value };
    },
  });
}
