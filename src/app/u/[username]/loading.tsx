import { PageColumn } from "@/components/layout/page";
import { BackLink } from "@/components/ui/back-link";
import { LoadingState } from "@/components/ui/states";
import { UserProfileSkeleton } from "@/features/profile/user-profile-skeleton";

// Same column, back link and skeleton UserProfilePage shows while it fetches.
export default function Loading() {
  return (
    <PageColumn className="max-w-3xl">
      <BackLink href="/blog">cd ../blog</BackLink>
      <LoadingState label="Loading profile">
        <UserProfileSkeleton />
      </LoadingState>
    </PageColumn>
  );
}
