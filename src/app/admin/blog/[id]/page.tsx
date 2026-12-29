import { notFound } from "next/navigation";
import PostEditorPage from "@/features/blog/admin/post-editor-page";

export default async function Page({
  params,
}: Readonly<{ params: Promise<{ id: string }> }>) {
  const { id } = await params;
  if (!/^\d{1,15}$/.test(id)) notFound();
  return <PostEditorPage id={Number(id)} />;
}
