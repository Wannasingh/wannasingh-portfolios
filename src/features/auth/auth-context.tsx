"use client";

// PF-15: one session for the whole site (blog readers and admins).
// The session is an HttpOnly cookie set by the Rust backend; the client only asks /auth/me.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { authApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import type {
  CurrentUser,
  InitialSession,
  LoginRequest,
  RegisterRequest,
  Role,
} from "@/lib/api/types";

type AuthStatus = "loading" | "authenticated" | "anonymous";

interface AuthContextValue {
  status: AuthStatus;
  user: CurrentUser | null;
  /** Set when /auth/me failed for a reason other than "not signed in". */
  backendError: ApiError | null;
  login: (body: LoginRequest) => Promise<CurrentUser>;
  register: (body: RegisterRequest) => Promise<CurrentUser>;
  /** End the session, then load `next` fresh (no page guard races the redirect). */
  logout: (next?: string) => Promise<void>;
  refresh: () => Promise<void>;
  setUser: (user: CurrentUser) => void;
  hasRole: (role: Role) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({
  children,
  session,
}: Readonly<{
  children: React.ReactNode;
  /**
   * PF-30: the session as the server saw it, streamed from the root layout. Without it, or
   * when the server could not tell (API down), this asks /auth/me itself.
   */
  session?: Promise<InitialSession>;
}>) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUserState] = useState<CurrentUser | null>(null);
  /** Set once the session was set here (sign-in, refresh), so the streamed one is stale. */
  const touched = useRef(false);
  const [backendError, setBackendError] = useState<ApiError | null>(null);

  const refresh = useCallback(async () => {
    try {
      const { user: me } = await authApi.me();
      touched.current = true;
      setUserState(me);
      setStatus("authenticated");
      setBackendError(null);
    } catch (err) {
      touched.current = true;
      setUserState(null);
      setStatus("anonymous");
      setBackendError(
        err instanceof ApiError && err.status !== 401 ? err : null,
      );
    }
  }, []);

  useEffect(() => {
    if (!session) {
      void refresh();
      return;
    }
    let live = true;
    void session.then((s) => {
      if (!live) return;
      if (s.user === undefined) {
        void refresh();
        return;
      }
      // Only if nothing (sign-in, refresh) changed the session meanwhile.
      if (touched.current) return;
      setUserState(s.user ?? null);
      setStatus(s.user ? "authenticated" : "anonymous");
    });
    return () => {
      live = false;
    };
  }, [session, refresh]);

  const login = useCallback(async (body: LoginRequest) => {
    const { user: me } = await authApi.login(body);
    touched.current = true;
    setUserState(me);
    setStatus("authenticated");
    setBackendError(null);
    return me;
  }, []);

  const register = useCallback(async (body: RegisterRequest) => {
    const { user: me } = await authApi.register(body);
    touched.current = true;
    setUserState(me);
    setStatus("authenticated");
    setBackendError(null);
    return me;
  }, []);

  const logout = useCallback(async (next = "/") => {
    try {
      await authApi.logout();
    } finally {
      window.location.assign(next);
    }
  }, []);

  const setUser = useCallback((next: CurrentUser) => {
    touched.current = true;
    setUserState(next);
    setStatus("authenticated");
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      backendError,
      login,
      register,
      logout,
      refresh,
      setUser,
      hasRole: (role) =>
        user?.role === role || (role === "user" && user?.role === "admin"),
    }),
    [status, user, backendError, login, register, logout, refresh, setUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
