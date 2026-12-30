"use client";

// PF-30: a Link for pages that render on the server with their data (a post, a conversation).
//
// - Intent prefetch: when the pointer, a touch or keyboard focus reaches the link, the whole
//   page (data included) is fetched into the router cache, so the click usually lands on a
//   finished page. Nothing is fetched just for scrolling past a link, which keeps the API calm.
// - Pending feedback: while a click is still loading, a thin bar runs along the top of the
//   screen (after 150 ms, so a fast navigation shows nothing).

import Link, { useLinkStatus } from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useRef, type ComponentProps } from "react";
import type { PrefetchOptions } from "next/dist/shared/lib/app-router-context.shared-runtime";

// PrefetchKind.FULL; the enum lives in an internal module, its value is the string "full".
const FULL = { kind: "full" } as unknown as PrefetchOptions;

type Props = Omit<ComponentProps<typeof Link>, "prefetch"> & { href: string };

export function PrefetchLink({ href, children, onPointerEnter, onFocus, onTouchStart, ...rest }: Props) {
  const router = useRouter();
  const done = useRef(false);
  const prefetch = useCallback(() => {
    if (done.current) return;
    done.current = true;
    router.prefetch(href, FULL);
  }, [router, href]);

  return (
    <Link
      href={href}
      prefetch={false}
      onPointerEnter={(e) => {
        prefetch();
        onPointerEnter?.(e);
      }}
      onFocus={(e) => {
        prefetch();
        onFocus?.(e);
      }}
      onTouchStart={(e) => {
        prefetch();
        onTouchStart?.(e);
      }}
      {...rest}
    >
      {children}
      <NavigationPending />
    </Link>
  );
}

/** Shown only for the link being followed, while its page loads. */
function NavigationPending() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <span
      role="progressbar"
      aria-label="Loading page"
      className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 origin-left animate-in fade-in-0 slide-in-from-left-full bg-primary delay-150 duration-700 fill-mode-both"
    />
  );
}
