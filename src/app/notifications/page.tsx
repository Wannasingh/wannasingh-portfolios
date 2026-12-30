import type { Metadata } from "next";
import NotificationsPage from "@/features/notifications/notifications-page";
import { Prefetch } from "@/lib/api/prefetch";
import { queryKeys } from "@/lib/api/query-keys";
import { prefetchCursor } from "@/lib/api/server";

export const metadata: Metadata = {
  title: "Notifications",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <Prefetch load={(c) => prefetchCursor(c, queryKeys.notifications, "/notifications")}>
      <NotificationsPage />
    </Prefetch>
  );
}
