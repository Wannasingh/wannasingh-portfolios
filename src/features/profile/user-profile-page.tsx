"use client";

// PF-25: /u/<username> — a person's public profile and the posts they reposted, newest
// repost first, as an endless list (keyset pages from the API).

import { useCallback, useEffect, useRef, useState } from "react";
import { Repeat2 } from "lucide-react";
import { BackLink } from "@/components/ui/back-link";
import { PageColumn } from "@/components/layout/page";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { UserProfileSkeleton } from "@/features/profile/user-profile-skeleton";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useAsync } from "@/hooks/use-async";
import { useInfiniteScroll } from "@/hooks/use-infinite-scroll";
import { ApiError } from "@/lib/api/client";
import { userApi } from "@/lib/api/endpoints";
import type { RepostItem, UserProfile } from "@/lib/api/types";
import { formatMonthYear, formatRelative, plural } from "@/lib/format";
import {
  PostFeedItem,
  PostFeedItemSkeleton,
} from "@/features/blog/post-feed-item";
import { MessageButton } from "@/features/messages/message-button";

export default function UserProfilePage({
  username,
}: Readonly<{ username: string }>) {
  const profile = useAsync(() => userApi.profile(username), [username]);
  return (
    <PageColumn className="max-w-3xl">
      <BackLink href="/blog">cd ../blog</BackLink>
      {profile.status === "loading" && (
        <LoadingState label="Loading profile">
          <UserProfileSkeleton />
        </LoadingState>
      )}
      {profile.status === "error" &&
        (profile.error instanceof ApiError && profile.error.status === 404 ? (
          <EmptyState
            className="pt-16"
            title="No such person."
            hint="The link may be wrong."
          />
        ) : (
          <div className="pt-16">
            <ErrorState error={profile.error} onRetry={profile.reload} />
          </div>
        ))}
      {profile.status === "success" && <Profile profile={profile.data} />}
    </PageColumn>
  );
}

type Status = "loading" | "idle" | "loading-more" | "done" | "error";

function Profile({ profile }: Readonly<{ profile: UserProfile }>) {
  const [items, setItems] = useState<RepostItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const abort = useRef<AbortController | null>(null);

  const load = useCallback(
    async (from: string | null) => {
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      setStatus(from ? "loading-more" : "loading");
      try {
        const page = await userApi.reposts(
          profile.username,
          from ?? undefined,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setItems((list) => (from ? [...list, ...page.items] : page.items));
        setCursor(page.next_cursor);
        setStatus(page.next_cursor ? "idle" : "done");
      } catch {
        if (!controller.signal.aborted) setStatus("error");
      }
    },
    [profile.username],
  );

  useEffect(() => {
    void load(null);
    return () => abort.current?.abort();
  }, [load]);

  const loadMore = useCallback(() => {
    if (status === "idle" && cursor) void load(cursor);
  }, [status, cursor, load]);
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
            <ErrorState error={null} onRetry={() => void load(cursor)} />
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
