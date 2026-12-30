import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ConversationPage from "@/features/messages/conversation-page";

export const metadata: Metadata = {
  title: "Conversation",
  robots: { index: false, follow: false },
};

type Props = { params: Promise<{ id: string }> };

export default async function Page({ params }: Props) {
  const { id } = await params;
  const n = Number(id);
  if (!/^\d{1,15}$/.test(id) || !Number.isSafeInteger(n) || n <= 0) notFound();
  return <ConversationPage id={n} />;
}
