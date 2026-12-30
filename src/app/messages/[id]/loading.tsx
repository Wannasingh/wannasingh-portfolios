import { PageColumn } from "@/components/layout/page";
import { BackLink } from "@/components/ui/back-link";
import { LoadingState } from "@/components/ui/states";
import { ThreadSkeleton } from "@/features/messages/messages-skeleton";

// Same column, back link and thread skeleton ConversationPage shows while it fetches.
export default function Loading() {
  return (
    <PageColumn className="max-w-2xl">
      <BackLink href="/messages">cd ../messages</BackLink>
      <div className="pt-10">
        <LoadingState label="Loading conversation">
          <ThreadSkeleton />
        </LoadingState>
      </div>
    </PageColumn>
  );
}
