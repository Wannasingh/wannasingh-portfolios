"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { getQueryClient } from "@/lib/query-client";

/** The browser's one query cache (see lib/query-client.ts). */
export function QueryProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  return <QueryClientProvider client={getQueryClient()}>{children}</QueryClientProvider>;
}
