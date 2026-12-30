// Image helpers shared by the legacy admin pages and the site.
// PF-15: every upload goes to the Rust API (`POST /api/v1/admin/uploads`), which stores it in
// this environment's private R2 bucket and returns a same-origin `/media/...` path. The old
// public `portfolio` bucket and media.wannasingh.dev are gone.

import { adminBlogApi } from "@/lib/api/endpoints";
import type { UploadFolder } from "@/lib/api/types";

/** Maps the folder names the legacy admin pages use onto the API's upload folders. */
function uploadFolder(folder: string): UploadFolder {
  if (folder === "profile" || folder === "avatars") return "avatars";
  if (folder === "blog") return "blog";
  return "projects";
}

/** Uploads an image (admins only) and returns its `/media/...` path. */
export async function uploadImage(
  file: File,
  folder: string = "projects",
): Promise<string> {
  const result = await adminBlogApi.upload(file, uploadFolder(folder));
  return result.url;
}

/**
 * Kept for the legacy admin pages. Uploaded files are removed by the API once nothing
 * references them, so there is nothing to do from the browser.
 */
export async function deleteImage(imageUrl: string): Promise<void> {
  void imageUrl;
}

/**
 * Turns an image value from the database into a URL the browser can load: API uploads
 * (`/media/...`), files shipped with the site (`/assets`, `/images`) and absolute URLs.
 */
export function resolveImageUrl(
  url: string | undefined | null,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _folder?: string,
): string {
  if (!url) return "";
  if (url.startsWith("http://") || url.startsWith("https://")) return url;
  return `/${url.replace(/^\/+/, "")}`;
}
