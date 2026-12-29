"use client";

import { useSearchParams } from "next/navigation";

/** `?next=` when it is a same-site path, else `fallback`. Mirrors the backend's check. */
export function useNextPath(fallback = "/account"): string {
  const next = useSearchParams().get("next");
  if (
    !next ||
    !next.startsWith("/") ||
    next.startsWith("//") ||
    next.startsWith("/\\")
  )
    return fallback;
  return next;
}
