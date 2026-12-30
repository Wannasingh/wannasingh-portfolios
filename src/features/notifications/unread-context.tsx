"use client";

// PF-14: one poll of /me/unread for the whole app, shared by the command-bar badges and the
// account menu. Polls every 30 s while signed in and the tab is visible, at once when the tab
// comes back, and whenever a page calls `refresh()` (after reading or sending).

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAuth } from "@/features/auth/auth-context";
import { notificationApi } from "@/lib/api/endpoints";
import type { InitialSession, UnreadCounts } from "@/lib/api/types";

export const UNREAD_POLL_MS = 30_000;

const NONE: UnreadCounts = { notifications: 0, messages: 0 };

interface UnreadValue extends UnreadCounts {
  refresh: () => void;
}

const UnreadContext = createContext<UnreadValue>({
  ...NONE,
  refresh: () => undefined,
});

export function UnreadProvider({
  children,
  session,
}: Readonly<{
  children: React.ReactNode;
  /** PF-30: counts the server read with the first page load (streamed, see app/layout). */
  session?: Promise<InitialSession>;
}>) {
  const { status } = useAuth();
  const signedIn = status === "authenticated";
  const [counts, setCounts] = useState<UnreadCounts>(NONE);
  // The first sign-in of the page uses the server's counts instead of polling at once.
  const seed = useRef(session);
  const inFlight = useRef<AbortController | null>(null);

  const refresh = useCallback(() => {
    if (!signedIn) return;
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    notificationApi
      .unread(controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setCounts(next);
      })
      // A missed poll keeps the last counts; the next one tries again.
      .catch(() => undefined);
  }, [signedIn]);

  useEffect(() => {
    if (!signedIn) {
      setCounts(NONE);
      return;
    }
    const seeded = seed.current;
    seed.current = undefined;
    if (seeded) {
      void seeded.then((s) => (s.unread ? setCounts(s.unread) : refresh()));
    } else {
      refresh();
    }
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, UNREAD_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      inFlight.current?.abort();
    };
  }, [signedIn, refresh]);

  const value = useMemo(() => ({ ...counts, refresh }), [counts, refresh]);
  return (
    <UnreadContext.Provider value={value}>{children}</UnreadContext.Provider>
  );
}

export function useUnread(): UnreadValue {
  return useContext(UnreadContext);
}
