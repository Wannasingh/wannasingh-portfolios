// Server-side base URL of the Rust API (no trailing slash). The browser never calls it
// directly: it goes through the Next.js `/api/v1/*` rewrite.

import { trimTrailing } from "@/lib/format";

export function backendUrl(): string {
  return trimTrailing(process.env.BACKEND_URL || "http://127.0.0.1:8080", "/");
}
