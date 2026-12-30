import { PageColumn, PageHeader } from "@/components/layout/page";
import { LoadingState } from "@/components/ui/states";
import { NotificationsSkeleton } from "@/features/notifications/notifications-skeleton";

// Same header and rows NotificationsPage shows while it fetches.
export default function Loading() {
  return (
    <PageColumn>
      <PageHeader
        label="~/notifications"
        title="Notifications"
        subtitle="Comments, replies, likes and reposts on your posts and comments."
      />
      <LoadingState label="Loading notifications">
        <NotificationsSkeleton />
      </LoadingState>
    </PageColumn>
  );
}
