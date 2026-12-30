"use client";

// PF-25: /u/<username> — a person's public profile and the posts they reposted, newest
// repost first, as an endless list (keyset pages from the API).

import { useQuery } from "@tanstack/react-query";
import { Repeat2 } from "lucide-react";
import { BackLink } from "@/components/ui/back-link";
import { PageColumn } from "@/components/layout/page";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { UserProfileSkeleton } from "@/features/profile/user-profile-skeleton";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useCursorQuery } from "@/hooks/use-cursor-query";
import { queryKeys } from "@/lib/api/query-keys";
import { useInfiniteScroll } from "@/hooks/use-infinite-scroll";
import { ApiError } from "@/lib/api/client";
import { userApi } from "@/lib/api/endpoints";
import type { UserProfile } from "@/lib/api/types";
import { formatMonthYear, formatRelative, plural } from "@/lib/format";
import {
  PostFeedItem,
  PostFeedItemSkeleton,
} from "@/features/blog/post-feed-item";
import { MessageButton } from "@/features/messages/message-button";

export default function UserProfilePage({
  username,
}: Readonly<{ username: string }>) {
  // Profile and first reposts arrive with the page (server prefetch, in parallel).
  const profile = useQuery({
    queryKey: queryKeys.user(username),
    queryFn: () => userApi.profile(username),
  });
  return (
    <PageColumn className="max-w-3xl">
      <BackLink href="/blog">cd ../blog</BackLink>
      {profile.isPending && !profile.isError && (
        <LoadingState label="Loading profile">
          <UserProfileSkeleton />
        </LoadingState>
      )}
      {profile.isError &&
        !profile.data &&
        (profile.error instanceof ApiError && profile.error.status === 404 ? (
          <EmptyState
            className="pt-16"
            title="No such person."
            hint="The link may be wrong."
          />
        ) : (
          <div className="pt-16">
            <ErrorState error={profile.error} onRetry={() => void profile.refetch()} />
          </div>
        ))}
      {profile.data && <Profile profile={profile.data} />}
    </PageColumn>
  );
}

function Profile({ profile }: Readonly<{ profile: UserProfile }>) {
  const { items, status, loadMore, reload } = useCursorQuery(
    queryKeys.reposts(profile.username),
    (cursor, signal) => userApi.reposts(profile.username, cursor, signal),
  );
  const sentinel = useInfiniteScroll<HTMLDivElement>(
    loadMore,
    status === "idle",
  );

  return (
    <>
      <header className="flex items-center gap-5 pb-10 pt-12 sm:pt-16">
        <UserAvatar
          src={profile.profile_pic}
          name={profile.name}
          className="h-16 w-16"
        />
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-2 text-[22px] font-normal text-foreground">
            {profile.name}
            {profile.role === "admin" && <Badge variant="tag">author</Badge>}
          </h1>
          <p className="font-mono text-[12px] text-muted-foreground">
            @{profile.username} · joined {formatMonthYear(profile.joined_at)} ·{" "}
            {plural(profile.repost_count, "repost")}
          </p>
          {profile.bio && (
            <p className="mt-3 max-w-xl text-[13px] leading-relaxed text-muted-foreground">
              {profile.bio}
            </p>
          )}
        </div>
        <div className="shrink-0 self-start pt-1">
          <MessageButton username={profile.username} />
        </div>
      </header>

      <section
        aria-label="Reposts"
        aria-busy={status === "loading" || status === "loading-more"}
      >
        <h2 className="flex items-center gap-2 border-b border-dashed border-border pb-3 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
          <Repeat2 className="h-3.5 w-3.5" aria-hidden /> Reposted
        </h2>
        <ul className="divide-y divide-dashed divide-border">
          {items.map((item) => (
            <li key={item.post.id}>
              <p className="pt-5 font-mono text-[11px] text-muted-foreground">
                reposted {formatRelative(item.reposted_at)}
              </p>
              <div className="-mt-4">
                <PostFeedItem post={item.post} />
              </div>
            </li>
          ))}
          {(status === "loading" || status === "loading-more") &&
            Array.from({ length: 2 }, (_, i) => (
              <li key={`skeleton-${i}`}>
                <PostFeedItemSkeleton />
              </li>
            ))}
        </ul>
        {status === "done" && items.length === 0 && (
          <EmptyState className="py-16" title="Nothing reposted yet." />
        )}
        {status === "error" && (
          <div className="py-8">
            <ErrorState error={null} onRetry={reload} />
          </div>
        )}
        {status === "idle" && (
          <div ref={sentinel} className="flex justify-center py-8">
            <button
              type="button"
              onClick={loadMore}
              className="hit-area font-mono text-[12px] text-muted-foreground hover:text-foreground"
            >
              load more
            </button>
          </div>
        )}
      </section>
    </>
  );
}
