import { PageColumn, PageHeader } from "@/components/layout/page";
import { LoadingState } from "@/components/ui/states";
import { InboxSkeleton } from "@/features/messages/messages-skeleton";

// Same header and rows InboxPage shows while it fetches.
export default function Loading() {
  return (
    <PageColumn>
      <PageHeader
        label="~/messages"
        title="Messages"
        subtitle="Private conversations with other readers."
      />
      <LoadingState label="Loading conversations">
        <InboxSkeleton />
      </LoadingState>
    </PageColumn>
  );
}
