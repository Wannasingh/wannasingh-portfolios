"use client";

// Blog index — posts as stamps on a notebook page; the left panel shows the selected post.

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ErrorState, LoadingState } from "@/components/ui/states";
import { SplitLayout } from "@/components/layout/split-layout";
import { Notebook } from "@/features/blog/notebook";
import { PostDetails } from "@/features/blog/post-details";
import { postHref } from "@/features/blog/category-color";
import { useBlogIndex } from "@/features/blog/use-blog-index";

export default function BlogIndexPage() {
  const router = useRouter();
  const index = useBlogIndex();
  const [category, setCategory] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const posts = useMemo(() => {
    const all = index.data?.posts ?? [];
    return category === null
      ? all
      : all.filter((p) => p.category?.id === category);
  }, [index.data, category]);

  const selected = posts.find((p) => p.id === selectedId) ?? null;
  const sample = index.data?.sample ?? false;
  const open = (id: number) => {
    const post = posts.find((p) => p.id === id);
    if (sample || !post) setSelectedId(id);
    else router.push(postHref(post));
  };

  const aside = (
    <>
      <h1 className="text-[28px] font-normal leading-tight tracking-[-0.02em] text-foreground">
        Notes from the data layer
      </h1>
      <div className="space-y-3 leading-relaxed text-muted-foreground">
        <p>
          Things I learn while building products and keeping their databases
          alive — schema design, Galera, Rust, and the infrastructure in
          between.
        </p>
        <p>
          Each post is a stamp. Pick one to see the details, or shuffle the
          page.
        </p>
      </div>
      <PostDetails
        post={selected}
        stampNumber={selected ? posts.indexOf(selected) + 1 : 0}
        sample={sample}
      />
    </>
  );

  return (
    <SplitLayout aside={aside}>
      {index.status === "loading" && (
        <LoadingState label="Opening the notebook" />
      )}
      {index.status === "error" && (
        <div className="p-10">
          <ErrorState error={index.error} onRetry={index.reload} />
        </div>
      )}
      {index.status === "success" && (
        <Notebook
          posts={posts}
          categories={index.data.categories}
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
    </SplitLayout>
  );
}
