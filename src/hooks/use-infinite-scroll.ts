"use client";

import { useEffect, useRef } from "react";

/**
 * Calls `onReach` whenever the returned sentinel element scrolls within `margin` of the
 * viewport and `enabled` is true. Put the sentinel after the last item of a list.
 */
export function useInfiniteScroll<T extends Element>(
  onReach: () => void,
  enabled: boolean,
  margin = "600px",
) {
  const sentinel = useRef<T | null>(null);
  const callback = useRef(onReach);
  callback.current = onReach;

  useEffect(() => {
    const node = sentinel.current;
    if (!node || !enabled || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) callback.current();
      },
      { rootMargin: `0px 0px ${margin} 0px` },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [enabled, margin]);

  return sentinel;
}
