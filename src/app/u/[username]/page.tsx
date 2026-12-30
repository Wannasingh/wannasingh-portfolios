import type { Metadata } from "next";
import UserProfilePage from "@/features/profile/user-profile-page";
import { Prefetch } from "@/lib/api/prefetch";
import { queryKeys } from "@/lib/api/query-keys";
import { prefetchCursor, prefetchGet } from "@/lib/api/server";

type Props = { params: Promise<{ username: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username } = await params;
  return { title: `@${decodeURIComponent(username)}` };
}

export default async function Page({ params }: Props) {
  const username = decodeURIComponent((await params).username);
  const path = `/users/${encodeURIComponent(username)}`;
  return (
    <Prefetch
      load={(c) =>
        Promise.all([
          prefetchGet(c, queryKeys.user(username), path),
          prefetchCursor(c, queryKeys.reposts(username), `${path}/reposts`),
        ])
      }
    >
      <UserProfilePage username={username} />
    </Prefetch>
  );
}
