"use client";

import Link from "next/link";
import { useState } from "react";
import { resolveImageUrl } from "@/app/lib/storage-utils";
import { Row } from "@/components/home/section";

export interface WorkItem {
  id: string;
  title: string;
  role: string;
  year: string;
  image: string | null;
}

/** Project rows; hovering a row floats its screenshot next to the cursor (desktop only). */
export function WorkTable({ items }: Readonly<{ items: WorkItem[] }>) {
  const [hovered, setHovered] = useState<WorkItem | null>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const preview = hovered?.image ? resolveImageUrl(hovered.image) : "";

  return (
    <div
      className="relative"
      onMouseMove={(e) => setPos({ x: e.clientX, y: e.clientY })}
      onMouseLeave={() => setHovered(null)}
    >
      {items.map((item) => (
        <Link
          key={item.id}
          href={`/portfolio#${item.id}`}
          onMouseEnter={() => setHovered(item)}
          className="block transition-colors hover:[&_span]:text-foreground"
        >
          <Row cells={[item.title, item.role, item.year]} />
        </Link>
      ))}

      {preview && (
        <div
          className="pointer-events-none fixed z-50 hidden w-64 overflow-hidden rounded-md border border-border bg-card shadow-2xl md:block"
          style={{ left: pos.x + 24, top: pos.y - 80 }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- remote project screenshots through the media proxy */}
          <img src={preview} alt={hovered?.title ?? ""} className="aspect-video w-full object-cover" />
        </div>
      )}
    </div>
  );
}
