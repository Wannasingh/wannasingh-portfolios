import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ConversationPage from "@/features/messages/conversation-page";
import { Prefetch } from "@/lib/api/prefetch";
import { queryKeys } from "@/lib/api/query-keys";
import { prefetchGet } from "@/lib/api/server";

export const metadata: Metadata = {
  title: "Conversation",
  robots: { index: false, follow: false },
};

type Props = { params: Promise<{ id: string }> };

export default async function Page({ params }: Props) {
  const { id } = await params;
  const n = Number(id);
  if (!/^\d{1,15}$/.test(id) || !Number.isSafeInteger(n) || n <= 0) notFound();
  // The header and the newest messages in one round, not one after the other.
  return (
    <Prefetch
      load={(c) =>
        Promise.all([
          prefetchGet(c, queryKeys.conversation(n), `/messages/conversations/${n}`),
          prefetchGet(c, queryKeys.thread(n), `/messages/conversations/${n}/messages`),
        ])
      }
    >
      <ConversationPage id={n} />
    </Prefetch>
  );
}
