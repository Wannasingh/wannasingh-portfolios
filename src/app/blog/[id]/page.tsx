import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { resolveImageUrl } from "@/app/lib/storage-utils";
import { publishedPost } from "@/features/blog/api.server";
import PostPage from "@/features/blog/post-page";

type Props = { params: Promise<{ id: string }> };

function parseId(raw: string): number | null {
  return /^\d{1,15}$/.test(raw) ? Number(raw) : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = parseId((await params).id);
  const post = id === null ? null : await publishedPost(id);
  if (!post) return { title: "Blog post" };
  const description = post.description ?? undefined;
  const images = post.image ? [resolveImageUrl(post.image)] : undefined;
  return {
    title: post.title,
    description,
    alternates: { canonical: `/blog/${post.id}` },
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

export default async function Page({ params }: Props) {
  const id = parseId((await params).id);
  if (id === null) notFound();
  return <PostPage id={id} />;
}
