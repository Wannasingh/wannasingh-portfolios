"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/features/auth/auth-context";
import type { Role } from "@/lib/api/types";
import { LoadingState } from "@/components/ui/states";
import { SkeletonPage } from "@/components/ui/skeletons";

/**
 * Renders children only for a signed-in account with `role` (admins pass "user" too).
 * `fallback` is the skeleton shown while the session is checked (defaults to a page shape).
 */
export function RequireRole({
  role,
  children,
  fallback,
}: Readonly<{ role: Role; children: React.ReactNode; fallback?: React.ReactNode }>) {
  const { status, hasRole } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const allowed = status === "authenticated" && hasRole(role);

  useEffect(() => {
    if (status === "anonymous")
      router.replace(`/login?next=${encodeURIComponent(pathname ?? "/")}`);
    else if (status === "authenticated" && !allowed) router.replace("/");
  }, [status, allowed, router, pathname]);

  if (!allowed) return <LoadingState label="Checking your session">{fallback ?? <SkeletonPage />}</LoadingState>;
  return <>{children}</>;
}

/** Login and sign-up pages: send signed-in visitors on to `next`. */
export function GuestOnly({
  next = "/account",
  children,
  fallback,
}: Readonly<{ next?: string; children: React.ReactNode; fallback?: React.ReactNode }>) {
  const { status } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === "authenticated") router.replace(next);
  }, [status, router, next]);

  if (status === "loading") return <LoadingState label="Checking your session">{fallback ?? <SkeletonPage />}</LoadingState>;
  return <>{children}</>;
}
