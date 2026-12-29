import { PageColumn } from "@/components/layout/page";
import { BackLink } from "@/components/ui/back-link";
import { LoadingState } from "@/components/ui/states";
import { PostPageSkeleton } from "@/features/blog/post-page-skeleton";

// Same column, back link and skeleton PostPage shows while it fetches, so nothing moves.
export default function Loading() {
  return (
    <PageColumn>
      <BackLink href="/blog">cd ../blog</BackLink>
      <LoadingState label="Loading post">
        <PostPageSkeleton />
      </LoadingState>
    </PageColumn>
  );
}
