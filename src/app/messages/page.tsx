import type { Metadata } from "next";
import InboxPage from "@/features/messages/inbox-page";
import { Prefetch } from "@/lib/api/prefetch";
import { queryKeys } from "@/lib/api/query-keys";
import { prefetchCursor } from "@/lib/api/server";

export const metadata: Metadata = {
  title: "Messages",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <Prefetch load={(c) => prefetchCursor(c, queryKeys.conversations, "/messages/conversations")}>
      <InboxPage />
    </Prefetch>
  );
}
