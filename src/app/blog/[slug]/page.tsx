import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { resolveImageUrl } from "@/app/lib/storage-utils";
import { isPostSlug } from "@/features/blog/api.server";
import PostPage from "@/features/blog/post-page";
import { ApiError } from "@/lib/api/client";
import { Prefetch } from "@/lib/api/prefetch";
import { queryKeys } from "@/lib/api/query-keys";
import { serverGet } from "@/lib/api/server";
import type { Comment, PostDetail } from "@/lib/api/types";

type Props = { params: Promise<{ slug: string }> };

/**
 * PF-30: one read of the post per request, as the reader (React `cache`): metadata, the 404
 * check and the page all share it. "unknown" (API down or slow) renders the page, which then
 * shows its own retry instead of a false 404.
 */
async function loadPost(slug: string): Promise<PostDetail | "missing" | "unknown"> {
  try {
    return await serverGet<PostDetail>(`/blog/posts/${slug}`);
  } catch (error) {
    return error instanceof ApiError && error.status === 404 ? "missing" : "unknown";
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const post = isPostSlug(slug) ? await loadPost(slug) : "missing";
  if (typeof post === "string") return { title: "Blog post", robots: { index: false } };
  const description = post.description ?? undefined;
  const images = post.image ? [resolveImageUrl(post.image)] : undefined;
  return {
    title: post.title,
    description,
    alternates: { canonical: `/blog/${post.slug}` },
    // A draft (only admins can read one) is never indexed.
    robots: post.status === "published" ? undefined : { index: false, follow: false },
    openGraph: {
      type: "article",
      title: post.title,
      description,
      publishedTime: post.published_at,
      modifiedTime: post.updated_at ?? undefined,
      authors: [post.author.name],
      section: post.category?.name,
      images,
    },
    twitter: {
      card: images ? "summary_large_image" : "summary",
      title: post.title,
      description,
      images,
    },
  };
}

// No loading.tsx for this route: a Suspense boundary would start streaming a 200 before
// notFound() runs, and a missing post must answer a real 404.
export default async function Page({ params }: Props) {
  const { slug } = await params;
  if (!isPostSlug(slug)) notFound();
  // Post and comments in parallel, not one after the other.
  const comments = serverGet<Comment[]>(`/blog/posts/${slug}/comments`).catch(() => null);
  const post = await loadPost(slug);
  if (post === "missing") notFound();
  return (
    <Prefetch
      load={async (c) => {
        if (typeof post !== "string") c.setQueryData(queryKeys.post(slug), post);
        const list = await comments;
        if (list) c.setQueryData(queryKeys.comments(slug), list);
      }}
    >
      <PostPage slug={slug} />
    </Prefetch>
  );
}
