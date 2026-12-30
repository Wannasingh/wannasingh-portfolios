// PF-30: a server component that loads a page's first data before it renders, so the HTML
// (and a client navigation's RSC payload) arrives with the content instead of a skeleton.
// Failed reads are left out of the cache: the client hook then loads them itself and shows
// its own error state, so a slow or down API degrades to the old behaviour.

import { HydrationBoundary, dehydrate, type QueryClient } from "@tanstack/react-query";
import { makeQueryClient } from "@/lib/query-client";

export async function Prefetch({
  load,
  children,
}: Readonly<{ load: (client: QueryClient) => Promise<unknown>; children: React.ReactNode }>) {
  const client = makeQueryClient();
  await load(client);
  return <HydrationBoundary state={dehydrate(client)}>{children}</HydrationBoundary>;
}
