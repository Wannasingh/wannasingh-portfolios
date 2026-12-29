import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { resolveImageUrl } from "@/app/lib/storage-utils";
import {
  isPostSlug,
  postExists,
  publishedPost,
} from "@/features/blog/api.server";
import PostPage from "@/features/blog/post-page";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const post = isPostSlug(slug) ? await publishedPost(slug) : null;
  if (!post) return { title: "Blog post", robots: { index: false } };
  const description = post.description ?? undefined;
  const images = post.image ? [resolveImageUrl(post.image)] : undefined;
  return {
    title: post.title,
    description,
    alternates: { canonical: `/blog/${post.slug}` },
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
// notFound() runs, and a missing post must answer a real 404. PostPage shows its own
// skeleton while it loads the post.
export default async function Page({ params }: Props) {
  const { slug } = await params;
  if (!isPostSlug(slug)) notFound();
  const session = (await cookies()).get("wsh_session")?.value;
  if ((await postExists(slug, session)) === "missing") notFound();
  return <PostPage slug={slug} />;
}
