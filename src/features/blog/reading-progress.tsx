"use client";

import { useEffect, useState } from "react";

/** Hairline at the top of the window showing how far through the article the reader is. */
export function ReadingProgress({
  target,
}: Readonly<{ target: React.RefObject<HTMLElement | null> }>) {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    function update() {
      const el = target.current;
      if (!el) return;
      const { top, height } = el.getBoundingClientRect();
      const total = height - window.innerHeight;
      setProgress(total <= 0 ? 1 : Math.min(1, Math.max(0, -top / total)));
    }
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [target]);

  return (
    <div
      aria-hidden
      className="fixed inset-x-0 top-0 z-40 h-px origin-left bg-foreground/70 transition-transform duration-150 motion-reduce:transition-none"
      style={{ transform: `scaleX(${progress})` }}
    />
  );
}
