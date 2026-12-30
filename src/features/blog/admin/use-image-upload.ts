"use client";

import { useCallback, useState } from "react";
import { adminBlogApi } from "@/lib/api/endpoints";
import { errorMessage } from "@/lib/api/client";
import type { UploadFolder } from "@/lib/api/types";

/** Mirror the API limits so obvious mistakes fail before the upload starts. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
export const ACCEPTED_IMAGES =
  "image/jpeg,image/png,image/webp,image/gif,image/avif";
export const ACCEPTED_VIDEOS = "video/mp4,video/webm";

/** The API decides from the bytes; this only catches the obvious cases early. */
export function precheckImage(file: File): string | null {
  if (!ACCEPTED_IMAGES.split(",").includes(file.type))
    return "Use a JPEG, PNG, WebP, GIF or AVIF image.";
  if (file.size > MAX_IMAGE_BYTES) return "Images must be 10 MB or smaller.";
  return null;
}

/** Images as above, or an MP4/WebM video up to 100 MB. */
export function precheckMedia(file: File): string | null {
  if (ACCEPTED_VIDEOS.split(",").includes(file.type)) {
    return file.size > MAX_VIDEO_BYTES ? "Videos must be 100 MB or smaller." : null;
  }
  if (!ACCEPTED_IMAGES.split(",").includes(file.type))
    return "Use a JPEG, PNG, WebP, GIF or AVIF image, or an MP4 or WebM video.";
  return precheckImage(file);
}

export function useImageUpload(
  folder: UploadFolder,
  check: (file: File) => string | null = precheckImage,
) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const upload = useCallback(
    async (file: File): Promise<string | null> => {
      const problem = check(file);
      if (problem) {
        setError(problem);
        return null;
      }
      setUploading(true);
      setError(null);
      try {
        return (await adminBlogApi.upload(file, folder)).url;
      } catch (err) {
        setError(errorMessage(err, "Upload failed"));
        return null;
      } finally {
        setUploading(false);
      }
    },
    [folder, check],
  );

  return { upload, uploading, error, clearError: () => setError(null) };
}

/** First image file in a paste or drop, if any. */
export function imageFrom(data: DataTransfer | null): File | null {
  if (!data) return null;
  return (
    Array.from(data.files).find((f) => f.type.startsWith("image/")) ?? null
  );
}
