"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, MoveRight } from "lucide-react";
import { blogApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import type { Category, PostSummary } from "@/lib/api/types";
import { SAMPLE_CATEGORIES, SAMPLE_POSTS } from "@/lib/api/sample-posts";
import { SidebarPanel } from "@/components/shell/sidebar-panel";
import { Notebook } from "@/components/blog/notebook";
import { ErrorState, LoadingState, formatDate } from "@/components/blog/states";

const DEV = process.env.NODE_ENV !== "production";

type Load =
  | { state: "loading" }
  | { state: "ready"; posts: PostSummary[]; categories: Category[]; sample: boolean }
  | { state: "error"; error: unknown };

function useBlogIndex(): [Load, () => void] {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const fetchAll = useCallback(async () => {
    setLoad({ state: "loading" });
    try {
      const [page, categories] = await Promise.all([blogApi.posts({ limit: 48 }), blogApi.categories()]);
      setLoad({ state: "ready", posts: page.items, categories, sample: false });
    } catch (error) {
      // In `next dev` without the Rust API, show sample stamps so the design can be reviewed.
      if (DEV && error instanceof ApiError && error.unreachable) {
        setLoad({ state: "ready", posts: SAMPLE_POSTS, categories: SAMPLE_CATEGORIES, sample: true });
      } else {
        setLoad({ state: "error", error });
      }
    }
  }, []);
  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);
  return [load, fetchAll];
}

function readingTime(text: string | null | undefined): string {
  const words = (text ?? "").trim().split(/\s+/).filter(Boolean).length;
  return words === 0 ? "—" : `${Math.max(1, Math.round(words / 220))} min`;
}

function DetailRow({ label, children }: Readonly<{ label: string; children: React.ReactNode }>) {
  return (
    <div className="grid grid-cols-[6.5rem_1fr] gap-3 border-t border-sidebar-border py-2">
      <dt className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground/80">{label}</dt>
      <dd className="font-mono text-[11px] uppercase tracking-wide text-sidebar-foreground">{children}</dd>
    </div>
  );
}

export default function BlogIndexPage() {
  const router = useRouter();
  const [load, retry] = useBlogIndex();
  const [category, setCategory] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const posts = useMemo(() => {
    if (load.state !== "ready") return [];
    return category === null ? load.posts : load.posts.filter((p) => p.category?.id === category);
  }, [load, category]);

  const selected = posts.find((p) => p.id === selectedId) ?? null;
  const sample = load.state === "ready" && load.sample;
  const open = (id: number) => (sample ? setSelectedId(id) : router.push(`/blog/${id}`));

  return (
    <>
      <SidebarPanel>
        <div className="border-t border-sidebar-border pt-6">
          <h1 className="text-[28px] font-normal leading-tight tracking-[-0.02em] text-sidebar-foreground">
            Notes from the data layer
          </h1>
          <div className="mt-5 space-y-3 leading-relaxed text-muted-foreground">
            <p>
              Things I learn while building products and keeping their databases alive — schema design, Galera,
              Rust, and the infrastructure in between.
            </p>
            <p>Each post is a stamp. Pick one to see the details, or shuffle the page.</p>
          </div>

          {selected ? (
            <div className="mt-8">
              <p className="mb-3 text-[12px] text-muted-foreground">
                Selected{" "}
                <span className="rounded-sm bg-sidebar-accent px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-sidebar-foreground">
                  {selected.category?.name ?? "Notes"}
                </span>
              </p>
              <p className="mb-3 text-[15px] leading-snug text-sidebar-foreground">{selected.title}</p>
              {selected.description && <p className="mb-4 text-muted-foreground">{selected.description}</p>}
              <dl>
                <DetailRow label="Published">{formatDate(selected.published_at)}</DetailRow>
                <DetailRow label="Author">{selected.author.name}</DetailRow>
                <DetailRow label="Category">{selected.category?.name ?? "—"}</DetailRow>
                <DetailRow label="Reading">{readingTime(selected.description)}</DetailRow>
                <DetailRow label="Stamp no.">{String(posts.indexOf(selected) + 1).padStart(2, "0")}</DetailRow>
              </dl>
              {sample ? (
                <p className="mt-5 font-mono text-[11px] text-muted-foreground">sample post — the reader opens once the API is up</p>
              ) : (
                <Link
                  href={`/blog/${selected.id}`}
                  className="mt-5 inline-flex items-center gap-1.5 text-sidebar-foreground hover:underline"
                >
                  Read the post <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>
          ) : (
            <p className="mt-10 flex items-center gap-2 font-mono text-[12px] text-muted-foreground">
              select a stamp to see the details <MoveRight className="h-3.5 w-3.5" />
            </p>
          )}
        </div>
      </SidebarPanel>

      <div className="flex flex-1 flex-col">
        {load.state === "loading" && <LoadingState label="Opening the notebook" />}
        {load.state === "error" && (
          <div className="p-10">
            <ErrorState error={load.error} onRetry={retry} />
          </div>
        )}
        {load.state === "ready" && (
          <Notebook
            posts={posts}
            categories={load.categories}
            activeCategory={category}
            onCategory={(id) => {
              setCategory(id);
              setSelectedId(null);
            }}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onOpen={open}
            sample={sample}
          />
        )}
      </div>
    </>
  );
}
